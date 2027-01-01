"""DEV-16 CandidateEvaluation & evaluation generation Pydantic v2 schemas.

Exact SRS §12.5 + BR-007 field names with strict Pydantic v2 validation rules.
"""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .enums import (
    ConfidenceBand,
    DimensionKey,
    EvaluationStatus,
    EvidenceStatus,
    GapSeverityTier,
    MatchTier,
    ProficiencyLevel,
    QuestionStatus,
    ScoreScale,
)
from .upstream import (
    _JSON_FLOAT_SERIALIZER,
    ConfidenceDecimal,
    CosineDecimal,
    IdentifierStr,
    JsonDecimal,
    ParsedCVSummary,
    ScorePercent,
    SemanticMatchResult,
    SkillGapReport,
    TenantPolicyConfig,
)

_ALL_DIMENSION_KEYS: frozenset[DimensionKey] = frozenset(DimensionKey)


class RankComponents(BaseModel):
    """Transparent decomposition of deterministic ranking inputs & tie-break keys."""

    model_config = ConfigDict(extra="forbid")

    semantic_composite_score: ScorePercent
    mandatory_coverage_ratio: CosineDecimal
    readiness_index_score: ScorePercent
    proficiency_depth_score: Optional[ScorePercent] = None
    rerank_score: Optional[CosineDecimal] = None
    rerank_alpha: Annotated[
        Decimal,
        Field(default=Decimal("0.15"), ge=Decimal("0.00"), le=Decimal("1.00"), max_digits=3, decimal_places=2),
        _JSON_FLOAT_SERIALIZER,
    ] = Decimal("0.15")
    penalty_cap_applied: bool = False
    penalty_cap_value: Optional[ScorePercent] = None
    tiebreak_version: str = Field(default="1.0.0", min_length=1, max_length=32)
    tiebreak_keys: list[Union[str, int, float, JsonDecimal]] = Field(default_factory=list)


class DimensionScore(BaseModel):
    """Single competency dimension rating within the 6-dimension evaluation rubric."""

    model_config = ConfigDict(extra="forbid")

    dimension: DimensionKey
    score: ScorePercent
    scale: ScoreScale = ScoreScale.ZERO_TO_100
    explanation: str = Field(..., min_length=1, max_length=1000)
    evidence_refs: list[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_score_against_scale(self) -> "DimensionScore":
        if self.scale == ScoreScale.ONE_TO_FIVE and not (Decimal("1.00") <= self.score <= Decimal("5.00")):
            raise ValueError(
                f"Dimension score must be between 1.00 and 5.00 when scale is ONE_TO_FIVE (got {self.score})."
            )
        return self


class StrengthItem(BaseModel):
    """Verified candidate strength grounded in CV snapshot evidence (SRS FR-EVL-002)."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=500)
    evidence_refs: list[str] = Field(default_factory=list)


class RiskItem(BaseModel):
    """Objective qualification risk or alignment gap (SRS FR-EVL-002)."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(..., min_length=1, max_length=500)
    severity: GapSeverityTier = GapSeverityTier.MODERATE
    evidence_refs: list[str] = Field(default_factory=list)


class VerificationFlag(BaseModel):
    """Neutral factual ambiguity requiring human screening clarification (SRS FR-EVL-002)."""

    model_config = ConfigDict(extra="forbid")

    flag_type: str = Field(..., min_length=1, max_length=100)
    text: str = Field(..., min_length=1, max_length=500)
    evidence_refs: list[str] = Field(default_factory=list)


class RisksAndFlags(BaseModel):
    """Grouped objective alignment risks and neutral verification flags."""

    model_config = ConfigDict(extra="forbid")

    risks: list[RiskItem] = Field(default_factory=list)
    verification_flags: list[VerificationFlag] = Field(default_factory=list)


class ProficiencyInference(BaseModel):
    """Contextual per-skill proficiency depth inference (SRS FR-EVL-003)."""

    model_config = ConfigDict(extra="forbid")

    skill_id: IdentifierStr
    skill_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    target_level: ProficiencyLevel
    inferred_level: Optional[ProficiencyLevel] = None
    recency_tag: str = Field(..., min_length=1, max_length=64)
    evidence_status: EvidenceStatus
    justification: str = Field(..., min_length=1, max_length=1000)
    confidence: ConfidenceBand


class SuggestedQuestion(BaseModel):
    """Role-specific interview probe question paired with answer indicators (SRS FR-EVL-004)."""

    model_config = ConfigDict(extra="forbid")

    id: IdentifierStr
    question: str = Field(..., min_length=1, max_length=1000)
    target_skill: str = Field(..., min_length=1, max_length=200)
    rationale: str = Field(..., min_length=1, max_length=500)
    strong_answer_indicators: list[str] = Field(default_factory=list)
    status: QuestionStatus = QuestionStatus.SUGGESTED


class ComparativeDeltaAttributes(BaseModel):
    """Comparative metrics feeding DEV-19 side-by-side candidate comparison (AI-SPEC-05)."""

    model_config = ConfigDict(extra="forbid")

    rank_percentile: Optional[ScorePercent] = None
    score_vs_job_median: Optional[
        Annotated[
            Decimal,
            Field(ge=Decimal("-100.00"), le=Decimal("100.00"), max_digits=5, decimal_places=2),
            _JSON_FLOAT_SERIALIZER,
        ]
    ] = None
    score_vs_top_candidate: Optional[
        Annotated[
            Decimal,
            Field(ge=Decimal("-100.00"), le=Decimal("0.00"), max_digits=5, decimal_places=2),
            _JSON_FLOAT_SERIALIZER,
        ]
    ] = None
    mandatory_coverage_pct: ScorePercent = Decimal("0.00")
    critical_gap_count: int = Field(default=0, ge=0)
    moderate_gap_count: int = Field(default=0, ge=0)
    minor_gap_count: int = Field(default=0, ge=0)
    top_differentiators: list[str] = Field(default_factory=list)
    key_tradeoffs: list[str] = Field(default_factory=list)


class CandidateEvaluation(BaseModel):
    """Immutable AI Candidate Evaluation Scorecard (SRS §12.5 + BR-007 exact field names)."""

    model_config = ConfigDict(extra="forbid")

    evaluation_id: IdentifierStr
    tenant_id: IdentifierStr
    application_id: IdentifierStr
    match_id: IdentifierStr
    gap_report_id: IdentifierStr
    cv_snapshot_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    scoring_policy_version: str = Field(..., min_length=1, max_length=64)
    evaluation_version: int = Field(default=1, ge=1)
    status: EvaluationStatus
    rank_position: Optional[int] = Field(default=None, ge=1)
    composite_compatibility_score: ScorePercent
    match_tier: MatchTier
    rank_components_json: RankComponents
    candidate_label: str = Field(..., min_length=1, max_length=128)
    executive_summary: str = Field(..., max_length=3000)
    dimension_scores_json: list[DimensionScore] = Field(default_factory=list)
    strengths_json: list[StrengthItem] = Field(default_factory=list, max_length=5)
    risks_and_flags_json: RisksAndFlags = Field(default_factory=RisksAndFlags)
    proficiency_inferences_json: list[ProficiencyInference] = Field(default_factory=list)
    suggested_questions_json: list[SuggestedQuestion] = Field(default_factory=list)
    evaluation_confidence: ConfidenceDecimal
    confidence_band: ConfidenceBand
    low_confidence_alert_flag: bool = False
    confidence_reasons: list[str] = Field(default_factory=list)
    comparative_delta_attributes: ComparativeDeltaAttributes = Field(
        default_factory=ComparativeDeltaAttributes
    )
    blind_mode_applied: bool = False
    blind_policy_version: Optional[str] = Field(default=None, max_length=64)
    prompt_model_version: str = Field(..., min_length=1, max_length=128)
    prompt_hash: str = Field(..., min_length=1, max_length=128)
    reranker_version: str = Field(..., min_length=1, max_length=128)
    schema_version: str = Field(default="1.0.0", min_length=1, max_length=32)
    human_override_flag: bool = False
    idempotency_key: str = Field(..., min_length=1, max_length=256)
    locked_at: Optional[datetime] = None
    created_at: datetime

    @field_validator("idempotency_key")
    @classmethod
    def _validate_idempotency_key_non_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("idempotency_key must be a non-empty, non-whitespace string.")
        return value

    @model_validator(mode="after")
    def _validate_status_invariants(self) -> "CandidateEvaluation":
        seen_keys = [item.dimension for item in self.dimension_scores_json]
        if len(seen_keys) != len(set(seen_keys)):
            raise ValueError("dimension_scores_json must not contain duplicate dimension keys.")

        if self.status == EvaluationStatus.COMPLETED:
            if set(seen_keys) != _ALL_DIMENSION_KEYS or len(seen_keys) != 6:
                missing = sorted(k.value for k in (_ALL_DIMENSION_KEYS - set(seen_keys)))
                raise ValueError(
                    "dimension_scores_json must contain all 6 SRS rubric dimensions when "
                    f"status is COMPLETED (missing: {missing})."
                )
            if not self.executive_summary.strip():
                raise ValueError(
                    "executive_summary must be non-empty when status is COMPLETED."
                )

        if len(self.strengths_json) > 5:
            raise ValueError("strengths_json must contain at most 5 items (SRS FR-EVL-002).")

        return self


class EvaluationGenerateRequest(BaseModel):
    """Internal FastAPI request payload for POST /ai/v1/evaluations/generate."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    match_result: SemanticMatchResult
    skill_gap_report: SkillGapReport
    parsed_cv: ParsedCVSummary
    tenant_policy: TenantPolicyConfig
    scoring_policy_version: str = Field(default="1.0.0", min_length=1, max_length=64)
    evaluation_version: int = Field(default=1, ge=1)
    correlation_id: Optional[str] = Field(default=None, max_length=128)

    @model_validator(mode="after")
    def _validate_tenant_and_entity_alignment(self) -> "EvaluationGenerateRequest":
        tenants = {
            self.tenant_id,
            self.match_result.tenant_id,
            self.skill_gap_report.tenant_id,
            self.parsed_cv.tenant_id,
            self.tenant_policy.tenant_id,
        }
        if len(tenants) != 1:
            raise ValueError(
                "All upstream records in EvaluationGenerateRequest must belong to the same tenant_id."
            )
        if self.match_result.application_id != self.application_id:
            raise ValueError("match_result.application_id must match request application_id.")
        if (
            self.skill_gap_report.application_id is not None
            and self.skill_gap_report.application_id != self.application_id
        ):
            raise ValueError("skill_gap_report.application_id must match request application_id.")
        if self.match_result.job_id != self.job_id or self.skill_gap_report.job_id != self.job_id:
            raise ValueError("match_result.job_id and skill_gap_report.job_id must match request job_id.")
        return self


class EvaluationGenerateResponse(BaseModel):
    """Internal FastAPI response payload for POST /ai/v1/evaluations/generate."""

    model_config = ConfigDict(extra="forbid")

    evaluation: CandidateEvaluation
    fallback_used: bool = False
    warnings: list[str] = Field(default_factory=list)
    processing_ms: int = Field(..., ge=0)
