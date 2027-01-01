// src/modules/scorecards/scorecards.controller.ts
// DEV-21 Full Auto-Sync Controller (Forwards JWT & x-tenant-id to DEV-06, 12, 16, 17, 20)
import { Request, Response } from "express";
import mongoose from "mongoose";
import axios from "axios";
import {
  InterviewScorecard,
  InterviewQuestionBank,
  InterviewQuestion,
  HiringRecommendation,
} from "./scorecards.models";
import {
  getInterviewDetailsFromDev20,
  getJobRequirementsFromDev12,
  getSkillGapsFromDev17,
  getCandidateEvaluationFromDev16,
  getAiGovernanceConfigFromDev06,
  syncQuestionsToDev16,
  notifyInterviewOutcomeToDev14,
} from "./scorecards.dependencies";

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://localhost:8000";

const VALID_RECOMMENDATIONS: HiringRecommendation[] = [
  "STRONG_HIRE",
  "HIRE",
  "NO_HIRE",
  "STRONG_NO_HIRE",
];

function validateCompetencyRatings(ratings: any[]): string | null {
  if (!Array.isArray(ratings) || ratings.length === 0) {
    return "At least one competency rating must be provided.";
  }
  for (const item of ratings) {
    if (!item.competency || typeof item.competency !== "string") {
      return "Each rating item must include a competency name.";
    }
    if (
      typeof item.rating !== "number" ||
      !Number.isInteger(item.rating) ||
      item.rating < 1 ||
      item.rating > 5
    ) {
      return `Invalid rating for "${item.competency}". Rating must be a whole number between 1 and 5.`;
    }
    if (!item.justification || typeof item.justification !== "string" || item.justification.trim().length < 5) {
      return `Please enter a justification (minimum 5 characters) for "${item.competency}".`;
    }
  }
  return null;
}

function normalizeRecommendation(value: any): HiringRecommendation | null | "INVALID" {
  if (value === undefined || value === null || value === "") return null;
  if (VALID_RECOMMENDATIONS.includes(value)) return value as HiringRecommendation;
  return "INVALID";
}

function calculateAverageScore(ratings: { rating: number }[]): number {
  const sum = ratings.reduce((acc, item) => acc + item.rating, 0);
  return Number((sum / ratings.length).toFixed(2));
}

async function fetchStaticFallbackQuestions(requiredSkills: string[], count = 5) {
  let bankQuestions = await InterviewQuestionBank.find({
    isApproved: true,
    skillName: { $in: requiredSkills },
  })
    .limit(count)
    .lean();

  if (bankQuestions.length < count) {
    const existingIds = bankQuestions.map((q) => q._id);
    const extra = await InterviewQuestionBank.find({
      isApproved: true,
      _id: { $nin: existingIds },
    })
      .limit(count - bankQuestions.length)
      .lean();
    bankQuestions = [...bankQuestions, ...extra];
  }

  return bankQuestions.map((q) => ({
    question_text: q.questionText,
    category: q.competencyCategory,
    target_skill_gap: q.skillName,
    evidence_used: "Loaded from approved competency bank (static fallback).",
    expected_rubric: q.expectedRubric,
    source: "BANK_FALLBACK" as const,
  }));
}

// 0. GET /api/scorecards/me
export const getMyDev21Overview = async (req: Request, res: Response) => {
  try {
    const currentUser = (req as any).user;
    const [myScorecards, recentQuestions] = await Promise.all([
      InterviewScorecard.find({
        tenantId: currentUser.tenantId,
        ...(currentUser.role === "INTERVIEWER" ? { panelistId: currentUser.id } : {}),
      })
        .sort({ updatedAt: -1 })
        .limit(50),
      InterviewQuestion.find({ tenantId: currentUser.tenantId }).sort({ createdAt: -1 }).limit(30),
    ]);

    return res.status(200).json({
      user: currentUser,
      scorecards: myScorecards,
      recentQuestions,
    });
  } catch (error) {
    console.error("getMyDev21Overview error:", error);
    return res.status(500).json({ message: "Failed to load interviewer overview." });
  }
};

// 1. GET /api/interviews/:id/questions
export const getInterviewQuestions = async (req: Request, res: Response) => {
  try {
    const interviewId = String(req.params.id);
    const currentUser = (req as any).user;
    const authHeader = req.headers.authorization;

    const interview = await getInterviewDetailsFromDev20(interviewId, currentUser.tenantId, authHeader);
    if (!interview) {
      return res.status(404).json({ message: "Interview schedule not found." });
    }

    const [jobReqs, skillGaps, evaluation, existingQuestions, myScorecard] = await Promise.all([
      getJobRequirementsFromDev12(interview.jobId, currentUser.tenantId, authHeader),
      getSkillGapsFromDev17(interview.applicationId, currentUser.tenantId, authHeader),
      getCandidateEvaluationFromDev16(interview.applicationId, currentUser.tenantId, authHeader),
      InterviewQuestion.find({ interviewId, tenantId: currentUser.tenantId }).sort({ createdAt: 1 }),
      InterviewScorecard.findOne({ interviewId, panelistId: currentUser.id, tenantId: currentUser.tenantId }),
    ]);

    return res.status(200).json({
      interview,
      jobRequirements: jobReqs,
      skillGaps,
      candidateEvaluation: evaluation,
      myScorecard,
      questions: existingQuestions,
    });
  } catch (error) {
    console.error("getInterviewQuestions error:", error);
    return res.status(500).json({ message: "Failed to load interview assessment details." });
  }
};

// 2. POST /api/interviews/:id/questions/regenerate
export const regenerateInterviewQuestions = async (req: Request, res: Response) => {
  try {
    const interviewId = String(req.params.id);
    const currentUser = (req as any).user;
    const authHeader = req.headers.authorization;
    const questionCount = Math.min(Math.max(Number(req.body?.questionCount) || 5, 1), 15);

    const interview = await getInterviewDetailsFromDev20(interviewId, currentUser.tenantId, authHeader);
    if (!interview) {
      return res.status(404).json({ message: "Interview schedule not found." });
    }

    const [jobReqs, skillGaps, evaluation, aiConfig] = await Promise.all([
      getJobRequirementsFromDev12(interview.jobId, currentUser.tenantId, authHeader),
      getSkillGapsFromDev17(interview.applicationId, currentUser.tenantId, authHeader),
      getCandidateEvaluationFromDev16(interview.applicationId, currentUser.tenantId, authHeader),
      getAiGovernanceConfigFromDev06(currentUser.tenantId, authHeader),
    ]);

    let finalQuestions: any[] = [];
    let usedFallback = false;
    let fallbackReason: string | null = null;

    if (!aiConfig.aiQuestionGenEnabled) {
      usedFallback = true;
      fallbackReason = "AI question generation is disabled by governance policy (DEV-06).";
      finalQuestions = await fetchStaticFallbackQuestions(jobReqs.requiredSkills, questionCount);
    } else {
      try {
        const bankContext = await InterviewQuestionBank.find({ isApproved: true }).limit(15).lean();

        const aiResponse = await axios.post(
          `${AI_SERVICE_URL}/ai/v1/interview/questions`,
          {
            interview_id: interviewId,
            job_title: jobReqs.jobTitle,
            required_skills: jobReqs.requiredSkills,
            skill_gaps: skillGaps.map((g) => ({
              skill_name: g.skillName,
              severity: g.severity,
              evidence: g.evidence,
            })),
            verification_flags: evaluation.verificationFlags,
            approved_bank_context: bankContext.map((b) => ({
              skill: b.skillName,
              category: b.competencyCategory,
              question: b.questionText,
              rubric: b.expectedRubric,
            })),
            question_count: questionCount,
          },
          { timeout: 12000 }
        );

        finalQuestions = aiResponse.data.questions || [];
        usedFallback = Boolean(aiResponse.data.used_fallback);
        if (usedFallback) {
          fallbackReason = "AI provider encountered an error; loaded approved competency bank questions.";
        }
        if (finalQuestions.length === 0) {
          throw new Error("AI returned empty question list.");
        }
      } catch (aiErr: any) {
        console.warn("AI service unreachable, switching to static fallback:", aiErr.message);
        usedFallback = true;
        fallbackReason = "AI service is currently unavailable. Showing approved competency bank questions.";
        finalQuestions = await fetchStaticFallbackQuestions(jobReqs.requiredSkills, questionCount);
      }
    }

    await InterviewQuestion.deleteMany({ interviewId, tenantId: currentUser.tenantId });
    const docsToInsert = finalQuestions.map((q) => ({
      interviewId,
      tenantId: currentUser.tenantId,
      questionText: q.question_text,
      category: q.category || "Technical",
      targetSkillGap: q.target_skill_gap || null,
      evidenceUsed: q.evidence_used || null,
      expectedRubric: q.expected_rubric || null,
      source: usedFallback ? "BANK_FALLBACK" : "AI_GENERATED",
      isEdited: false,
    }));

    const savedQuestions = await InterviewQuestion.insertMany(docsToInsert);
    await syncQuestionsToDev16(interview.applicationId, savedQuestions.length);

    return res.status(200).json({
      message: usedFallback
        ? "Loaded static fallback questions."
        : "AI interview questions generated successfully.",
      usedFallback,
      fallbackReason,
      questions: savedQuestions,
    });
  } catch (error) {
    console.error("regenerateInterviewQuestions error:", error);
    return res.status(500).json({ message: "Failed to generate interview questions." });
  }
};

// Extra: PATCH /api/interviews/:id/questions/:questionId
export const editInterviewQuestion = async (req: Request, res: Response) => {
  try {
    const interviewId = String(req.params.id);
    const questionId = String(req.params.questionId);
    const currentUser = (req as any).user;
    const { questionText } = req.body;

    if (!mongoose.Types.ObjectId.isValid(questionId)) {
      return res.status(400).json({ message: "Invalid question ID format." });
    }
    if (!questionText || typeof questionText !== "string" || questionText.trim().length < 5) {
      return res.status(400).json({ message: "Question text must be at least 5 characters." });
    }

    const updated = await InterviewQuestion.findOneAndUpdate(
      { _id: questionId, interviewId, tenantId: currentUser.tenantId },
      { questionText: questionText.trim(), source: "CUSTOM_EDITED", isEdited: true },
      { new: true }
    );

    if (!updated) {
      return res.status(404).json({ message: "Question not found for this interview." });
    }

    return res.status(200).json({ message: "Question updated.", data: updated });
  } catch (error) {
    console.error("editInterviewQuestion error:", error);
    return res.status(500).json({ message: "Failed to update question." });
  }
};

// 3. POST /api/interviews/:id/scorecards
export const createScorecard = async (req: Request, res: Response) => {
  try {
    const interviewId = String(req.params.id);
    const currentUser = (req as any).user;
    const authHeader = req.headers.authorization;
    const { competencyRatings, skillGapVerifications, recommendation, finalComments } = req.body;

    const interview = await getInterviewDetailsFromDev20(interviewId, currentUser.tenantId, authHeader);
    if (!interview) return res.status(404).json({ message: "Interview not found." });

    const isAssigned =
      interview.assignedPanelists.length === 0 ||
      interview.assignedPanelists.some((p) => p.userId === currentUser.id);
    if (!isAssigned && currentUser.role === "INTERVIEWER") {
      return res.status(403).json({ message: "You are not assigned to this interview panel." });
    }

    const validationError = validateCompetencyRatings(competencyRatings);
    if (validationError) return res.status(400).json({ message: validationError });

    const normalizedRec = normalizeRecommendation(recommendation);
    if (normalizedRec === "INVALID") {
      return res.status(400).json({ message: "Invalid hiring recommendation value." });
    }

    const overallScore = calculateAverageScore(competencyRatings);
    const evaluation = await getCandidateEvaluationFromDev16(
      interview.applicationId,
      currentUser.tenantId,
      authHeader
    );

    const scorecard = await InterviewScorecard.create({
      interviewId,
      panelistId: currentUser.id,
      candidateEvaluationId: evaluation.evaluationId,
      applicationId: interview.applicationId,
      tenantId: currentUser.tenantId,
      competencyRatings,
      skillGapVerifications: skillGapVerifications || [],
      overallScore,
      recommendation: normalizedRec,
      finalComments: finalComments || "",
      status: "DRAFT",
      isLocked: false,
    });

    return res.status(201).json({ message: "Draft scorecard saved.", data: scorecard });
  } catch (error: any) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "You already have a scorecard for this interview. Use PATCH to update your draft.",
      });
    }
    console.error("createScorecard error:", error);
    return res.status(500).json({ message: "Failed to create scorecard." });
  }
};

// 4. PATCH /api/scorecards/:id
export const updateScorecard = async (req: Request, res: Response) => {
  try {
    const scorecardId = String(req.params.id);
    const currentUser = (req as any).user;
    const { competencyRatings, skillGapVerifications, recommendation, finalComments } = req.body;

    if (!mongoose.Types.ObjectId.isValid(scorecardId)) {
      return res.status(400).json({ message: "Invalid scorecard ID format." });
    }

    const existing = await InterviewScorecard.findById(scorecardId);
    if (!existing || existing.tenantId !== currentUser.tenantId) {
      return res.status(404).json({ message: "Scorecard not found." });
    }
    if (existing.panelistId !== currentUser.id) {
      return res.status(403).json({ message: "You can only edit your own scorecard." });
    }
    if (existing.isLocked || existing.status === "SUBMITTED") {
      return res.status(403).json({
        message: "This scorecard is submitted and permanently locked. Editing is not allowed.",
      });
    }

    if (competencyRatings !== undefined) {
      const validationError = validateCompetencyRatings(competencyRatings);
      if (validationError) return res.status(400).json({ message: validationError });
      existing.competencyRatings = competencyRatings;
      existing.overallScore = calculateAverageScore(competencyRatings);
    }
    if (skillGapVerifications !== undefined) existing.skillGapVerifications = skillGapVerifications;
    if (recommendation !== undefined) {
      const normalizedRec = normalizeRecommendation(recommendation);
      if (normalizedRec === "INVALID") {
        return res.status(400).json({ message: "Invalid hiring recommendation value." });
      }
      existing.recommendation = normalizedRec;
    }
    if (finalComments !== undefined) existing.finalComments = finalComments;

    await existing.save();
    return res.status(200).json({ message: "Draft scorecard updated.", data: existing });
  } catch (error) {
    console.error("updateScorecard error:", error);
    return res.status(500).json({ message: "Failed to update scorecard." });
  }
};

// 5. POST /api/scorecards/:id/submit
export const submitScorecard = async (req: Request, res: Response) => {
  try {
    const scorecardId = String(req.params.id);
    const currentUser = (req as any).user;
    const authHeader = req.headers.authorization;

    if (!mongoose.Types.ObjectId.isValid(scorecardId)) {
      return res.status(400).json({ message: "Invalid scorecard ID format." });
    }

    const existing = await InterviewScorecard.findById(scorecardId);
    if (!existing || existing.tenantId !== currentUser.tenantId) {
      return res.status(404).json({ message: "Scorecard not found." });
    }
    if (existing.panelistId !== currentUser.id) {
      return res.status(403).json({ message: "You can only submit your own scorecard." });
    }
    if (existing.isLocked || existing.status === "SUBMITTED") {
      return res.status(409).json({ message: "Scorecard is already submitted and locked." });
    }

    const validationError = validateCompetencyRatings(existing.competencyRatings);
    if (validationError) return res.status(400).json({ message: validationError });

    if (!existing.recommendation) {
      return res.status(400).json({
        message: "Please select a Hiring Recommendation before final submission.",
      });
    }

    existing.status = "SUBMITTED";
    existing.isLocked = true;
    existing.submittedAt = new Date();
    await existing.save();

    const allSubmitted = await InterviewScorecard.find({
      interviewId: existing.interviewId,
      tenantId: currentUser.tenantId,
      status: "SUBMITTED",
    });

    const totalScore = allSubmitted.reduce((acc, sc) => acc + (sc.overallScore || 0), 0);
    const aggregatedScore = Number((totalScore / allSubmitted.length).toFixed(2));
    const recommendationBreakdown = allSubmitted.reduce((acc: Record<string, number>, sc) => {
      if (sc.recommendation) acc[sc.recommendation] = (acc[sc.recommendation] || 0) + 1;
      return acc;
    }, {});

    const interview = await getInterviewDetailsFromDev20(existing.interviewId, currentUser.tenantId, authHeader);
    if (interview) {
      await notifyInterviewOutcomeToDev14({
        interviewId: existing.interviewId,
        applicationId: interview.applicationId,
        aggregatedScore,
        totalSubmitted: allSubmitted.length,
        recommendationBreakdown,
      });
    }

    return res.status(200).json({
      message: "Scorecard submitted and permanently locked. Peer feedback is now unlocked.",
      data: existing,
    });
  } catch (error) {
    console.error("submitScorecard error:", error);
    return res.status(500).json({ message: "Failed to submit scorecard." });
  }
};

// 6. GET /api/interviews/:id/feedback-summary
export const getFeedbackSummary = async (req: Request, res: Response) => {
  try {
    const interviewId = String(req.params.id);
    const currentUser = (req as any).user;
    const authHeader = req.headers.authorization;

    const interview = await getInterviewDetailsFromDev20(interviewId, currentUser.tenantId, authHeader);
    if (!interview) return res.status(404).json({ message: "Interview not found." });

    const submittedScorecards = await InterviewScorecard.find({
      interviewId,
      tenantId: currentUser.tenantId,
      status: "SUBMITTED",
    }).sort({ submittedAt: 1 });

    if (currentUser.role === "INTERVIEWER") {
      const hasSubmittedOwn = submittedScorecards.some((sc) => sc.panelistId === currentUser.id);
      if (!hasSubmittedOwn) {
        return res.status(403).json({
          canViewPeerFeedback: false,
          message:
            "Independent Assessment Control: Submit your own interview scorecard before viewing peer panelist feedback.",
        });
      }
    }

    const totalAssignedPanelists = Math.max(interview.assignedPanelists.length, submittedScorecards.length);
    const totalSubmitted = submittedScorecards.length;

    if (totalSubmitted === 0) {
      return res.status(200).json({
        canViewPeerFeedback: true,
        interview,
        totalAssignedPanelists,
        totalSubmitted: 0,
        aggregatedOverallScore: null,
        competencyAverages: [],
        recommendationBreakdown: {},
        scorecards: [],
      });
    }

    const totalOverall = submittedScorecards.reduce((sum, sc) => sum + (sc.overallScore || 0), 0);
    const aggregatedOverallScore = Number((totalOverall / totalSubmitted).toFixed(2));

    const compMap: Record<string, { sum: number; count: number }> = {};
    for (const sc of submittedScorecards) {
      for (const item of sc.competencyRatings || []) {
        if (!compMap[item.competency]) compMap[item.competency] = { sum: 0, count: 0 };
        compMap[item.competency].sum += item.rating;
        compMap[item.competency].count += 1;
      }
    }
    const competencyAverages = Object.entries(compMap).map(([competency, stats]) => ({
      competency,
      averageRating: Number((stats.sum / stats.count).toFixed(2)),
    }));

    const recommendationBreakdown = submittedScorecards.reduce((acc: Record<string, number>, sc) => {
      if (sc.recommendation) acc[sc.recommendation] = (acc[sc.recommendation] || 0) + 1;
      return acc;
    }, {});

    const enrichedScorecards = submittedScorecards.map((sc) => {
      const json = sc.toJSON();
      const info = interview.assignedPanelists.find((p) => p.userId === sc.panelistId);
      return {
        ...json,
        panelistName: info?.name || sc.panelistId,
        panelistRoleTitle: info?.roleTitle || "Panelist",
      };
    });

    return res.status(200).json({
      canViewPeerFeedback: true,
      interview,
      totalAssignedPanelists,
      totalSubmitted,
      aggregatedOverallScore,
      competencyAverages,
      recommendationBreakdown,
      scorecards: enrichedScorecards,
    });
  } catch (error) {
    console.error("getFeedbackSummary error:", error);
    return res.status(500).json({ message: "Failed to calculate panel feedback summary." });
  }
};
// 7. GET /api/applications/:id/panel-scorecard-summary (Strict DEV-16 PanelScorecardSummary contract)
export const getPanelScorecardSummary = async (req: Request, res: Response) => {
  try {
    const applicationId = String(req.params.id).trim();
    const currentUser = (req as any).user;

    const submittedScorecards = await InterviewScorecard.find({
      applicationId,
      tenantId: currentUser.tenantId,
      status: "SUBMITTED",
    }).sort({ submittedAt: 1 });

    if (currentUser.role === "INTERVIEWER" && submittedScorecards.length > 0) {
      const hasSubmittedOwn = submittedScorecards.some(
        (sc) => sc.panelistId === currentUser.id
      );
      if (!hasSubmittedOwn) {
        return res.status(403).json({
          message:
            "Independent Assessment Control: Submit your own interview scorecard before viewing peer panelist feedback.",
        });
      }
    }

    if (submittedScorecards.length === 0) {
      return res.status(200).json({
        tenant_id: currentUser.tenantId,
        application_id: applicationId,
        completed_interviews_count: 0,
        average_rating: null,
        recommendation_summary: null,
        dimension_averages: {},
        last_submitted_at: null,
      });
    }

    const scored = submittedScorecards.filter(
      (sc) => typeof sc.overallScore === "number"
    );
    const averageRating =
      scored.length > 0
        ? Number(
            Math.min(
              5,
              Math.max(
                1,
                scored.reduce((sum, sc) => sum + (sc.overallScore as number), 0) /
                  scored.length
              )
            ).toFixed(2)
          )
        : null;

    const dimMap: Record<string, { sum: number; count: number }> = {};
    const recCounts: Record<string, number> = {};
    let latestSubmitted: Date | null = null;

    for (const sc of submittedScorecards) {
      for (const item of sc.competencyRatings || []) {
        if (typeof item.rating !== "number") continue;
        if (!dimMap[item.competency]) {
          dimMap[item.competency] = { sum: 0, count: 0 };
        }
        dimMap[item.competency].sum += item.rating;
        dimMap[item.competency].count += 1;
      }
      if (sc.recommendation) {
        recCounts[sc.recommendation] = (recCounts[sc.recommendation] || 0) + 1;
      }
      if (sc.submittedAt) {
        const dt = new Date(sc.submittedAt);
        if (!latestSubmitted || dt > latestSubmitted) {
          latestSubmitted = dt;
        }
      }
    }

    const dimensionAverages: Record<string, number> = {};
    for (const [key, val] of Object.entries(dimMap)) {
      dimensionAverages[key] = Number((val.sum / val.count).toFixed(2));
    }

    const recParts = Object.entries(recCounts).map(([rec, count]) => `${rec}: ${count}`);
    const recommendationSummary =
      recParts.length > 0 ? recParts.join(", ").slice(0, 500) : null;

    return res.status(200).json({
      tenant_id: currentUser.tenantId,
      application_id: applicationId,
      completed_interviews_count: submittedScorecards.length,
      average_rating: averageRating,
      recommendation_summary: recommendationSummary,
      dimension_averages: dimensionAverages,
      last_submitted_at: latestSubmitted ? latestSubmitted.toISOString() : null,
    });
  } catch (error) {
    console.error("getPanelScorecardSummary error:", error);
    return res.status(500).json({ message: "Failed to load panel scorecard summary." });
  }
};
