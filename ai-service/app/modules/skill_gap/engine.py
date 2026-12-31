from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from .schemas import (
    EvidenceReference,
    EvidenceSource,
    EvidenceState,
    CandidateSkill,
    GapSeverity,
    GapStatus,
    JobSkillRequirement,
    MatchEvidence,
    RampUp,
    ReadinessTier,
    RequirementType,
    SkillGapAnalysisRequest,
    SkillGapAnalysisResponse,
    SkillGapItem,
    SkillLevel,
)
from .utils import (
    level_distance,
    level_rank,
    normalize_skill_name,
    ramp_up_from_distance,
    requirement_score,
)

_TWO_DECIMAL_PLACES = Decimal("0.01")
_MAX_DEVELOPING_CRITICAL_COUNT = 2
_BELOW_THRESHOLD_TIERS = {
    ReadinessTier.NEAR_READY_TRAINABLE,
    ReadinessTier.DEVELOPING_FIT,
    ReadinessTier.SIGNIFICANT_GAP,
}


def _decimal(value: Decimal | float | int) -> Decimal:
    return Decimal(str(value))


def _rounded(value: Decimal) -> float:
    return float(value.quantize(_TWO_DECIMAL_PLACES, rounding=ROUND_HALF_UP))


@dataclass(frozen=True, slots=True)
class SkillGapEngineConfig:
    """Configurable provisional readiness and ramp-up thresholds."""

    mandatory_weight: Decimal = Decimal("0.80")
    preferred_weight: Decimal = Decimal("0.20")
    role_ready_min_mandatory_coverage_pct: Decimal = Decimal("85")
    zero_critical_below_coverage_tier: ReadinessTier = (
        ReadinessTier.NEAR_READY_TRAINABLE
    )
    developing_fit_max_critical_count: int = _MAX_DEVELOPING_CRITICAL_COUNT
    short_ramp_up_max_distance: Decimal = Decimal("1")
    medium_ramp_up_max_distance: Decimal = Decimal("2")
    default_adjacent_ontology_distance: Decimal = Decimal("1")

    def __post_init__(self) -> None:
        mandatory_weight = _decimal(self.mandatory_weight)
        preferred_weight = _decimal(self.preferred_weight)
        coverage_threshold = _decimal(self.role_ready_min_mandatory_coverage_pct)
        short_distance = _decimal(self.short_ramp_up_max_distance)
        medium_distance = _decimal(self.medium_ramp_up_max_distance)
        adjacent_distance = _decimal(self.default_adjacent_ontology_distance)

        if (
            not mandatory_weight.is_finite()
            or not preferred_weight.is_finite()
            or mandatory_weight < 0
            or preferred_weight < 0
            or mandatory_weight + preferred_weight != Decimal("1")
        ):
            raise ValueError("readiness weights must be finite, non-negative, and sum to 1")
        if (
            not coverage_threshold.is_finite()
            or coverage_threshold < 0
            or coverage_threshold > 100
        ):
            raise ValueError("ROLE_READY coverage threshold must be between 0 and 100")
        if self.zero_critical_below_coverage_tier not in _BELOW_THRESHOLD_TIERS:
            raise ValueError(
                "zero-critical below-threshold tier cannot be ROLE_READY"
            )
        if self.developing_fit_max_critical_count < 1:
            raise ValueError("developing-fit critical count must be at least 1")
        if (
            not short_distance.is_finite()
            or not medium_distance.is_finite()
            or not adjacent_distance.is_finite()
            or short_distance < 0
            or medium_distance < short_distance
            or adjacent_distance < 0
        ):
            raise ValueError("ramp-up distance thresholds are invalid")


DEFAULT_SKILL_GAP_ENGINE_CONFIG = SkillGapEngineConfig()


def _requirement_evidence(
    requirement: JobSkillRequirement,
    match_evidence: list[MatchEvidence],
) -> list[MatchEvidence]:
    normalized_name = normalize_skill_name(requirement.skill_name)
    return [
        evidence
        for evidence in match_evidence
        if normalize_skill_name(evidence.required_skill_name) == normalized_name
    ]


def _candidate_skills_for_requirement(
    requirement: JobSkillRequirement,
    candidate_skills: list[CandidateSkill],
) -> list[CandidateSkill]:
    if requirement.canonical_skill_id is not None:
        return [
            skill
            for skill in candidate_skills
            if skill.canonical_skill_id == requirement.canonical_skill_id
        ]

    normalized_name = normalize_skill_name(requirement.skill_name)
    return [
        skill
        for skill in candidate_skills
        if normalize_skill_name(skill.skill_name) == normalized_name
    ]


def _best_candidate_skill(
    candidate_skills: list[CandidateSkill],
) -> CandidateSkill | None:
    if not candidate_skills:
        return None
    return min(
        candidate_skills,
        key=lambda skill: (
            -level_rank(skill.level),
            0 if skill.verification_status == "VERIFIED" else 1,
            normalize_skill_name(skill.skill_name),
            skill.candidate_skill_id,
        ),
    )


def _evidence_key(evidence: EvidenceReference) -> tuple[str, str, str, float]:
    return (
        evidence.source.value,
        evidence.reference_id or "",
        evidence.summary,
        evidence.confidence if evidence.confidence is not None else -1.0,
    )


def _unique_evidence(
    *evidence_groups: list[EvidenceReference],
) -> list[EvidenceReference]:
    unique = {_evidence_key(evidence): evidence for group in evidence_groups for evidence in group}
    return [unique[key] for key in sorted(unique)]


def _severity_for_requirement(
    requirement: JobSkillRequirement,
    *,
    confirmed_missing: bool,
) -> GapSeverity | None:
    if requirement.requirement_type is RequirementType.PREFERRED:
        return GapSeverity.MINOR
    if confirmed_missing:
        return GapSeverity.CRITICAL
    return GapSeverity.MODERATE


def _ramp_for_level_gap(
    actual_level: SkillLevel,
    target_level: SkillLevel,
    config: SkillGapEngineConfig,
) -> RampUp:
    distance = Decimal(level_distance(actual_level, target_level))
    return ramp_up_from_distance(
        distance,
        _decimal(config.short_ramp_up_max_distance),
        _decimal(config.medium_ramp_up_max_distance),
    )


def _adjacent_match(
    evidence: list[MatchEvidence],
    candidate_skills_by_id: dict[str, list[CandidateSkill]],
) -> tuple[MatchEvidence, CandidateSkill] | None:
    candidates: list[tuple[MatchEvidence, CandidateSkill]] = []
    for match in evidence:
        if match.relation != "ADJACENT" or match.candidate_skill_id is None:
            continue
        skills = candidate_skills_by_id.get(match.candidate_skill_id, [])
        if not skills:
            continue
        skill = _best_candidate_skill(skills)
        if skill is not None:
            candidates.append((match, skill))

    if not candidates:
        return None

    return min(
        candidates,
        key=lambda pair: (
            -(pair[0].similarity if pair[0].similarity is not None else -1.0),
            pair[0].ontology_distance
            if pair[0].ontology_distance is not None
            else float("inf"),
            -level_rank(pair[1].level),
            pair[1].candidate_skill_id,
        ),
    )


def _match_reference(
    match: MatchEvidence,
    requirement: JobSkillRequirement,
    candidate_skill: CandidateSkill,
    *,
    is_standard_estimate: bool,
) -> EvidenceReference:
    if is_standard_estimate:
        summary = (
            f"Standard estimate: {candidate_skill.skill_name} is semantically "
            f"adjacent to {requirement.skill_name}."
        )
    elif match.relation == "EXACT":
        summary = f"Match evidence identifies an exact match for {requirement.skill_name}."
    else:
        summary = (
            f"Match evidence identifies {candidate_skill.skill_name} as adjacent "
            f"to {requirement.skill_name}."
        )
    return EvidenceReference(
        source=EvidenceSource.MATCH,
        summary=summary,
        confidence=match.similarity,
    )


def _assess_requirement(
    requirement: JobSkillRequirement,
    request: SkillGapAnalysisRequest,
    candidate_skills_by_id: dict[str, list[CandidateSkill]],
    config: SkillGapEngineConfig,
) -> tuple[SkillGapItem, Decimal]:
    matches = _requirement_evidence(requirement, request.match_evidence)
    direct_skills = _candidate_skills_for_requirement(
        requirement,
        request.candidate_skills,
    )

    exact_matches = [
        match
        for match in matches
        if match.relation == "EXACT" and match.candidate_skill_id is not None
    ]
    for match in exact_matches:
        direct_skills.extend(
            candidate_skills_by_id.get(match.candidate_skill_id or "", [])
        )

    candidate_skill = _best_candidate_skill(direct_skills)
    target_level = requirement.target_level
    estimate_label: Literal["STANDARD_ESTIMATE"] | None = None

    if candidate_skill is not None:
        if level_rank(candidate_skill.level) >= level_rank(target_level):
            gap_status = GapStatus.FULLY_MET
            severity = None
            ramp_up = None
            rationale = (
                f"Evidence indicates {requirement.skill_name} meets or exceeds "
                f"the required {target_level.value} level."
            )
        else:
            gap_status = GapStatus.PROFICIENCY_DEFICIT
            severity = _severity_for_requirement(requirement, confirmed_missing=False)
            ramp_up = _ramp_for_level_gap(candidate_skill.level, target_level, config)
            rationale = (
                f"Evidence indicates {requirement.skill_name} at "
                f"{candidate_skill.level.value} level, below the required "
                f"{target_level.value} level."
            )
        evidence = _unique_evidence(candidate_skill.evidence)
        for exact_match in exact_matches:
            evidence = _unique_evidence(
                evidence,
                [
                    _match_reference(
                        exact_match,
                        requirement,
                        candidate_skill,
                        is_standard_estimate=False,
                    )
                ],
            )
        item = SkillGapItem(
            canonical_skill_id=requirement.canonical_skill_id,
            skill_name=requirement.skill_name,
            requirement_type=requirement.requirement_type,
            gap_status=gap_status,
            evidence_state=EvidenceState.EVIDENCED,
            target_level=target_level,
            actual_level=candidate_skill.level,
            severity=severity,
            ramp_up=ramp_up,
            evidence=evidence,
            rationale=rationale,
            verification_question=None,
        )
        return item, requirement_score(gap_status, candidate_skill.level, target_level)

    adjacent = _adjacent_match(matches, candidate_skills_by_id)
    if adjacent is not None:
        adjacent_evidence, candidate_skill = adjacent
        is_standard_estimate = (
            requirement.canonical_skill_id is None
            and adjacent_evidence.source == "SEMANTIC"
        ) or adjacent_evidence.estimate_label == "STANDARD_ESTIMATE"
        if is_standard_estimate:
            estimate_label = "STANDARD_ESTIMATE"

        ontology_distance = (
            _decimal(adjacent_evidence.ontology_distance)
            if adjacent_evidence.ontology_distance is not None
            else _decimal(config.default_adjacent_ontology_distance)
        )
        proficiency_distance = Decimal(
            level_distance(candidate_skill.level, target_level)
        )
        ramp_up = ramp_up_from_distance(
            ontology_distance + proficiency_distance,
            _decimal(config.short_ramp_up_max_distance),
            _decimal(config.medium_ramp_up_max_distance),
        )
        severity = _severity_for_requirement(requirement, confirmed_missing=False)
        match_reference = _match_reference(
            adjacent_evidence,
            requirement,
            candidate_skill,
            is_standard_estimate=is_standard_estimate,
        )
        evidence = _unique_evidence(candidate_skill.evidence, [match_reference])
        item = SkillGapItem(
            canonical_skill_id=requirement.canonical_skill_id,
            skill_name=requirement.skill_name,
            requirement_type=requirement.requirement_type,
            gap_status=GapStatus.TRANSFERABLE_ADJACENT,
            evidence_state=EvidenceState.EVIDENCED,
            target_level=target_level,
            actual_level=candidate_skill.level,
            severity=severity,
            ramp_up=ramp_up,
            evidence=evidence,
            rationale=(
                f"Evidence for {candidate_skill.skill_name} is related to "
                f"{requirement.skill_name}, but direct evidence for "
                f"{requirement.skill_name} was not provided."
            ),
            verification_question=(
                f"Have you used {requirement.skill_name} directly?"
            ),
            estimate_label=estimate_label,
        )
        return item, requirement_score(
            GapStatus.TRANSFERABLE_ADJACENT,
            candidate_skill.level,
            target_level,
        )

    confirmed_missing = any(match.confirmed_missing for match in matches)
    if confirmed_missing:
        severity = _severity_for_requirement(requirement, confirmed_missing=True)
        item = SkillGapItem(
            canonical_skill_id=requirement.canonical_skill_id,
            skill_name=requirement.skill_name,
            requirement_type=requirement.requirement_type,
            gap_status=GapStatus.MISSING,
            evidence_state=EvidenceState.CONFIRMED_MISSING,
            target_level=target_level,
            actual_level=None,
            severity=severity,
            ramp_up=RampUp.LONG,
            evidence=[
                EvidenceReference(
                    source=EvidenceSource.HUMAN_REVIEW,
                    summary=(
                        f"Human review confirmed {requirement.skill_name} is absent "
                        "and no adjacent skill was identified."
                    ),
                )
            ],
            rationale=(
                f"Human review confirmed {requirement.skill_name} is absent "
                "and no related skill was identified."
            ),
            verification_question=None,
        )
        return item, requirement_score(GapStatus.MISSING, None, target_level)

    item = SkillGapItem(
        canonical_skill_id=requirement.canonical_skill_id,
        skill_name=requirement.skill_name,
        requirement_type=requirement.requirement_type,
        gap_status=GapStatus.MISSING,
        evidence_state=EvidenceState.NOT_EVIDENCED_IN_CV,
        target_level=target_level,
        actual_level=None,
        severity=None,
        ramp_up=None,
        evidence=[],
        rationale=(
            f"The supplied candidate data does not evidence {requirement.skill_name}; "
            "this is not confirmation that the candidate lacks it."
        ),
        verification_question=(
            f"Can you describe your experience with {requirement.skill_name}?"
        ),
    )
    return item, requirement_score(GapStatus.MISSING, None, target_level)


def _weighted_coverage(
    assessments: list[tuple[JobSkillRequirement, SkillGapItem, Decimal]],
    requirement_type: RequirementType,
) -> Decimal:
    selected = [
        (requirement, item)
        for requirement, item, _ in assessments
        if requirement.requirement_type is requirement_type
    ]
    if not selected:
        return Decimal("100")

    total_importance = sum(
        (_decimal(requirement.importance) for requirement, _ in selected),
        Decimal("0"),
    )
    fully_met_importance = sum(
        (
            _decimal(requirement.importance)
            for requirement, item in selected
            if item.gap_status is GapStatus.FULLY_MET
        ),
        Decimal("0"),
    )
    return fully_met_importance / total_importance * Decimal("100")


def _weighted_readiness(
    assessments: list[tuple[JobSkillRequirement, SkillGapItem, Decimal]],
    config: SkillGapEngineConfig,
) -> Decimal:
    category_scores: dict[RequirementType, Decimal] = {}
    for requirement_type in RequirementType:
        selected = [
            (requirement, score)
            for requirement, _, score in assessments
            if requirement.requirement_type is requirement_type
        ]
        if not selected:
            continue
        total_importance = sum(
            (_decimal(requirement.importance) for requirement, _ in selected),
            Decimal("0"),
        )
        category_scores[requirement_type] = sum(
            (
                _decimal(requirement.importance) * score
                for requirement, score in selected
            ),
            Decimal("0"),
        ) / total_importance

    if not category_scores:
        return Decimal("0")
    if len(category_scores) == 1:
        return next(iter(category_scores.values())) * Decimal("100")

    weighted_score = (
        _decimal(config.mandatory_weight)
        * category_scores[RequirementType.MANDATORY]
        + _decimal(config.preferred_weight)
        * category_scores[RequirementType.PREFERRED]
    )
    return weighted_score * Decimal("100")


def _readiness_tier(
    critical_count: int,
    mandatory_coverage_pct: Decimal,
    config: SkillGapEngineConfig,
) -> ReadinessTier:
    if critical_count == 0:
        if mandatory_coverage_pct >= _decimal(
            config.role_ready_min_mandatory_coverage_pct
        ):
            return ReadinessTier.ROLE_READY
        return config.zero_critical_below_coverage_tier
    if critical_count <= config.developing_fit_max_critical_count:
        return ReadinessTier.DEVELOPING_FIT
    return ReadinessTier.SIGNIFICANT_GAP


def _severity_sort_key(item: SkillGapItem) -> int:
    severity_order = {
        GapSeverity.CRITICAL: 0,
        GapSeverity.MODERATE: 1,
        GapSeverity.MINOR: 2,
        None: 3,
    }
    return severity_order[item.severity]


def analyze_skill_gaps(
    request: SkillGapAnalysisRequest,
    config: SkillGapEngineConfig = DEFAULT_SKILL_GAP_ENGINE_CONFIG,
) -> SkillGapAnalysisResponse:
    candidate_skills_by_id: dict[str, list] = {}
    for skill in request.candidate_skills:
        candidate_skills_by_id.setdefault(skill.candidate_skill_id, []).append(skill)

    assessments = [
        (
            requirement,
            *_assess_requirement(
                requirement,
                request,
                candidate_skills_by_id,
                config,
            ),
        )
        for requirement in request.job_skill_matrix
    ]
    items = [
        item
        for _, item, _ in sorted(
            assessments,
            key=lambda assessment: (
                _severity_sort_key(assessment[1]),
                0 if assessment[0].requirement_type is RequirementType.MANDATORY else 1,
                -_decimal(assessment[0].importance),
                normalize_skill_name(assessment[0].skill_name),
                assessment[0].canonical_skill_id or "",
                assessment[1].gap_status.value,
            ),
        )
    ]

    mandatory_coverage = _weighted_coverage(
        assessments,
        RequirementType.MANDATORY,
    )
    preferred_coverage = _weighted_coverage(
        assessments,
        RequirementType.PREFERRED,
    )
    critical_count = sum(item.severity is GapSeverity.CRITICAL for item in items)
    moderate_count = sum(item.severity is GapSeverity.MODERATE for item in items)
    minor_count = sum(item.severity is GapSeverity.MINOR for item in items)
    tier_coverage = _decimal(_rounded(mandatory_coverage))

    return SkillGapAnalysisResponse(
        schema_version=request.schema_version,
        requirement_version=request.requirement_version,
        readiness_score=_rounded(_weighted_readiness(assessments, config)),
        readiness_tier=_readiness_tier(
            critical_count,
            tier_coverage,
            config,
        ),
        mandatory_coverage_pct=_rounded(mandatory_coverage),
        preferred_coverage_pct=_rounded(preferred_coverage),
        critical_count=critical_count,
        moderate_count=moderate_count,
        minor_count=minor_count,
        items=items,
    )
