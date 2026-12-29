"""DEV-16 Candidate Ranking & Leaderboard Pydantic v2 schemas (AI-SPEC-05)."""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .enums import ConfidenceBand, EvaluationStatus, MatchTier, ReadinessTier
from .evaluation import ComparativeDeltaAttributes, RankComponents
from .upstream import (
    ConfidenceDecimal,
    IdentifierStr,
    ScorePercent,
    SemanticMatchResult,
    SkillGapReport,
    TenantPolicyConfig,
)


class RankedCandidate(BaseModel):
    """Single entry in a job requisition's advisory ranked candidate leaderboard."""

    model_config = ConfigDict(extra="forbid")

    rank_position: int = Field(..., ge=1)
    evaluation_id: IdentifierStr
    application_id: IdentifierStr
    candidate_label: str = Field(..., min_length=1, max_length=128)
    composite_compatibility_score: ScorePercent
    match_tier: MatchTier
    readiness_index_score: ScorePercent
    readiness_tier: ReadinessTier
    mandatory_met_count: int = Field(..., ge=0)
    mandatory_total_count: int = Field(..., ge=0)
    critical_cnt: int = Field(..., ge=0)
    moderate_cnt: int = Field(..., ge=0)
    minor_cnt: int = Field(..., ge=0)
    evaluation_confidence: ConfidenceDecimal
    confidence_band: ConfidenceBand
    low_confidence_alert_flag: bool = False
    status: EvaluationStatus
    human_override_flag: bool = False
    blind_mode_applied: bool = False
    rank_components_json: RankComponents
    comparative_delta_attributes: ComparativeDeltaAttributes = Field(
        default_factory=ComparativeDeltaAttributes
    )

    @model_validator(mode="after")
    def _validate_mandatory_counts(self) -> "RankedCandidate":
        if self.mandatory_met_count > self.mandatory_total_count:
            raise ValueError(
                "mandatory_met_count cannot exceed mandatory_total_count "
                f"({self.mandatory_met_count} > {self.mandatory_total_count})."
            )
        return self


class RankedLeaderboard(BaseModel):
    """Versioned advisory candidate leaderboard for a single tenant job requisition."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    job_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    scoring_policy_version: str = Field(..., min_length=1, max_length=64)
    reranker_version: str = Field(..., min_length=1, max_length=128)
    tiebreak_version: str = Field(default="1.0.0", min_length=1, max_length=32)
    blind_mode_applied: bool = False
    total_candidates: int = Field(..., ge=0)
    ranked_candidates: list[RankedCandidate] = Field(default_factory=list)
    computed_at: datetime

    @model_validator(mode="after")
    def _validate_rank_ordering(self) -> "RankedLeaderboard":
        positions = [candidate.rank_position for candidate in self.ranked_candidates]
        if positions != sorted(positions) or len(positions) != len(set(positions)):
            raise ValueError(
                "ranked_candidates must have strictly increasing unique rank_position values."
            )
        if len(self.ranked_candidates) > self.total_candidates:
            raise ValueError(
                "ranked_candidates length cannot exceed total_candidates."
            )
        return self


class RankJobRequest(BaseModel):
    """Internal FastAPI request payload for POST /internal/v1/jobs/{job_id}/rank."""

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    scoring_policy_version: str = Field(default="1.0.0", min_length=1, max_length=64)
    match_results: list[SemanticMatchResult] = Field(default_factory=list)
    skill_gap_reports: list[SkillGapReport] = Field(default_factory=list)
    tenant_policy: TenantPolicyConfig
    top_k_rerank: Optional[int] = Field(default=None, ge=1, le=500)
    correlation_id: Optional[str] = Field(default=None, max_length=128)

    @model_validator(mode="after")
    def _validate_tenant_isolation(self) -> "RankJobRequest":
        if self.tenant_policy.tenant_id != self.tenant_id:
            raise ValueError("tenant_policy.tenant_id must match request tenant_id.")
        for match in self.match_results:
            if match.tenant_id != self.tenant_id:
                raise ValueError(
                    f"Cross-tenant SemanticMatchResult detected (match_id={match.match_id})."
                )
        for report in self.skill_gap_reports:
            if report.tenant_id != self.tenant_id:
                raise ValueError(
                    f"Cross-tenant SkillGapReport detected (gap_report_id={report.gap_report_id})."
                )
        return self


class RankJobResponse(BaseModel):
    """Internal FastAPI response payload for POST /internal/v1/jobs/{job_id}/rank."""

    model_config = ConfigDict(extra="forbid")

    leaderboard: RankedLeaderboard
    reranker_applied: bool = False
    processing_ms: int = Field(..., ge=0)
