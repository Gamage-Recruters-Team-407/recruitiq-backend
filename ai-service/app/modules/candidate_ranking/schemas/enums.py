"""Shared string Enum definitions for DEV-16 Candidate Ranking & Evaluation.

Exact wire-level parity with SRS §11.6, §12.4, §12.5, §12.6, §13.5, AI-SPEC-05,
Express Zod schemas (evaluations.validation.ts), and MongoDB Mongoose schemas (evaluations.model.ts).
"""

from enum import Enum


class MatchTier(str, Enum):
    """Candidate compatibility tier derived from configurable cut-offs (tiers.yaml)."""

    STRONG_FIT = "STRONG_FIT"
    GOOD_FIT = "GOOD_FIT"
    PARTIAL_FIT = "PARTIAL_FIT"
    LOW_FIT = "LOW_FIT"


class MatchStatus(str, Enum):
    """Processing lifecycle status for DEV-15 SemanticMatchResult (SRS §11.5)."""

    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    FALLBACK_COMPLETED = "FALLBACK_COMPLETED"
    OUTDATED_BENCHMARK = "OUTDATED_BENCHMARK"
    FAILED = "FAILED"


class EvaluationStatus(str, Enum):
    """Processing lifecycle status for DEV-16 CandidateEvaluation (SRS §12.5)."""

    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    FALLBACK_COMPLETED = "FALLBACK_COMPLETED"
    OUTDATED_BENCHMARK = "OUTDATED_BENCHMARK"
    FAILED = "FAILED"


class EngineMode(str, Enum):
    """Execution mode for semantic matching or evaluation inference (SRS §11.6)."""

    SEMANTIC_AI = "SEMANTIC_AI"
    RULE_FALLBACK = "RULE_FALLBACK"


class EvidenceMatchType(str, Enum):
    """Classification of a matched skill evidence snippet (SRS §11.6)."""

    EXACT = "EXACT"
    SEMANTIC = "SEMANTIC"
    PARTIAL = "PARTIAL"


class ReadinessTier(str, Enum):
    """Skill gap readiness tier from DEV-17 SkillGapReport (SRS §13.5)."""

    ROLE_READY = "ROLE_READY"
    NEAR_READY_TRAINABLE = "NEAR_READY_TRAINABLE"
    DEVELOPING_FIT = "DEVELOPING_FIT"
    SIGNIFICANT_GAP = "SIGNIFICANT_GAP"


class GapStatus(str, Enum):
    """Diagnostic state for a single skill in DEV-17 SkillGapItem (SRS §13.5)."""

    FULLY_MET = "FULLY_MET"
    TRANSFERABLE_ADJACENT = "TRANSFERABLE_ADJACENT"
    PROFICIENCY_DEFICIT = "PROFICIENCY_DEFICIT"
    MISSING = "MISSING"


class GapSeverityTier(str, Enum):
    """Severity tier for skill gaps and evaluation risks (SRS §13.5)."""

    CRITICAL = "CRITICAL"
    MODERATE = "MODERATE"
    MINOR = "MINOR"


class RampUpEstimate(str, Enum):
    """Estimated post-hire upskilling ramp-up window (SRS §13.5)."""

    SHORT = "SHORT"
    MEDIUM = "MEDIUM"
    LONG = "LONG"


class ProficiencyLevel(str, Enum):
    """Contextual skill proficiency depth classification (SRS FR-EVL-003)."""

    BEGINNER_FAMILIAR = "BEGINNER_FAMILIAR"
    INTERMEDIATE_WORKING = "INTERMEDIATE_WORKING"
    ADVANCED_PROFICIENT = "ADVANCED_PROFICIENT"
    EXPERT_LEAD = "EXPERT_LEAD"


class EvidenceStatus(str, Enum):
    """Evidential basis for a skill proficiency inference (Build Plan Phase 3)."""

    VERIFIED_IN_CV = "VERIFIED_IN_CV"
    NOT_EVIDENCED_IN_CV = "NOT_EVIDENCED_IN_CV"
    CONFIRMED_MISSING = "CONFIRMED_MISSING"


class ConfidenceBand(str, Enum):
    """Self-reported analytical reliability band (SRS FR-EVL-005, confidence.yaml)."""

    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class OverrideRating(str, Enum):
    """Human-in-the-loop adjusted fit rating (SRS FR-EVL-007)."""

    STRONG_FIT = "STRONG_FIT"
    GOOD_FIT = "GOOD_FIT"
    HOLD = "HOLD"
    NOT_SUITABLE = "NOT_SUITABLE"


class QuestionStatus(str, Enum):
    """Workflow status of an AI-suggested interview probe question (SRS FR-EVL-004)."""

    SUGGESTED = "SUGGESTED"
    ADOPTED = "ADOPTED"
    EDITED = "EDITED"
    DISMISSED = "DISMISSED"


class DimensionKey(str, Enum):
    """Six standardized multi-criteria evaluation rubric dimensions (SRS §12.4)."""

    CORE_TECHNICAL_COMPETENCE = "CORE_TECHNICAL_COMPETENCE"
    PRACTICAL_EXPERIENCE_DEPTH = "PRACTICAL_EXPERIENCE_DEPTH"
    SENIORITY_LEADERSHIP_FIT = "SENIORITY_LEADERSHIP_FIT"
    DOMAIN_INDUSTRY_ALIGNMENT = "DOMAIN_INDUSTRY_ALIGNMENT"
    ACADEMIC_CERTIFICATION_READINESS = "ACADEMIC_CERTIFICATION_READINESS"
    CAREER_PROGRESSION_CONSISTENCY = "CAREER_PROGRESSION_CONSISTENCY"


class ScoreScale(str, Enum):
    """Configurable rubric score display scale (SRS FR-EVL-001, Decision B6)."""

    ZERO_TO_100 = "ZERO_TO_100"
    ONE_TO_FIVE = "ONE_TO_FIVE"


class ActorRole(str, Enum):
    """Platform RBAC personas (SRS §12.6)."""

    CANDIDATE = "CANDIDATE"
    RECRUITER = "RECRUITER"
    HIRING_MANAGER = "HIRING_MANAGER"
    INTERVIEWER = "INTERVIEWER"
    COMPANY_ADMIN = "COMPANY_ADMIN"
    SUPER_ADMIN = "SUPER_ADMIN"


class ReasonCode(str, Enum):
    """Structured override reason codes synchronized with config/reason_codes.yaml."""

    DOMAIN_NUANCE_MISSED_BY_AI = "DOMAIN_NUANCE_MISSED_BY_AI"
    PORTFOLIO_STRONGER_THAN_CV = "PORTFOLIO_STRONGER_THAN_CV"
    CV_OVERSTATED_ACTUAL_SKILL = "CV_OVERSTATED_ACTUAL_SKILL"
    NON_STANDARD_CAREER_PATH = "NON_STANDARD_CAREER_PATH"
    SCREENING_CALL_CLARIFICATION = "SCREENING_CALL_CLARIFICATION"
    TRANSFERABLE_EXPERIENCE_RELEVANT = "TRANSFERABLE_EXPERIENCE_RELEVANT"
    INTERNAL_REFERRAL_CONTEXT = "INTERNAL_REFERRAL_CONTEXT"
    OCR_OR_PARSING_DEFECT = "OCR_OR_PARSING_DEFECT"
    OTHER_DOCUMENTED_RATIONALE = "OTHER_DOCUMENTED_RATIONALE"
