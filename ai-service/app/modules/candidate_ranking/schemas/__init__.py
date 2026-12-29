"""Public re-exports for DEV-16 candidate_ranking Pydantic v2 schemas and enums.

Enables clean imports via:
    from app.modules.candidate_ranking.schemas import CandidateEvaluation, MatchTier, ...
"""

from .enums import (
    ActorRole,
    ConfidenceBand,
    DimensionKey,
    EngineMode,
    EvaluationStatus,
    EvidenceMatchType,
    EvidenceStatus,
    GapSeverityTier,
    GapStatus,
    MatchStatus,
    MatchTier,
    OverrideRating,
    ProficiencyLevel,
    QuestionStatus,
    RampUpEstimate,
    ReadinessTier,
    ReasonCode,
    ScoreScale,
)
from .evaluation import (
    CandidateEvaluation,
    ComparativeDeltaAttributes,
    DimensionScore,
    EvaluationGenerateRequest,
    EvaluationGenerateResponse,
    ProficiencyInference,
    RankComponents,
    RiskItem,
    RisksAndFlags,
    StrengthItem,
    SuggestedQuestion,
    VerificationFlag,
)
from .events import (
    EvaluationCompletedEvent,
    EvaluationLowConfidenceEvent,
    EvaluationOverriddenEvent,
    SkillGapCompletedEvent,
)
from .override import (
    DecisionProfileSummary,
    EvaluationOverride,
    OverrideRequest,
    QuestionPatchRequest,
)
from .ranking import (
    RankedCandidate,
    RankedLeaderboard,
    RankJobRequest,
    RankJobResponse,
)
from .upstream import (
    ApplicationStageContext,
    AppliedWeights,
    ConfidenceDecimal,
    CosineDecimal,
    EvidenceItem,
    IdentifierStr,
    JsonDecimal,
    ModelRegistryConfig,
    PanelScorecardSummary,
    ParsedCVSummary,
    ScorePercent,
    SemanticMatchResult,
    SkillGapItem,
    SkillGapReport,
    TenantPolicyConfig,
)

__all__ = [
    # Shared scalar aliases
    "IdentifierStr",
    "JsonDecimal",
    "ScorePercent",
    "ConfidenceDecimal",
    "CosineDecimal",
    # Enums
    "ActorRole",
    "ConfidenceBand",
    "DimensionKey",
    "EngineMode",
    "EvaluationStatus",
    "EvidenceMatchType",
    "EvidenceStatus",
    "GapSeverityTier",
    "GapStatus",
    "MatchStatus",
    "MatchTier",
    "OverrideRating",
    "ProficiencyLevel",
    "QuestionStatus",
    "RampUpEstimate",
    "ReadinessTier",
    "ReasonCode",
    "ScoreScale",
    # Upstream contracts
    "AppliedWeights",
    "EvidenceItem",
    "SemanticMatchResult",
    "SkillGapItem",
    "SkillGapReport",
    "ModelRegistryConfig",
    "TenantPolicyConfig",
    "ApplicationStageContext",
    "PanelScorecardSummary",
    "ParsedCVSummary",
    # Evaluation contracts
    "RankComponents",
    "DimensionScore",
    "StrengthItem",
    "RiskItem",
    "VerificationFlag",
    "RisksAndFlags",
    "ProficiencyInference",
    "SuggestedQuestion",
    "ComparativeDeltaAttributes",
    "CandidateEvaluation",
    "EvaluationGenerateRequest",
    "EvaluationGenerateResponse",
    # Ranking contracts
    "RankedCandidate",
    "RankedLeaderboard",
    "RankJobRequest",
    "RankJobResponse",
    # Override & Decision Profile contracts
    "OverrideRequest",
    "EvaluationOverride",
    "QuestionPatchRequest",
    "DecisionProfileSummary",
    # Event contracts (PII-free)
    "SkillGapCompletedEvent",
    "EvaluationCompletedEvent",
    "EvaluationLowConfidenceEvent",
    "EvaluationOverriddenEvent",
]
