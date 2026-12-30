"""Phase 2 Deterministic Candidate Ranking Core (AI-SPEC-05, SRS §11.4 / §12).

Pure, side-effect-free ranking pipeline built exclusively on exact `Decimal`
(`ROUND_HALF_UP`) math and YAML configuration policies:
- Strict tenant & job isolation (`RankingIsolationError`).
- BR-004 applied pillar weights validation (`InvalidWeightsError`).
- Preserves DEV-15 `composite_score` baseline (never recalculates pillar weights).
- Mandatory coverage handling + configurable penalty cap (exempting missing-evidence
  / sparse / low-confidence CVs per AI-SPEC-05 safeguards).
- Deterministic proficiency depth scoring, top-K cross-encoder reranking, config-driven
  tier/confidence classification, versioned tie-breaking, DEV-19 comparative deltas,
  and deterministic blind-safe candidate labels.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
import hashlib
from typing import Mapping, Optional, Sequence

from ..schemas import (
    AppliedWeights,
    ComparativeDeltaAttributes,
    EvaluationStatus,
    GapStatus,
    MatchStatus,
    RankComponents,
    RankedCandidate,
    RankedLeaderboard,
    ReadinessTier,
    SemanticMatchResult,
    SkillGapReport,
    TenantPolicyConfig,
)
from ..utils import (
    ConfidenceThresholdsConfig,
    ScoringPolicyConfig,
    TiersConfig,
    clamp_decimal,
    load_confidence_config,
    load_scoring_policy,
    load_tiers_config,
    quantize_2dp,
    quantize_4dp,
)
from .reranker import (
    CrossEncoderScorer,
    LazyCrossEncoderScorer,
    RerankCandidateInput,
    apply_topk_rerank,
)
from .tiebreak import TiebreakMetrics, build_tiebreak_keys, sort_by_tiebreak
from .tiers import classify_confidence_band, classify_match_tier

_ZERO_2DP = Decimal("0.00")
_HUNDRED_2DP = Decimal("100.00")
_NEG_HUNDRED_2DP = Decimal("-100.00")
_ONE_4DP = Decimal("1.0000")

_GAP_STATUS_PROFICIENCY_POINTS: dict[GapStatus, Decimal] = {
    GapStatus.FULLY_MET: Decimal("100.00"),
    GapStatus.TRANSFERABLE_ADJACENT: Decimal("70.00"),
    GapStatus.PROFICIENCY_DEFICIT: Decimal("50.00"),
    GapStatus.MISSING: Decimal("0.00"),
}

_MATCH_TO_EVALUATION_STATUS: dict[MatchStatus, EvaluationStatus] = {
    MatchStatus.PENDING: EvaluationStatus.PENDING,
    MatchStatus.IN_PROGRESS: EvaluationStatus.IN_PROGRESS,
    MatchStatus.COMPLETED: EvaluationStatus.COMPLETED,
    MatchStatus.FALLBACK_COMPLETED: EvaluationStatus.FALLBACK_COMPLETED,
    MatchStatus.OUTDATED_BENCHMARK: EvaluationStatus.OUTDATED_BENCHMARK,
    MatchStatus.FAILED: EvaluationStatus.FAILED,
}


class RankingIsolationError(ValueError):
    """Raised when cross-tenant or wrong-job records are supplied to the ranker."""


class InvalidWeightsError(ValueError):
    """Raised when `applied_weights_json` violates BR-004 (non-negative ints summing to 100)."""


class MissingSkillGapError(ValueError):
    """Raised in strict mode when a `SemanticMatchResult` has no matching `SkillGapReport`."""


@dataclass(frozen=True)
class _PreparedCandidate:
    match: SemanticMatchResult
    skill_gap: Optional[SkillGapReport]
    candidate_label: str
    evaluation_id: str
    base_score: Decimal
    working_score: Decimal
    mandatory_coverage_ratio: Decimal
    mandatory_coverage_pct: Decimal
    readiness_index_score: Decimal
    readiness_tier: ReadinessTier
    critical_cnt: int
    moderate_cnt: int
    minor_cnt: int
    proficiency_depth_score: Optional[Decimal]
    is_missing_evidence: bool
    penalty_cap_applied: bool
    penalty_cap_value: Optional[Decimal]
    status: EvaluationStatus


@dataclass(frozen=True)
class _ScoredCandidate:
    prepared: _PreparedCandidate
    final_score: Decimal
    rerank_score: Optional[Decimal]


def validate_applied_weights(weights: AppliedWeights) -> None:
    """Enforce BR-004: pillar weights must be non-negative integers summing to 100."""
    pillars = (
        ("skills", weights.skills),
        ("experience", weights.experience),
        ("domain", weights.domain),
        ("education", weights.education),
    )
    total = 0
    for name, value in pillars:
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise InvalidWeightsError(
                f"Pillar weight '{name}' must be a non-negative integer (got {value!r})."
            )
        total += value

    if total != 100:
        raise InvalidWeightsError(
            f"applied_weights_json pillars must sum to exactly 100 (got {total})."
        )


def compute_proficiency_depth_score(
    skill_gap: Optional[SkillGapReport],
) -> Optional[Decimal]:
    """Compute deterministic `[0.00, 100.00]` proficiency depth score from `gap_items`."""
    if skill_gap is None or not skill_gap.gap_items:
        return None

    weighted_total = _ZERO_2DP
    weight_sum = Decimal("0")
    for item in skill_gap.gap_items:
        weight = Decimal("2") if item.is_mandatory else Decimal("1")
        points = _GAP_STATUS_PROFICIENCY_POINTS[item.gap_status]
        weighted_total += weight * points
        weight_sum += weight

    if weight_sum == 0:
        return None
    return clamp_decimal(quantize_2dp(weighted_total / weight_sum), _ZERO_2DP, _HUNDRED_2DP)


_LABEL_PREFIX = "Candidate #A-"
_LABEL_BASE_HEX_CHARS = 6


def derive_blind_candidate_label(application_id: str, *, hex_chars: int = _LABEL_BASE_HEX_CHARS) -> str:
    """Derive a stable, deterministic, blind-safe candidate label (never raw PII).

    Uses a SHA-256 digest of `application_id` (6 hex chars = 16.7M codes by default).
    Use `assign_unique_candidate_labels` when labelling a whole cohort so labels are
    guaranteed unique within a leaderboard.
    """
    if not 4 <= hex_chars <= 64:
        raise ValueError(f"hex_chars must be within [4, 64] (got {hex_chars}).")
    digest = hashlib.sha256(application_id.encode("utf-8")).hexdigest().upper()
    return f"{_LABEL_PREFIX}{digest[:hex_chars]}"


def assign_unique_candidate_labels(
    application_ids: Sequence[str],
    upstream_labels: Optional[Mapping[str, str]] = None,
) -> dict[str, str]:
    """Assign deterministic, collision-free blind labels for a leaderboard cohort.

    - Upstream labels (e.g. DEV-07 / blind-policy assigned) take precedence and must be unique.
    - Remaining ids are processed in sorted order (input-order independent); on a digest
      collision the label is lengthened until unique, so no two candidates share a label.
    """
    provided = {
        app_id: label.strip()
        for app_id, label in (upstream_labels or {}).items()
        if app_id in set(application_ids) and label and label.strip()
    }
    if len(set(provided.values())) != len(provided):
        raise RankingIsolationError("Upstream candidate_labels must be unique within a leaderboard.")

    labels: dict[str, str] = dict(provided)
    used: set[str] = set(provided.values())
    for app_id in sorted(set(application_ids) - provided.keys()):
        hex_chars = _LABEL_BASE_HEX_CHARS
        label = derive_blind_candidate_label(app_id, hex_chars=hex_chars)
        while label in used:
            hex_chars += 2
            label = derive_blind_candidate_label(app_id, hex_chars=hex_chars)
        labels[app_id] = label
        used.add(label)
    return labels


def compute_median_decimal(values: Sequence[Decimal]) -> Decimal:
    """Compute exact `Decimal` median quantized to 2dp (`ROUND_HALF_UP`)."""
    if not values:
        return _ZERO_2DP
    ordered = sorted(quantize_2dp(v) for v in values)
    count = len(ordered)
    mid = count // 2
    if count % 2 == 1:
        return ordered[mid]
    return quantize_2dp((ordered[mid - 1] + ordered[mid]) / Decimal("2"))


def _build_differentiators_and_tradeoffs(
    prepared: _PreparedCandidate,
    final_score: Decimal,
    median_score: Decimal,
    low_confidence_alert_flag: bool,
) -> tuple[list[str], list[str]]:
    differentiators: list[str] = []
    tradeoffs: list[str] = []

    if (
        prepared.match.mandatory_total_count > 0
        and prepared.match.mandatory_met_count == prepared.match.mandatory_total_count
    ):
        differentiators.append("All mandatory skills satisfied")
    if prepared.critical_cnt == 0:
        differentiators.append("Zero critical skill gaps")
    if prepared.match.score_skills >= Decimal("85.00"):
        differentiators.append("Strong technical skills sub-score")
    if prepared.match.score_exp >= Decimal("85.00"):
        differentiators.append("Strong relevant experience depth")
    if prepared.readiness_index_score >= Decimal("80.00"):
        differentiators.append("High skill-gap readiness index")
    if final_score > median_score:
        differentiators.append("Above job cohort median score")

    if prepared.penalty_cap_applied and prepared.penalty_cap_value is not None:
        tradeoffs.append(
            f"Mandatory-gap penalty cap applied ({prepared.penalty_cap_value})"
        )
    if prepared.critical_cnt > 0:
        tradeoffs.append(f"{prepared.critical_cnt} critical skill gap(s) identified")
    if prepared.moderate_cnt > 0:
        tradeoffs.append(f"{prepared.moderate_cnt} moderate skill gap(s) identified")
    if low_confidence_alert_flag:
        tradeoffs.append("Low AI confidence flagged for human review (score unpenalized)")
    if prepared.match.match_status == MatchStatus.FALLBACK_COMPLETED:
        tradeoffs.append("Evaluated via deterministic rule fallback")

    return differentiators[:4], tradeoffs[:4]


def rank_candidates(
    tenant_id: str,
    job_id: str,
    requirement_version: int,
    match_results: Sequence[SemanticMatchResult],
    skill_gap_reports: Sequence[SkillGapReport],
    tenant_policy: TenantPolicyConfig,
    *,
    scoring_policy: Optional[ScoringPolicyConfig] = None,
    tiers_config: Optional[TiersConfig] = None,
    confidence_config: Optional[ConfidenceThresholdsConfig] = None,
    scorer: Optional[CrossEncoderScorer] = None,
    top_k_override: Optional[int] = None,
    computed_at: Optional[datetime] = None,
    strict_skill_gap: bool = False,
    candidate_labels: Optional[Mapping[str, str]] = None,
) -> tuple[RankedLeaderboard, bool]:
    """Deterministically rank active candidates for a single tenant job requisition.

    `candidate_labels` optionally supplies upstream blind labels (`application_id -> label`);
    any candidate without one receives a deterministic collision-free derived label.
    Records scored against a different `requirement_version` are surfaced as
    `OUTDATED_BENCHMARK` (SRS §11.5, BR-008) rather than presented as current.

    Returns `(RankedLeaderboard, reranker_applied)`.
    """
    policy = scoring_policy if scoring_policy is not None else load_scoring_policy()
    tiers_cfg = tiers_config if tiers_config is not None else load_tiers_config()
    conf_cfg = (
        confidence_config if confidence_config is not None else load_confidence_config()
    )
    timestamp = computed_at if computed_at is not None else datetime.now(timezone.utc)

    # 1. Strict tenant & job isolation checks (fail closed).
    if tenant_policy.tenant_id != tenant_id:
        raise RankingIsolationError(
            f"TenantPolicyConfig tenant_id={tenant_policy.tenant_id!r} "
            f"does not match target tenant_id={tenant_id!r}."
        )

    seen_applications: set[str] = set()
    for match in match_results:
        if match.tenant_id != tenant_id:
            raise RankingIsolationError(
                f"Cross-tenant SemanticMatchResult rejected: match_id={match.match_id!r}, "
                f"tenant_id={match.tenant_id!r} != {tenant_id!r}."
            )
        if match.job_id != job_id:
            raise RankingIsolationError(
                f"Wrong-job SemanticMatchResult rejected: match_id={match.match_id!r}, "
                f"job_id={match.job_id!r} != {job_id!r}."
            )
        if match.application_id in seen_applications:
            raise RankingIsolationError(
                f"Duplicate application_id={match.application_id!r} in match_results."
            )
        seen_applications.add(match.application_id)
        # 2. BR-004 applied pillar weights validation.
        validate_applied_weights(match.applied_weights_json)

    gap_by_app: dict[str, SkillGapReport] = {}
    for report in skill_gap_reports:
        if report.tenant_id != tenant_id:
            raise RankingIsolationError(
                f"Cross-tenant SkillGapReport rejected: gap_report_id={report.gap_report_id!r}, "
                f"tenant_id={report.tenant_id!r} != {tenant_id!r}."
            )
        if report.job_id != job_id:
            raise RankingIsolationError(
                f"Wrong-job SkillGapReport rejected: gap_report_id={report.gap_report_id!r}, "
                f"job_id={report.job_id!r} != {job_id!r}."
            )
        if report.application_id is not None:
            if report.application_id in gap_by_app:
                raise RankingIsolationError(
                    f"Duplicate SkillGapReport for application_id={report.application_id!r} "
                    f"(gap_report_ids={gap_by_app[report.application_id].gap_report_id!r}, "
                    f"{report.gap_report_id!r})."
                )
            gap_by_app[report.application_id] = report

    # Resolve reranker instance up front so version is always recorded cleanly.
    active_scorer: CrossEncoderScorer = (
        scorer
        if scorer is not None
        else LazyCrossEncoderScorer(
            model_name=policy.reranker.model_name,
            fallback_model_name=policy.reranker.fallback_model_name,
        )
    )

    if not match_results:
        empty_leaderboard = RankedLeaderboard(
            tenant_id=tenant_id,
            job_id=job_id,
            requirement_version=requirement_version,
            scoring_policy_version=policy.scoring_policy_version,
            reranker_version=(
                active_scorer.model_version if policy.reranker.enabled else "disabled"
            ),
            tiebreak_version=policy.tiebreak_version,
            blind_mode_applied=tenant_policy.blind_mode_enabled,
            total_candidates=0,
            ranked_candidates=[],
            computed_at=timestamp,
        )
        return empty_leaderboard, False

    # 3. Prepare candidates from DEV-15 baseline + DEV-17 gap reports + penalty cap.
    prepared_list: list[_PreparedCandidate] = []
    cap_score = quantize_2dp(tenant_policy.mandatory_penalty_cap_score)
    label_by_app = assign_unique_candidate_labels(
        [m.application_id for m in match_results], candidate_labels
    )

    for match in match_results:
        skill_gap = gap_by_app.get(match.application_id)
        if skill_gap is None and strict_skill_gap:
            raise MissingSkillGapError(
                f"Missing SkillGapReport for application_id={match.application_id!r}."
            )

        base_score = quantize_2dp(match.composite_score)

        if match.mandatory_total_count > 0:
            mandatory_ratio = quantize_4dp(
                Decimal(match.mandatory_met_count) / Decimal(match.mandatory_total_count)
            )
        else:
            mandatory_ratio = _ONE_4DP

        if skill_gap is not None:
            readiness_score = quantize_2dp(skill_gap.readiness_index_score)
            readiness_tier = skill_gap.readiness_tier
            mandatory_cov_pct = quantize_2dp(skill_gap.mandatory_coverage_pct)
            critical_cnt = skill_gap.critical_cnt
            moderate_cnt = skill_gap.moderate_cnt
            minor_cnt = skill_gap.minor_cnt
        else:
            readiness_score = _ZERO_2DP
            readiness_tier = ReadinessTier.SIGNIFICANT_GAP
            mandatory_cov_pct = quantize_2dp(mandatory_ratio * _HUNDRED_2DP)
            critical_cnt = 0
            moderate_cnt = 0
            minor_cnt = 0

        is_missing_evidence = (
            match.confidence_score < tenant_policy.confidence_alert_threshold
            or match.match_status == MatchStatus.FALLBACK_COMPLETED
            or len(match.evidence_items_json) == 0
        )

        # Apply configurable mandatory-gap penalty cap ONLY when all guardrails permit.
        penalty_enabled = (
            tenant_policy.mandatory_penalty_cap_enabled
            and policy.mandatory_gap_penalty.enabled
        )
        has_critical_mandatory_gap = (
            match.mandatory_met_count < match.mandatory_total_count
            and critical_cnt > 0
        )
        exempt_missing_evidence = (
            is_missing_evidence
            and not policy.mandatory_gap_penalty.apply_on_missing_evidence
        )

        if (
            penalty_enabled
            and has_critical_mandatory_gap
            and not exempt_missing_evidence
            and base_score > cap_score
        ):
            working_score = cap_score
            penalty_cap_applied = True
            penalty_cap_value: Optional[Decimal] = cap_score
        else:
            working_score = base_score
            penalty_cap_applied = False
            penalty_cap_value = None

        proficiency_depth = compute_proficiency_depth_score(skill_gap)
        eval_status = _MATCH_TO_EVALUATION_STATUS.get(
            match.match_status, EvaluationStatus.COMPLETED
        )
        # BR-008: scores computed against a different requirement version are stale.
        version_mismatch = match.requirement_version != requirement_version or (
            skill_gap is not None and skill_gap.requirement_version != requirement_version
        )
        if version_mismatch and eval_status != EvaluationStatus.FAILED:
            eval_status = EvaluationStatus.OUTDATED_BENCHMARK

        prepared_list.append(
            _PreparedCandidate(
                match=match,
                skill_gap=skill_gap,
                candidate_label=label_by_app[match.application_id],
                evaluation_id=f"eval-{match.application_id}-v{requirement_version}",
                base_score=base_score,
                working_score=working_score,
                mandatory_coverage_ratio=mandatory_ratio,
                mandatory_coverage_pct=mandatory_cov_pct,
                readiness_index_score=readiness_score,
                readiness_tier=readiness_tier,
                critical_cnt=critical_cnt,
                moderate_cnt=moderate_cnt,
                minor_cnt=minor_cnt,
                proficiency_depth_score=proficiency_depth,
                is_missing_evidence=is_missing_evidence,
                penalty_cap_applied=penalty_cap_applied,
                penalty_cap_value=penalty_cap_value,
                status=eval_status,
            )
        )

    # 4. Stage 1 Top-K Cross-Encoder Reranking.
    effective_top_k = (
        top_k_override if top_k_override is not None else policy.reranker.top_k
    )
    rerank_alpha = policy.reranker.alpha

    if policy.reranker.enabled and effective_top_k > 0:
        rerank_inputs = [
            RerankCandidateInput(
                application_id=item.match.application_id,
                base_score=item.working_score,
                semantic_cosine_score=item.match.semantic_cosine_score,
                mandatory_coverage_ratio=item.mandatory_coverage_ratio,
                mandatory_met_count=item.match.mandatory_met_count,
                readiness_index_score=item.readiness_index_score,
                evidence_items=tuple(item.match.evidence_items_json),
                penalty_cap_applied=item.penalty_cap_applied,
                penalty_cap_value=item.penalty_cap_value,
                protect_missing_evidence=item.is_missing_evidence,
            )
            for item in prepared_list
        ]
        rerank_outputs, reranker_version, reranker_applied = apply_topk_rerank(
            rerank_inputs,
            top_k=effective_top_k,
            alpha=rerank_alpha,
            scorer=active_scorer,
            tiebreak_order=policy.tiebreak_order,
        )
        scored_candidates = [
            _ScoredCandidate(
                prepared=item,
                final_score=rerank_outputs[item.match.application_id].final_score,
                rerank_score=rerank_outputs[item.match.application_id].rerank_score,
            )
            for item in prepared_list
        ]
    else:
        reranker_version = "disabled"
        reranker_applied = False
        scored_candidates = [
            _ScoredCandidate(
                prepared=item,
                final_score=item.working_score,
                rerank_score=None,
            )
            for item in prepared_list
        ]

    # 5. Final deterministic tie-break sort.
    def _metrics_for(entry: _ScoredCandidate) -> TiebreakMetrics:
        return TiebreakMetrics(
            application_id=entry.prepared.match.application_id,
            composite_compatibility_score=entry.final_score,
            mandatory_met_count=entry.prepared.match.mandatory_met_count,
            readiness_index_score=entry.prepared.readiness_index_score,
            rerank_score=entry.rerank_score,
        )

    ordered_candidates = sort_by_tiebreak(
        scored_candidates, _metrics_for, policy.tiebreak_order
    )

    # 6. Cohort summary stats for DEV-19 comparative delta attributes.
    all_final_scores = [entry.final_score for entry in ordered_candidates]
    top_score = all_final_scores[0]
    median_score = compute_median_decimal(all_final_scores)
    total_count = len(ordered_candidates)

    ranked_models: list[RankedCandidate] = []
    for idx, entry in enumerate(ordered_candidates, start=1):
        prep = entry.prepared
        match_tier = classify_match_tier(entry.final_score, tiers_cfg)
        conf_band = classify_confidence_band(prep.match.confidence_score, conf_cfg)
        low_conf_flag = (
            prep.match.confidence_score < tenant_policy.confidence_alert_threshold
        )

        tiebreak_keys = build_tiebreak_keys(_metrics_for(entry), policy.tiebreak_order)

        rank_components = RankComponents(
            semantic_composite_score=prep.base_score,
            mandatory_coverage_ratio=prep.mandatory_coverage_ratio,
            readiness_index_score=prep.readiness_index_score,
            proficiency_depth_score=prep.proficiency_depth_score,
            rerank_score=entry.rerank_score,
            rerank_alpha=rerank_alpha if reranker_applied else _ZERO_2DP,
            penalty_cap_applied=prep.penalty_cap_applied,
            penalty_cap_value=prep.penalty_cap_value,
            tiebreak_version=policy.tiebreak_version,
            tiebreak_keys=tiebreak_keys,
        )

        if total_count == 1:
            rank_percentile = _HUNDRED_2DP
        else:
            rank_percentile = quantize_2dp(
                (Decimal(total_count - idx) / Decimal(total_count - 1)) * _HUNDRED_2DP
            )

        score_vs_median = clamp_decimal(
            quantize_2dp(entry.final_score - median_score),
            _NEG_HUNDRED_2DP,
            _HUNDRED_2DP,
        )
        score_vs_top = clamp_decimal(
            quantize_2dp(entry.final_score - top_score),
            _NEG_HUNDRED_2DP,
            _ZERO_2DP,
        )

        differentiators, tradeoffs = _build_differentiators_and_tradeoffs(
            prep, entry.final_score, median_score, low_conf_flag
        )

        comparative_deltas = ComparativeDeltaAttributes(
            rank_percentile=rank_percentile,
            score_vs_job_median=score_vs_median,
            score_vs_top_candidate=score_vs_top,
            mandatory_coverage_pct=prep.mandatory_coverage_pct,
            critical_gap_count=prep.critical_cnt,
            moderate_gap_count=prep.moderate_cnt,
            minor_gap_count=prep.minor_cnt,
            top_differentiators=differentiators,
            key_tradeoffs=tradeoffs,
        )

        ranked_models.append(
            RankedCandidate(
                rank_position=idx,
                evaluation_id=prep.evaluation_id,
                application_id=prep.match.application_id,
                candidate_label=prep.candidate_label,
                composite_compatibility_score=entry.final_score,
                match_tier=match_tier,
                readiness_index_score=prep.readiness_index_score,
                readiness_tier=prep.readiness_tier,
                mandatory_met_count=prep.match.mandatory_met_count,
                mandatory_total_count=prep.match.mandatory_total_count,
                critical_cnt=prep.critical_cnt,
                moderate_cnt=prep.moderate_cnt,
                minor_cnt=prep.minor_cnt,
                evaluation_confidence=prep.match.confidence_score,
                confidence_band=conf_band,
                low_confidence_alert_flag=low_conf_flag,
                status=prep.status,
                human_override_flag=False,
                blind_mode_applied=tenant_policy.blind_mode_enabled,
                rank_components_json=rank_components,
                comparative_delta_attributes=comparative_deltas,
            )
        )

    leaderboard = RankedLeaderboard(
        tenant_id=tenant_id,
        job_id=job_id,
        requirement_version=requirement_version,
        scoring_policy_version=policy.scoring_policy_version,
        reranker_version=reranker_version,
        tiebreak_version=policy.tiebreak_version,
        blind_mode_applied=tenant_policy.blind_mode_enabled,
        total_candidates=total_count,
        ranked_candidates=ranked_models,
        computed_at=timestamp,
    )
    return leaderboard, reranker_applied
