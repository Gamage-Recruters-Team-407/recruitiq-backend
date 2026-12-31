from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)


def to_camel(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class SkillGapContractModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        allow_inf_nan=False,
        extra="forbid",
        populate_by_name=True,
        str_strip_whitespace=True,
    )


class SkillLevel(str, Enum):
    BEGINNER = "BEGINNER"
    INTERMEDIATE = "INTERMEDIATE"
    ADVANCED = "ADVANCED"
    EXPERT = "EXPERT"


class RequirementType(str, Enum):
    MANDATORY = "MANDATORY"
    PREFERRED = "PREFERRED"


class GapStatus(str, Enum):
    FULLY_MET = "FULLY_MET"
    TRANSFERABLE_ADJACENT = "TRANSFERABLE_ADJACENT"
    PROFICIENCY_DEFICIT = "PROFICIENCY_DEFICIT"
    MISSING = "MISSING"


class EvidenceState(str, Enum):
    EVIDENCED = "EVIDENCED"
    NOT_EVIDENCED_IN_CV = "NOT_EVIDENCED_IN_CV"
    CONFIRMED_MISSING = "CONFIRMED_MISSING"


class GapSeverity(str, Enum):
    CRITICAL = "CRITICAL"
    MODERATE = "MODERATE"
    MINOR = "MINOR"


class RampUp(str, Enum):
    SHORT = "SHORT"
    MEDIUM = "MEDIUM"
    LONG = "LONG"


class ReadinessTier(str, Enum):
    ROLE_READY = "ROLE_READY"
    NEAR_READY_TRAINABLE = "NEAR_READY_TRAINABLE"
    DEVELOPING_FIT = "DEVELOPING_FIT"
    SIGNIFICANT_GAP = "SIGNIFICANT_GAP"


class EvidenceSource(str, Enum):
    VERIFIED_SKILL = "VERIFIED_SKILL"
    CV = "CV"
    MATCH = "MATCH"
    TAXONOMY = "TAXONOMY"
    HUMAN_REVIEW = "HUMAN_REVIEW"


class EvidenceReference(SkillGapContractModel):
    source: EvidenceSource
    reference_id: str | None = Field(default=None, min_length=1, max_length=128)
    summary: str = Field(min_length=1, max_length=1000)
    confidence: float | None = Field(default=None, ge=0, le=1)


class CandidateSkill(SkillGapContractModel):
    candidate_skill_id: str = Field(min_length=1, max_length=128)
    canonical_skill_id: str | None = Field(min_length=1, max_length=128)
    skill_name: str = Field(min_length=1, max_length=160)
    level: SkillLevel
    verification_status: Literal["VERIFIED", "CV_EVIDENCED"]
    evidence: list[EvidenceReference]


class JobSkillRequirement(SkillGapContractModel):
    canonical_skill_id: str | None = Field(min_length=1, max_length=128)
    skill_name: str = Field(min_length=1, max_length=160)
    requirement_type: RequirementType
    target_level: SkillLevel
    importance: float = Field(gt=0)
    is_licence: bool | None = None


class MatchEvidence(SkillGapContractModel):
    required_skill_name: str = Field(min_length=1, max_length=160)
    candidate_skill_id: str | None = Field(min_length=1, max_length=128)
    relation: Literal["EXACT", "ADJACENT", "NONE"]
    source: Literal["TAXONOMY", "SEMANTIC", "HUMAN_REVIEW"]
    confirmed_missing: bool = False
    estimate_label: Literal["STANDARD_ESTIMATE"] | None = None
    similarity: float | None = Field(default=None, ge=0, le=1)
    ontology_distance: float | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def validate_match_reference_and_confirmation(self) -> "MatchEvidence":
        if self.relation in {"EXACT", "ADJACENT"} and self.candidate_skill_id is None:
            raise ValueError("exact and adjacent matches require a candidate skill ID")
        if self.confirmed_missing and (
            self.relation != "NONE"
            or self.candidate_skill_id is not None
            or self.source != "HUMAN_REVIEW"
        ):
            raise ValueError(
                "confirmed missing requires a human-reviewed NONE match without a candidate skill"
            )
        return self


class SkillGapAnalysisRequest(SkillGapContractModel):
    schema_version: Literal["1.0"]
    tenant_id: str = Field(min_length=1, max_length=128)
    candidate_id: str = Field(min_length=1, max_length=128)
    job_id: str = Field(min_length=1, max_length=128)
    application_id: str | None = Field(min_length=1, max_length=128)
    requirement_version: str = Field(min_length=1, max_length=128)
    job_skill_matrix: list[JobSkillRequirement] = Field(min_length=1)
    candidate_skills: list[CandidateSkill]
    match_evidence: list[MatchEvidence]

    @model_validator(mode="after")
    def validate_match_skill_references(self) -> "SkillGapAnalysisRequest":
        skill_ids = [skill.candidate_skill_id for skill in self.candidate_skills]
        if len(skill_ids) != len(set(skill_ids)):
            raise ValueError("candidate skill IDs must be unique")

        known_skill_ids = set(skill_ids)
        for match in self.match_evidence:
            if (
                match.relation in {"EXACT", "ADJACENT"}
                and match.candidate_skill_id not in known_skill_ids
            ):
                raise ValueError(
                    "exact and adjacent matches must reference supplied candidate skills"
                )
        return self


class SkillGapAIConfiguration(SkillGapContractModel):
    enabled: bool = False
    provider_name: str | None = Field(default=None, min_length=1, max_length=64)
    zero_retention_approved: bool = False
    timeout_seconds: float = Field(default=15, gt=0, le=15)


class SanitizedSkillGapExplanationItem(SkillGapContractModel):
    skill_key: str = Field(min_length=1, max_length=32)
    requirement_type: RequirementType
    gap_status: GapStatus
    evidence_state: EvidenceState
    target_level: SkillLevel
    actual_level: SkillLevel | None
    severity: GapSeverity | None
    ramp_up: RampUp | None
    estimate_label: Literal["STANDARD_ESTIMATE"] | None = None


class SanitizedSkillGapExplanationRequest(SkillGapContractModel):
    schema_version: Literal["1.0"]
    items: list[SanitizedSkillGapExplanationItem]


class SkillGapGeneratedExplanationItem(SkillGapContractModel):
    skill_key: str = Field(min_length=1, max_length=32)
    rationale: str = Field(min_length=1, max_length=2000)
    verification_question: str | None = Field(default=None, min_length=1, max_length=500)


class SkillGapGeneratedExplanationResponse(SkillGapContractModel):
    items: list[SkillGapGeneratedExplanationItem]

    @model_validator(mode="after")
    def require_unique_skill_keys(self) -> "SkillGapGeneratedExplanationResponse":
        keys = [item.skill_key for item in self.items]
        if len(keys) != len(set(keys)):
            raise ValueError("generated explanation skill keys must be unique")
        return self


class SkillGapItem(SkillGapContractModel):
    canonical_skill_id: str | None = Field(min_length=1, max_length=128)
    skill_name: str = Field(min_length=1, max_length=160)
    requirement_type: RequirementType
    gap_status: GapStatus
    evidence_state: EvidenceState
    target_level: SkillLevel
    actual_level: SkillLevel | None
    severity: GapSeverity | None
    ramp_up: RampUp | None
    evidence: list[EvidenceReference]
    rationale: str = Field(min_length=1, max_length=2000)
    verification_question: str | None = Field(default=None, min_length=1, max_length=500)
    estimate_label: Literal["STANDARD_ESTIMATE"] | None = None


class SkillGapAnalysisResponse(SkillGapContractModel):
    schema_version: Literal["1.0"]
    requirement_version: str = Field(min_length=1, max_length=128)
    readiness_score: float = Field(ge=0, le=100)
    readiness_tier: ReadinessTier
    mandatory_coverage_pct: float = Field(ge=0, le=100)
    preferred_coverage_pct: float = Field(ge=0, le=100)
    critical_count: int = Field(ge=0)
    moderate_count: int = Field(ge=0)
    minor_count: int = Field(ge=0)
    items: list[SkillGapItem]
    recruiter_trainability_brief: str | None = Field(
        default=None, min_length=1, max_length=4000
    )
    candidate_growth_report: str | None = Field(
        default=None, min_length=1, max_length=4000
    )


class SkillGapReport(SkillGapAnalysisResponse):
    report_id: str = Field(min_length=1, max_length=128)
    tenant_id: str = Field(min_length=1, max_length=128)
    application_id: str | None = Field(min_length=1, max_length=128)
    candidate_id: str = Field(min_length=1, max_length=128)
    job_id: str = Field(min_length=1, max_length=128)
    candidate_visible_at: datetime | None
    created_at: datetime
    is_outdated: bool

    @field_validator("candidate_visible_at", "created_at")
    @classmethod
    def require_timezone_aware_report_timestamps(
        cls, value: datetime | None
    ) -> datetime | None:
        if value is not None and (
            value.tzinfo is None or value.utcoffset() is None
        ):
            raise ValueError("timestamps must include a timezone")
        return value


class SkillGapErrorDetail(SkillGapContractModel):
    field: str = Field(min_length=1, max_length=160)
    issue: str = Field(min_length=1, max_length=500)


class SkillGapError(SkillGapContractModel):
    code: str = Field(min_length=1, max_length=128)
    message: str = Field(min_length=1, max_length=500)
    request_id: str = Field(min_length=1, max_length=128)
    details: list[SkillGapErrorDetail] | None = None


class SkillGapErrorResponse(SkillGapContractModel):
    error: SkillGapError


class SkillGapCorrection(SkillGapContractModel):
    correction_id: str = Field(min_length=1, max_length=128)
    item_skill_name: str = Field(min_length=1, max_length=160)
    field: Literal["gapStatus", "evidenceState", "targetLevel", "actualLevel"]
    previous_value: str | None
    corrected_value: str | None
    source: Literal["CANDIDATE", "RECRUITER", "HIRING_MANAGER", "ADMIN"]
    reviewer_id: str = Field(min_length=1, max_length=128)
    corrected_at: datetime

    @field_validator("corrected_at")
    @classmethod
    def require_timezone_aware_correction_timestamp(
        cls, value: datetime
    ) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("timestamps must include a timezone")
        return value
