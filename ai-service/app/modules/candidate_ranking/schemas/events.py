"""DEV-16 Async Event Bus Pydantic v2 schemas.

STRICT PRIVACY INVARIANT (Build Plan §4.4, SRS §12.7):
Event payloads carry entity IDs, versions, status enums, and numeric telemetry ONLY.
They MUST NEVER contain PII (candidate names, emails, phones, raw CV text, or free-text commentary).
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

from .enums import (
    ActorRole,
    ConfidenceBand,
    EvaluationStatus,
    MatchTier,
    OverrideRating,
    ReasonCode,
)
from .upstream import ConfidenceDecimal, IdentifierStr


class SkillGapCompletedEvent(BaseModel):
    """Consumed event emitted by DEV-17 triggering DEV-16 ranking & evaluation."""

    model_config = ConfigDict(extra="forbid")

    event_type: Literal["skill_gap.completed"] = "skill_gap.completed"
    event_id: IdentifierStr
    tenant_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    match_id: IdentifierStr
    gap_report_id: IdentifierStr
    cv_snapshot_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    correlation_id: Optional[str] = Field(default=None, max_length=128)
    occurred_at: datetime


class EvaluationCompletedEvent(BaseModel):
    """Emitted when a candidate evaluation finishes (consumed by DEV-22 & DEV-23)."""

    model_config = ConfigDict(extra="forbid")

    event_type: Literal["evaluation.completed"] = "evaluation.completed"
    event_id: IdentifierStr
    tenant_id: IdentifierStr
    evaluation_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    match_id: IdentifierStr
    gap_report_id: IdentifierStr
    cv_snapshot_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    scoring_policy_version: str = Field(..., min_length=1, max_length=64)
    evaluation_version: int = Field(..., ge=1)
    status: EvaluationStatus
    match_tier: MatchTier
    confidence_band: ConfidenceBand
    low_confidence_alert_flag: bool
    schema_version: str = Field(default="1.0.0", min_length=1, max_length=32)
    correlation_id: Optional[str] = Field(default=None, max_length=128)
    occurred_at: datetime


class EvaluationLowConfidenceEvent(BaseModel):
    """Emitted when evaluation_confidence falls below tenant alert_threshold (FR-EVL-005)."""

    model_config = ConfigDict(extra="forbid")

    event_type: Literal["evaluation.low_confidence"] = "evaluation.low_confidence"
    event_id: IdentifierStr
    tenant_id: IdentifierStr
    evaluation_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    cv_snapshot_id: IdentifierStr
    requirement_version: int = Field(..., ge=1)
    evaluation_version: int = Field(..., ge=1)
    evaluation_confidence: ConfidenceDecimal
    confidence_band: ConfidenceBand
    alert_threshold: ConfidenceDecimal
    prompt_model_version: str = Field(..., min_length=1, max_length=128)
    correlation_id: Optional[str] = Field(default=None, max_length=128)
    occurred_at: datetime


class EvaluationOverriddenEvent(BaseModel):
    """Emitted when a recruiter/HM submits an audited human override (FR-EVL-007)."""

    model_config = ConfigDict(extra="forbid")

    event_type: Literal["evaluation.overridden"] = "evaluation.overridden"
    event_id: IdentifierStr
    tenant_id: IdentifierStr
    override_id: IdentifierStr
    evaluation_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    evaluation_version: int = Field(..., ge=1)
    override_rating: OverrideRating
    reason_code: ReasonCode
    overridden_by: IdentifierStr
    actor_role: ActorRole
    audit_log_id: IdentifierStr
    correlation_id: Optional[str] = Field(default=None, max_length=128)
    occurred_at: datetime
