"""Upstream Pydantic v2 contract schemas consumed by DEV-16.

Covers:
- DEV-15 SemanticMatchResult (SRS §11.6)
- DEV-17 SkillGapReport & SkillGapItem (SRS §13.5)
- DEV-06 ModelRegistryConfig & TenantPolicyConfig
- DEV-14 ApplicationStageContext
- DEV-21 PanelScorecardSummary
- DEV-09 / MOD-002 ParsedCVSummary
"""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Optional

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator

from .enums import (
    EngineMode,
    EvidenceMatchType,
    GapSeverityTier,
    GapStatus,
    MatchStatus,
    MatchTier,
    ProficiencyLevel,
    RampUpEstimate,
    ReadinessTier,
    ScoreScale,
)

_JSON_FLOAT_SERIALIZER = PlainSerializer(
    lambda value: float(value),
    return_type=float,
    when_used="json",
)

IdentifierStr = Annotated[str, Field(min_length=1, max_length=128)]
JsonDecimal = Annotated[Decimal, _JSON_FLOAT_SERIALIZER]
ScorePercent = Annotated[
    Decimal,
    Field(ge=Decimal("0.00"), le=Decimal("100.00"), max_digits=5, decimal_places=2),
    _JSON_FLOAT_SERIALIZER,
]
ConfidenceDecimal = Annotated[
    Decimal,
    Field(ge=Decimal("0.000"), le=Decimal("1.000"), max_digits=4, decimal_places=3),
    _JSON_FLOAT_SERIALIZER,
]
CosineDecimal = Annotated[
    Decimal,
    Field(ge=Decimal("0.0000"), le=Decimal("1.0000"), max_digits=5, decimal_places=4),
    _JSON_FLOAT_SERIALIZER,
]


class AppliedWeights(BaseModel):
    """Immutable pillar weights used in semantic match calculation (BR-004)."""

    model_config = ConfigDict(extra="forbid")

    skills: int = Field(..., ge=0, le=100)
    experience: int = Field(..., ge=0, le=100)
    domain: int = Field(..., ge=0, le=100)
    education: int = Field(..., ge=0, le=100)

    @field_validator("skills", "experience", "domain", "education", mode="before")
    @classmethod
    def _reject_booleans(cls, value: Any) -> Any:
        if isinstance(value, bool):
            raise ValueError("Pillar weight must be a non-negative integer, not a boolean.")
        return value

    @model_validator(mode="after")
    def _validate_sum_is_100(self) -> "AppliedWeights":
        total = self.skills + self.experience + self.domain + self.education
        if total != 100:
            raise ValueError(
                f"applied_weights_json pillars must sum to exactly 100 (got {total})."
            )
        return self


class EvidenceItem(BaseModel):
    """Matched skill evidence snippet grounded verbatim in the candidate CV snapshot."""

    model_config = ConfigDict(extra="forbid")

    evidence_id: Optional[IdentifierStr] = None
    job_skill: str = Field(..., min_length=1, max_length=200)
    match_type: EvidenceMatchType
    cv_section: str = Field(..., min_length=1, max_length=120)
    verbatim_snippet: str = Field(..., min_length=1, max_length=1000)
    similarity_score: Optional[CosineDecimal] = None


class SemanticMatchResult(BaseModel):
    """Upstream DEV-15 semantic matching output (SRS §11.6 exact field names)."""

    model_config = ConfigDict(extra="forbid")

    match_id: IdentifierStr
    tenant_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    cv_snapshot_id: IdentifierStr
    composite_score: ScorePercent
    match_tier: MatchTier
    score_skills: ScorePercent
    score_exp: ScorePercent
    score_domain: ScorePercent
    score_edu: ScorePercent
    applied_weights_json: AppliedWeights
    semantic_cosine_score: CosineDecimal
    mandatory_met_count: int = Field(..., ge=0)
    mandatory_total_count: int = Field(..., ge=0)
    confidence_score: ConfidenceDecimal
    evidence_items_json: list[EvidenceItem] = Field(default_factory=list)
    model_version: str = Field(..., min_length=1, max_length=128)
    engine_mode: EngineMode
    match_status: MatchStatus
    computed_at: datetime

    @model_validator(mode="after")
    def _validate_mandatory_counts(self) -> "SemanticMatchResult":
        if self.mandatory_met_count > self.mandatory_total_count:
            raise ValueError(
                "mandatory_met_count cannot exceed mandatory_total_count "
                f"({self.mandatory_met_count} > {self.mandatory_total_count})."
            )
        return self


class SkillGapItem(BaseModel):
    """Individual skill gap line item linked to a SkillGapReport (SRS §13.5)."""

    model_config = ConfigDict(extra="forbid")

    gap_item_id: IdentifierStr
    canonical_skill_id: IdentifierStr
    skill_name: Optional[str] = Field(default=None, min_length=1, max_length=200)
    is_mandatory: bool = False
    gap_status: GapStatus
    target_level: ProficiencyLevel
    actual_level: Optional[ProficiencyLevel] = None
    severity_tier: Optional[GapSeverityTier] = None
    ramp_up_est: Optional[RampUpEstimate] = None
    transferable_from_skill: Optional[str] = Field(default=None, max_length=200)
    upskilling_plan_json: dict[str, Any] = Field(default_factory=dict)


class SkillGapReport(BaseModel):
    """Upstream DEV-17 skill gap diagnostic report (SRS §13.5 exact field names)."""

    model_config = ConfigDict(extra="forbid")

    gap_report_id: IdentifierStr
    tenant_id: IdentifierStr
    application_id: Optional[IdentifierStr] = None
    candidate_id: IdentifierStr
    job_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    readiness_index_score: ScorePercent
    readiness_tier: ReadinessTier
    mandatory_coverage_pct: ScorePercent
    critical_cnt: int = Field(..., ge=0)
    moderate_cnt: int = Field(..., ge=0)
    minor_cnt: int = Field(..., ge=0)
    candidate_visible_at: Optional[datetime] = None
    gap_items: list[SkillGapItem] = Field(default_factory=list)
    computed_at: datetime


class ModelRegistryConfig(BaseModel):
    """Upstream DEV-06 AI model registry & kill-switch configuration."""

    model_config = ConfigDict(extra="forbid")

    llm_provider: str = Field(..., min_length=1, max_length=64)
    llm_model_version: str = Field(..., min_length=1, max_length=128)
    reranker_model_version: str = Field(..., min_length=1, max_length=128)
    prompt_template_version: str = Field(..., min_length=1, max_length=64)
    kill_switch_active: bool = False
    ranking_enabled: bool = True
    evaluation_enabled: bool = True
    zero_retention_approved: bool = False


class TenantPolicyConfig(BaseModel):
    """Upstream DEV-06 tenant governance policy for blind mode, thresholds & rubric."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    policy_version: str = Field(..., min_length=1, max_length=64)
    blind_mode_enabled: bool = False
    blind_policy_version: Optional[str] = Field(default=None, max_length=64)
    unmask_stage: str = Field(default="SHORTLISTED", min_length=1, max_length=64)
    strict_academic_anonymization: bool = False
    confidence_alert_threshold: ConfidenceDecimal = Decimal("0.700")
    dimension_score_scale: ScoreScale = ScoreScale.ZERO_TO_100
    mandatory_penalty_cap_enabled: bool = True
    mandatory_penalty_cap_score: ScorePercent = Decimal("69.00")
    interview_questions_enabled: bool = True
    hiring_manager_override_allowed: bool = True
    model_registry: Optional[ModelRegistryConfig] = None


class ApplicationStageContext(BaseModel):
    """Upstream DEV-14 pipeline stage, finality lock & reviewer assignment context."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    candidate_id: IdentifierStr
    current_stage: str = Field(..., min_length=1, max_length=64)
    is_final_decision: bool = False
    finalized_at: Optional[datetime] = None
    assigned_recruiter_ids: list[IdentifierStr] = Field(default_factory=list)
    assigned_hiring_manager_ids: list[IdentifierStr] = Field(default_factory=list)
    assigned_interviewer_ids: list[IdentifierStr] = Field(default_factory=list)


class PanelScorecardSummary(BaseModel):
    """Upstream DEV-21 aggregated human interview panel scorecard summary (FR-EVL-008)."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    application_id: IdentifierStr
    completed_interviews_count: int = Field(default=0, ge=0)
    average_rating: Optional[
        Annotated[
            Decimal,
            Field(ge=Decimal("1.00"), le=Decimal("5.00"), max_digits=3, decimal_places=2),
            _JSON_FLOAT_SERIALIZER,
        ]
    ] = None
    recommendation_summary: Optional[str] = Field(default=None, max_length=500)
    dimension_averages: dict[str, JsonDecimal] = Field(default_factory=dict)
    last_submitted_at: Optional[datetime] = None


class ParsedCVSummary(BaseModel):
    """Upstream DEV-09 / MOD-002 verified parsed CV snapshot summary."""

    model_config = ConfigDict(extra="forbid")

    cv_snapshot_id: IdentifierStr
    tenant_id: IdentifierStr
    candidate_id: IdentifierStr
    candidate_name: Optional[str] = Field(default=None, max_length=200)
    candidate_pronouns: Optional[str] = Field(default=None, max_length=64)
    word_count: int = Field(..., ge=0)
    parse_completeness: ConfidenceDecimal
    ocr_noise_ratio: ConfidenceDecimal = Decimal("0.000")
    taxonomy_match_coverage: ConfidenceDecimal = Decimal("1.000")
    raw_text_sections: dict[str, str] = Field(default_factory=dict)
    canonical_skills: list[str] = Field(default_factory=list)
    keyword_only_skills: list[str] = Field(default_factory=list)
    total_experience_years: Annotated[
        Decimal,
        Field(default=Decimal("0.0"), ge=Decimal("0.0"), le=Decimal("60.0"), max_digits=4, decimal_places=1),
        _JSON_FLOAT_SERIALIZER,
    ] = Decimal("0.0")
    education_entries: list[dict[str, Any]] = Field(default_factory=list)
    certifications: list[str] = Field(default_factory=list)
    employment_timeline: list[dict[str, Any]] = Field(default_factory=list)
    parsed_at: datetime
