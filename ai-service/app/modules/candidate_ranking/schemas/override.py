"""DEV-16 Human-in-the-Loop Override, Question Patch & Decision Profile schemas.

Exact SRS §12.2 (FR-EVL-004, FR-EVL-007, FR-EVL-008) and §12.5 field names.
Overrides are strictly add-only records; baseline AI evaluations are never overwritten.
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .enums import ActorRole, OverrideRating, QuestionStatus, ReasonCode
from .evaluation import CandidateEvaluation
from .upstream import (
    IdentifierStr,
    PanelScorecardSummary,
    SemanticMatchResult,
    SkillGapReport,
)


class OverrideRequest(BaseModel):
    """Request body for submitting an audited human evaluation override (FR-EVL-007)."""

    model_config = ConfigDict(extra="forbid")

    override_rating: OverrideRating
    reason_code: ReasonCode
    commentary: Optional[str] = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _validate_commentary_when_required(self) -> "OverrideRequest":
        if self.reason_code == ReasonCode.OTHER_DOCUMENTED_RATIONALE and (
            self.commentary is None or not self.commentary.strip()
        ):
            raise ValueError(
                "commentary is required when reason_code is OTHER_DOCUMENTED_RATIONALE."
            )
        return self


class EvaluationOverride(BaseModel):
    """Immutable, add-only human evaluation override record (SRS §12.5 exact fields)."""

    model_config = ConfigDict(extra="forbid")

    override_id: IdentifierStr
    evaluation_id: IdentifierStr
    tenant_id: IdentifierStr
    override_rating: OverrideRating
    reason_code: ReasonCode
    commentary: Optional[str] = Field(default=None, max_length=2000)
    overridden_by: IdentifierStr
    actor_role: ActorRole
    overridden_at: datetime
    audit_log_id: IdentifierStr


class QuestionPatchRequest(BaseModel):
    """Request body for adopting, editing, or dismissing an AI-suggested question."""

    model_config = ConfigDict(extra="forbid")

    status: QuestionStatus
    question: Optional[str] = Field(default=None, min_length=1, max_length=1000)

    @model_validator(mode="after")
    def _validate_question_transition(self) -> "QuestionPatchRequest":
        if self.status == QuestionStatus.SUGGESTED:
            raise ValueError(
                "QuestionPatchRequest status must be ADOPTED, EDITED, or DISMISSED."
            )
        if self.status == QuestionStatus.EDITED and (
            self.question is None or not self.question.strip()
        ):
            raise ValueError("question text is required when status is EDITED.")
        return self


class DecisionProfileSummary(BaseModel):
    """Consolidated screening + human interview composite view (SRS FR-EVL-008).

    Maintains strict visual and structural separation between automated AI metrics
    and live human interview panel assessments — never blended into a single score.
    """

    model_config = ConfigDict(extra="forbid")

    tenant_id: IdentifierStr
    application_id: IdentifierStr
    job_id: IdentifierStr
    candidate_label: str = Field(..., min_length=1, max_length=128)
    blind_mode_applied: bool = False
    ai_semantic_match: SemanticMatchResult
    ai_evaluation: CandidateEvaluation
    ai_skill_gap: SkillGapReport
    human_panel_scorecard: Optional[PanelScorecardSummary] = None
    latest_override: Optional[EvaluationOverride] = None
    override_count: int = Field(default=0, ge=0)
