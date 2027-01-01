// src/modules/scorecards/scorecards.dependencies.ts
// DEV-21 Smart Auto-Sync Adapter ("Live-First, Dummy-Fallback")
// Synced with dev branch contracts: DEV-04, DEV-06, DEV-12, DEV-16, DEV-17, DEV-20

import { Request, Response, NextFunction } from "express";
import axios from "axios";
import jwt from "jsonwebtoken";

const PORT = process.env.PORT || 5000;
const SELF_API_BASE = `http://127.0.0.1:${PORT}/api`;
const FORCE_MOCK_ONLY = process.env.USE_DEV21_MOCK_ONLY === "true";

const getHeader = (value: string | string[] | undefined, fallback = ""): string => {
  if (Array.isArray(value)) return value[0] || fallback;
  return value || fallback;
};

function readJwtTenantClaim(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  try {
    const decoded = jwt.decode(authHeader.slice(7).trim());
    if (!decoded || typeof decoded !== "object") return null;
    const claims = decoded as Record<string, unknown>;
    const val = claims.tenantId ?? claims.tenant_id ?? claims.companyId;
    return typeof val === "string" && val.trim().length > 0 ? val.trim() : null;
  } catch {
    return null;
  }
}

// Live-first GET helper: forwards BOTH Authorization and x-tenant-id (required by DEV-16 & DEV-17)
async function tryLiveGet(
  path: string,
  authHeader?: string,
  tenantId?: string
): Promise<any | null> {
  if (FORCE_MOCK_ONLY) return null;
  try {
    const headers: Record<string, string> = {};
    if (authHeader) headers.Authorization = authHeader;
    if (tenantId) headers["x-tenant-id"] = tenantId;

    const res = await axios.get(`${SELF_API_BASE}${path}`, {
      headers,
      timeout: 2000,
    });
    return res.data?.data ?? res.data ?? null;
  } catch {
    return null;
  }
}

// Helper to convert mixed string/object items from teammates into clean string[]
function toStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const text =
          obj.summary || obj.description || obj.message || obj.label || obj.title || obj.flag || obj.skillName;
        return typeof text === "string" ? text.trim() : "";
      }
      return "";
    })
    .filter(Boolean);
}

// ----------------------------------------------------------------------------
// 1. AUTO-SYNC WITH DEV-04 (Authentication & User Accounts)
// Uses real DEV-04 JWT if present; falls back to mock headers in standalone dev
// IMPORTANT: Attach PER-ROUTE in scorecards.routes.ts (NEVER router.use!)
// ----------------------------------------------------------------------------
export const dev21AuthMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  const headerTenant =
    getHeader(req.headers["x-tenant-id"]) ||
    getHeader(req.headers["x-mock-tenant-id"]) ||
    readJwtTenantClaim(authHeader) ||
    "tenant-team407-001";

  // Case A: DEV-04 middleware already attached req.user
  const existingUser = (req as any).user;
  if (existingUser?.id) {
    (req as any).user = {
      id: String(existingUser.id),
      name: existingUser.name || existingUser.fullName || existingUser.email || "User",
      role: String(existingUser.role || "INTERVIEWER").toUpperCase(),
      tenantId: String(existingUser.tenantId || existingUser.companyId || headerTenant),
    };
    return next();
  }

  // Case B: Real Bearer JWT sent -> auto-verify via DEV-04 GET /api/auth/me
  if (!FORCE_MOCK_ONLY && authHeader && authHeader.startsWith("Bearer ")) {
    const liveUser = await tryLiveGet("/auth/me", authHeader, headerTenant);
    if (liveUser && (liveUser.id || liveUser._id)) {
      (req as any).user = {
        id: String(liveUser.id || liveUser._id),
        name: liveUser.name || liveUser.fullName || liveUser.email || "User",
        role: String(liveUser.role || "INTERVIEWER").toUpperCase(),
        tenantId: String(liveUser.tenantId || liveUser.companyId || headerTenant),
      };
      return next();
    }
    return res.status(401).json({
      message: "Invalid or expired authentication token.",
    });
  }

  // Case C: Local testing mock headers fallback (disabled in production)
  if (process.env.NODE_ENV === "production") {
    return res.status(401).json({
      message: "Authentication required.",
    });
  }

  (req as any).user = {
    id: getHeader(req.headers["x-mock-user-id"], "panelist-1"),
    name: getHeader(req.headers["x-mock-user-name"], "Kasun Perera"),
    role: getHeader(req.headers["x-mock-user-role"], "INTERVIEWER").toUpperCase(),
    tenantId: headerTenant,
  };
  return next();
};

// ----------------------------------------------------------------------------
// 2. AUTO-SYNC WITH DEV-20 (Interview Scheduling & Panelists)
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
  tenantId: string,
  authHeader?: string
): Promise<InterviewContext | null> {
  const live = await tryLiveGet(`/interviews/${interviewId}`, authHeader, tenantId);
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
// ----------------------------------------------------------------------------
export interface JobRequirementData {
  jobTitle: string;
  requiredSkills: string[];
  competenciesToAssess: string[];
}

export async function getJobRequirementsFromDev12(
  jobId: string,
  tenantId: string,
  authHeader?: string
): Promise<JobRequirementData> {
  const live = await tryLiveGet(`/jobs/${jobId}/skills`, authHeader, tenantId);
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
// 4. AUTO-SYNC WITH DEV-17 (Skill Gap Analysis — Matched to dev SkillGapReport)
// ----------------------------------------------------------------------------
export interface CandidateSkillGap {
  skillName: string;
  severity: "CRITICAL" | "MODERATE" | "MINOR";
  evidence: string;
}

export async function getSkillGapsFromDev17(
  applicationId: string,
  tenantId: string,
  authHeader?: string
): Promise<CandidateSkillGap[]> {
  const live = await tryLiveGet(`/applications/${applicationId}/skill-gap`, authHeader, tenantId);
  if (live) {
    const rawItems = Array.isArray(live) ? live : live.items || live.gaps || live.skillGaps || [];
    if (Array.isArray(rawItems) && rawItems.length > 0) {
      // Ignore FULLY_MET skills so only real gaps go to interview questions & verification
      const actualGaps = rawItems.filter((g: any) => g.gapStatus !== "FULLY_MET");
      if (actualGaps.length > 0) {
        return actualGaps.map((g: any) => {
          // DEV-17 returns evidence as EvidenceReference[] array; flatten safely to string
          let evidenceText = "";
          if (Array.isArray(g.evidence)) {
            evidenceText = g.evidence
              .map((e: any) => (typeof e === "string" ? e : e?.summary))
              .filter(Boolean)
              .join("; ");
          } else if (typeof g.evidence === "string") {
            evidenceText = g.evidence;
          }

          const rawSeverity = String(g.severity || "MODERATE").toUpperCase();
          const severity: "CRITICAL" | "MODERATE" | "MINOR" =
            rawSeverity === "CRITICAL" || rawSeverity === "MODERATE" || rawSeverity === "MINOR"
              ? rawSeverity
              : "MODERATE";

          return {
            skillName: g.skillName || g.skill || g.name || "Unknown Skill",
            severity,
            evidence:
              evidenceText || g.rationale || g.reason || g.explanation || "Identified in AI skill gap analysis.",
          };
        });
      }
    }
  }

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
// 5. AUTO-SYNC WITH DEV-16 (Candidate Evaluation — Matched to AssessmentSummaryResponse)
// ----------------------------------------------------------------------------
export async function getCandidateEvaluationFromDev16(
  applicationId: string,
  tenantId: string,
  authHeader?: string
) {
  const live = await tryLiveGet(`/applications/${applicationId}/assessment-summary`, authHeader, tenantId);
  if (live) {
    const evalBlock = live.evaluationSummary || live.evaluation || live;
    const matchBlock = live.semanticMatch || live;
    const evaluationId =
      evalBlock?.evaluationId || live.evaluationId || live.id || live._id;
    const score =
      matchBlock?.compatibilityScore ??
      matchBlock?.matchScore ??
      evalBlock?.overallScore ??
      live.matchScore;

    if (evaluationId || score !== undefined) {
      return {
        evaluationId: String(evaluationId || "eval-live"),
        matchScore: Number(score ?? 80),
        strengths: toStringArray(evalBlock?.strengths ?? live.strengths),
        verificationFlags: toStringArray(
          evalBlock?.verificationFlags ??
            evalBlock?.risksAndFlags?.verificationFlags ??
            live.verificationFlags ??
            live.risks
        ),
      };
    }
  }

  return {
    evaluationId: "eval-dev21-9001",
    matchScore: 82,
    strengths: ["Strong React & TypeScript projects", "Clean REST API fundamentals"],
    verificationFlags: ["Verify MongoDB query optimization depth", "Verify Docker production usage"],
  };
}

export async function syncQuestionsToDev16(_applicationId: string, _questionCount: number): Promise<void> {
  return;
}

// ----------------------------------------------------------------------------
// 6. AUTO-SYNC WITH DEV-06 (AI Governance Kill-Switch — /api/ai-governance/models)
// ----------------------------------------------------------------------------
export async function getAiGovernanceConfigFromDev06(
  tenantId: string,
  authHeader?: string
) {
  // Primary: dev branch live DEV-06 endpoint
  const models = await tryLiveGet("/ai-governance/models", authHeader, tenantId);
  if (Array.isArray(models) && models.length > 0) {
    const matched = models.find((m: any) => {
      const key = String(m.featureKey || m.key || m.name || "").toLowerCase();
      return key.includes("interview") || key.includes("question") || key.includes("spec_06");
    });
    if (matched) {
      const isKilled =
        matched.killSwitchFlag === true ||
        matched.enabled === false ||
        matched.isEnabled === false;
      return {
        aiQuestionGenEnabled: !isKilled,
        approvedModelName: matched.modelName || matched.provider || "approved-llm",
      };
    }
  }

  // Secondary fallback: legacy PDF endpoint if ever added
  const legacy = await tryLiveGet("/admin/ai-config", authHeader, tenantId);
  if (legacy && typeof legacy.aiQuestionGenEnabled === "boolean") {
    return {
      aiQuestionGenEnabled: legacy.aiQuestionGenEnabled,
      approvedModelName: legacy.approvedModelName || legacy.modelName || "approved-llm",
    };
  }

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
  console.log("[DEV-21 -> DEV-14 Outcome Ready]", JSON.stringify(payload));
}