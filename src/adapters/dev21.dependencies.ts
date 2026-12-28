// src/adapters/dev21.dependencies.ts
// ============================================================================
// SMART AUTO-SYNC ADAPTER FOR DEV-21
//
// HOW IT WORKS ("Live-First, Dummy-Fallback"):
// 1. Every function first tries to fetch REAL data from your teammates' APIs
//    (using the official endpoints from the RecruitIQ Task Allocation Doc).
// 2. If a teammate hasn't finished or merged their endpoint yet (404 / error),
//    this adapter AUTOMATICALLY falls back to safe DUMMY data so DEV-21 never crashes.
// 3. The moment teammates push their code and you pull it via GitHub Desktop,
//    DEV-21 automatically starts using their LIVE data with ZERO code changes!
// ============================================================================

import { Request, Response, NextFunction } from "express";
import axios from "axios";

const PORT = process.env.PORT || 5000;
const SELF_API_BASE = `http://127.0.0.1:${PORT}/api`;

// Optional safety switch: set USE_DEV21_MOCK_ONLY=true in .env if you ever want pure dummy mode
const FORCE_MOCK_ONLY = process.env.USE_DEV21_MOCK_ONLY === "true";

// Helper to safely read a single HTTP header value
const getHeader = (value: string | string[] | undefined, fallback: string): string => {
  if (Array.isArray(value)) return value[0] || fallback;
  return value || fallback;
};

// Helper: Tries calling a teammate's real GET endpoint with a short timeout.
// Returns `null` silently if their module is not ready yet.
async function tryLiveGet(path: string, authHeader?: string): Promise<any | null> {
  if (FORCE_MOCK_ONLY) return null;
  try {
    const headers: Record<string, string> = {};
    if (authHeader) headers.Authorization = authHeader;

    const res = await axios.get(`${SELF_API_BASE}${path}`, {
      headers,
      timeout: 2000, // Fast timeout so fallback feels instant
    });
    // Handles both `{ data: ... }` and plain JSON responses from teammates
    return res.data?.data ?? res.data ?? null;
  } catch {
    // Teammate's endpoint isn't built/merged yet -> caller will use dummy fallback
    return null;
  }
}

// ----------------------------------------------------------------------------
// 1. AUTO-SYNC WITH DEV-04 (Authentication & User Accounts)
// ----------------------------------------------------------------------------
// Auto-behavior:
// - If DEV-04's global JWT middleware already attached `req.user`, we keep it!
// - Else if a real `Authorization: Bearer <token>` header is sent, we call
//   DEV-04's `GET /api/auth/me` automatically to resolve the real user.
// - Else (local dev without login), we fall back to mock testing headers.
export const dev21MockAuthMiddleware = async (
  req: Request,
  _res: Response,
  next: NextFunction
) => {
  // Case A: DEV-04 already authenticated this request upstream
  if ((req as any).user?.id) {
    return next();
  }

  // Case B: Frontend sent a real Bearer JWT token -> auto-verify via DEV-04
  const authHeader = req.headers.authorization;
  if (!FORCE_MOCK_ONLY && authHeader && authHeader.startsWith("Bearer ")) {
    const liveUser = await tryLiveGet("/auth/me", authHeader);
    if (liveUser && (liveUser.id || liveUser._id)) {
      (req as any).user = {
        id: String(liveUser.id || liveUser._id),
        name: liveUser.name || liveUser.fullName || liveUser.email || "User",
        role: liveUser.role || "INTERVIEWER",
        tenantId: String(liveUser.tenantId || liveUser.companyId || "tenant-team407-001"),
      };
      return next();
    }
  }

  // Case C: Fallback to mock headers for local testing
  (req as any).user = {
    id: getHeader(req.headers["x-mock-user-id"], "panelist-1"),
    name: getHeader(req.headers["x-mock-user-name"], "Kasun Perera"),
    role: getHeader(req.headers["x-mock-user-role"], "INTERVIEWER"),
    tenantId: getHeader(req.headers["x-mock-tenant-id"], "tenant-team407-001"),
  };
  next();
};

// ----------------------------------------------------------------------------
// 2. AUTO-SYNC WITH DEV-20 (Interview Scheduling & Assigned Panelists)
// Official Endpoint: GET /api/interviews/:id
// ----------------------------------------------------------------------------
export interface InterviewContext {
  interviewId: string;
  jobId: string;
  applicationId: string;
  candidateName: string;
  roundName: string;
  assignedPanelists: { userId: string; name: string; roleTitle: string }[];
}

export async function getInterviewDetailsFromDev20(
  interviewId: string,
  _tenantId: string,
  authHeader?: string
): Promise<InterviewContext | null> {
  // Try DEV-20's real API first
  const live = await tryLiveGet(`/interviews/${interviewId}`, authHeader);
  if (live && (live.id || live._id || live.interviewId)) {
    const rawPanelists = live.assignedPanelists || live.panelists || [];
    return {
      interviewId: String(live.id || live._id || interviewId),
      jobId: String(live.jobId || live.jobRequisitionId || "job-dev21-101"),
      applicationId: String(live.applicationId || live.jobApplicationId || "app-dev21-505"),
      candidateName: live.candidateName || live.candidate?.name || "Candidate",
      roundName: live.roundName || live.round || live.title || "Interview Round",
      assignedPanelists: Array.isArray(rawPanelists)
        ? rawPanelists.map((p: any) => ({
            userId: String(p.userId || p.id || p._id),
            name: p.name || p.fullName || "Panelist",
            roleTitle: p.roleTitle || p.role || "Panelist",
          }))
        : [],
    };
  }

  // Fallback dummy data while DEV-20 is not merged yet
  return {
    interviewId,
    jobId: "job-dev21-101",
    applicationId: "app-dev21-505",
    candidateName: "Nimal Silva",
    roundName: "Technical Round 1",
    assignedPanelists: [
      { userId: "panelist-1", name: "Kasun Perera", roleTitle: "Tech Lead" },
      { userId: "panelist-2", name: "Dilani Fernando", roleTitle: "Senior Engineer" },
    ],
  };
}

// ----------------------------------------------------------------------------
// 3. AUTO-SYNC WITH DEV-12 (Job Requirements & Required Skills)
// Official Endpoint: GET /api/jobs/:id/skills
// ----------------------------------------------------------------------------
export interface JobRequirementData {
  jobTitle: string;
  requiredSkills: string[];
  competenciesToAssess: string[];
}

export async function getJobRequirementsFromDev12(
  jobId: string,
  authHeader?: string
): Promise<JobRequirementData> {
  const live = await tryLiveGet(`/jobs/${jobId}/skills`, authHeader);
  if (live) {
    const skillsArray = Array.isArray(live) ? live : live.skills || live.requiredSkills || [];
    const normalizedSkills = skillsArray
      .map((s: any) => (typeof s === "string" ? s : s.skillName || s.name || s.skill))
      .filter(Boolean);

    if (normalizedSkills.length > 0) {
      return {
        jobTitle: live.jobTitle || live.title || "Software Engineer",
        requiredSkills: normalizedSkills,
        competenciesToAssess: live.competenciesToAssess || [
          "Technical Proficiency",
          "System Design & Architecture",
          "Problem Solving",
          "Communication & Collaboration",
        ],
      };
    }
  }

  // Fallback dummy data while DEV-12 is not merged yet
  return {
    jobTitle: "Full-Stack Software Engineer",
    requiredSkills: ["React", "Node.js", "MongoDB", "Docker", "System Design"],
    competenciesToAssess: [
      "Technical Proficiency",
      "System Design & Architecture",
      "Problem Solving",
      "Communication & Collaboration",
    ],
  };
}

// ----------------------------------------------------------------------------
// 4. AUTO-SYNC WITH DEV-17 (Evidence-Supported Candidate Skill Gaps)
// Official Endpoint: GET /api/applications/:id/skill-gap
// ----------------------------------------------------------------------------
export interface CandidateSkillGap {
  skillName: string;
  severity: "CRITICAL" | "MODERATE" | "MINOR";
  evidence: string;
}

export async function getSkillGapsFromDev17(
  applicationId: string,
  authHeader?: string
): Promise<CandidateSkillGap[]> {
  const live = await tryLiveGet(`/applications/${applicationId}/skill-gap`, authHeader);
  if (live) {
    const rawGaps = Array.isArray(live) ? live : live.gaps || live.skillGaps || live.items || [];
    if (Array.isArray(rawGaps) && rawGaps.length > 0) {
      return rawGaps.map((g: any) => ({
        skillName: g.skillName || g.skill || g.name || "Unknown Skill",
        severity: (g.severity || "MODERATE").toUpperCase() as "CRITICAL" | "MODERATE" | "MINOR",
        evidence: g.evidence || g.reason || g.explanation || "Identified in AI skill gap analysis.",
      }));
    }
  }

  // Fallback dummy data while DEV-17 is not merged yet
  return [
    {
      skillName: "MongoDB",
      severity: "CRITICAL",
      evidence: "CV lists basic CRUD only; role requires indexing and aggregation tuning.",
    },
    {
      skillName: "Docker",
      severity: "MODERATE",
      evidence: "No production containerization or multi-stage Dockerfile experience found on CV.",
    },
  ];
}

// ----------------------------------------------------------------------------
// 5. AUTO-SYNC WITH DEV-16 (Candidate Evaluation)
// Official Endpoint: GET /api/applications/:id/assessment-summary
// ----------------------------------------------------------------------------
export async function getCandidateEvaluationFromDev16(
  applicationId: string,
  authHeader?: string
) {
  const live = await tryLiveGet(`/applications/${applicationId}/assessment-summary`, authHeader);
  if (live && (live.evaluationId || live.id || live._id || live.matchScore !== undefined)) {
    return {
      evaluationId: String(live.evaluationId || live.id || live._id || "eval-live"),
      matchScore: Number(live.matchScore ?? live.overallScore ?? 80),
      strengths: live.strengths || [],
      verificationFlags: live.verificationFlags || live.risks || [],
    };
  }

  // Fallback dummy data while DEV-16 is not merged yet
  return {
    evaluationId: "eval-dev21-9001",
    matchScore: 82,
    strengths: ["Strong React & TypeScript projects", "Clean REST API fundamentals"],
    verificationFlags: ["Verify MongoDB query optimization depth", "Verify Docker production usage"],
  };
}

export async function syncQuestionsToDev16(_applicationId: string, _questionCount: number): Promise<void> {
  // DEV-16 can also read our questions directly via GET /api/interviews/:id/questions
  return;
}

// ----------------------------------------------------------------------------
// 6. AUTO-SYNC WITH DEV-06 (AI Governance Switch)
// Official Endpoint: GET /api/admin/ai-config
// ----------------------------------------------------------------------------
export async function getAiGovernanceConfigFromDev06(_tenantId: string, authHeader?: string) {
  const live = await tryLiveGet("/admin/ai-config", authHeader);
  if (live && typeof live.aiQuestionGenEnabled === "boolean") {
    return {
      aiQuestionGenEnabled: live.aiQuestionGenEnabled,
      approvedModelName: live.approvedModelName || live.modelName || "approved-llm",
    };
  }

  // Fallback default while DEV-06 is not merged yet
  return {
    aiQuestionGenEnabled: process.env.FORCE_AI_FALLBACK !== "true",
    approvedModelName: "approved-llm",
  };
}

// ----------------------------------------------------------------------------
// 7. SYNC WITH DEV-14 (Human Hiring Decision Workflow)
// ----------------------------------------------------------------------------
export async function notifyInterviewOutcomeToDev14(payload: {
  interviewId: string;
  applicationId: string;
  aggregatedScore: number;
  totalSubmitted: number;
  recommendationBreakdown: Record<string, number>;
}): Promise<void> {
  // DEV-14 reads our finalized scores anytime via GET /api/interviews/:id/feedback-summary.
  // If DEV-14 adds a webhook/event listener later, plug that call right here.
  console.log("[DEV-21 -> DEV-14 Outcome Ready]", JSON.stringify(payload));
}