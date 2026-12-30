"""Phase 4 AI Evaluation Confidence Scoring & Low-Confidence Escalation (SRS FR-EVL-005).

Pure, deterministic, blind-safe exact `Decimal` (`ROUND_HALF_UP`) confidence
scoring driven by `config/confidence.yaml`.

Invariants enforced:
- Uses ZERO PII or name/gender inputs (counterfactual twin delta = `0.000`).
- Confidence NEVER alters rank position or compatibility score
  (`penalize_rank_on_low_confidence: false`, AI-SPEC-05).
- Every `confidence_reasons` entry is bounded `<= 280` chars for Zod v4 parity.
- Low-confidence escalation event (`EvaluationLowConfidenceEvent`) carries IDs,
  versions, and numeric telemetry ONLY — zero PII.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional
from uuid import uuid4

from ..schemas import (
    CandidateEvaluation,
    ConfidenceBand,
    EvaluationLowConfidenceEvent,
    MatchStatus,
    ParsedCVSummary,
    SemanticMatchResult,
    TenantPolicyConfig,
)
from ..utils import (
    ConfidenceThresholdsConfig,
    clamp_decimal,
    load_confidence_config,
    quantize_3dp,
)
from .tiers import classify_confidence_band

_ZERO_3DP = Decimal("0.000")
_ONE_3DP = Decimal("1.000")
_HALF = Decimal("0.500")
_SPARSE_TOP_RICHNESS = Decimal("0.650")
_RICH_WORD_TARGET = 200
_KEYWORD_ONLY_DAMPENER = Decimal("0.150")
_FALLBACK_CERTAINTY_MULTIPLIER = Decimal("0.850")
_UNGROUNDED_PENALTY_PER_CLAIM = Decimal("0.050")
_UNGROUNDED_PENALTY_MAX = Decimal("0.200")
_MAX_REASON_LENGTH = 280

_REQUIRED_WEIGHT_KEYS: tuple[str, ...] = (
    "parse_completeness",
    "text_richness",
    "taxonomy_coverage",
    "model_certainty",
)


@dataclass(frozen=True)
class ConfidenceBreakdown:
    """Transparent decomposition of weighted AI evaluation confidence."""

    parse_completeness_component: Decimal
    text_richness_component: Decimal
    taxonomy_coverage_component: Decimal
    model_certainty_component: Decimal
    evaluation_confidence: Decimal
    confidence_band: ConfidenceBand
    alert_threshold: Decimal
    low_confidence_alert_flag: bool
    confidence_reasons: list[str] = field(default_factory=list)


def _bound_reason(text: str) -> str:
    cleaned = " ".join(text.split()).strip()
    if len(cleaned) <= _MAX_REASON_LENGTH:
        return cleaned
    return cleaned[: _MAX_REASON_LENGTH - 3].rstrip() + "..."


def _validate_confidence_weights(conf_cfg: ConfidenceThresholdsConfig) -> tuple[Decimal, Decimal, Decimal, Decimal]:
    missing = [k for k in _REQUIRED_WEIGHT_KEYS if k not in conf_cfg.weights]
    if missing:
        raise ValueError(
            f"ConfidenceThresholdsConfig is missing required weight keys: {missing}."
        )
    w_parse = quantize_3dp(conf_cfg.weights["parse_completeness"])
    w_rich = quantize_3dp(conf_cfg.weights["text_richness"])
    w_tax = quantize_3dp(conf_cfg.weights["taxonomy_coverage"])
    w_model = quantize_3dp(conf_cfg.weights["model_certainty"])
    for key, val in zip(_REQUIRED_WEIGHT_KEYS, (w_parse, w_rich, w_tax, w_model)):
        if val < _ZERO_3DP or val > _ONE_3DP:
            raise ValueError(f"Confidence weight '{key}' must be within [0, 1] (got {val}).")
    total = w_parse + w_rich + w_tax + w_model
    if total != _ONE_3DP:
        raise ValueError(
            f"Confidence weights in confidence.yaml must sum to 1.000 (got {total})."
        )
    return w_parse, w_rich, w_tax, w_model


def compute_evaluation_confidence(
    parsed_cv: ParsedCVSummary,
    match_result: SemanticMatchResult,
    tenant_policy: TenantPolicyConfig,
    *,
    confidence_config: Optional[ConfidenceThresholdsConfig] = None,
    fallback_used: bool = False,
    ungrounded_claim_count: int = 0,
) -> ConfidenceBreakdown:
    """Compute weighted `[0.000, 1.000]` evaluation confidence & escalation flag.

    Pure function using exact `Decimal` math and config weights. Never reads
    candidate name, pronouns, or demographic attributes.
    """
    if ungrounded_claim_count < 0:
        raise ValueError(
            f"ungrounded_claim_count must be non-negative (got {ungrounded_claim_count})."
        )

    conf_cfg = (
        confidence_config
        if confidence_config is not None
        else load_confidence_config()
    )
    w_parse, w_rich, w_tax, w_model = _validate_confidence_weights(conf_cfg)

    # 1. Parse completeness component: parse_completeness * (1 - 0.5 * ocr_noise_ratio)
    parse_raw = parsed_cv.parse_completeness * (
        _ONE_3DP - (_HALF * parsed_cv.ocr_noise_ratio)
    )
    parse_component = clamp_decimal(quantize_3dp(parse_raw), _ZERO_3DP, _ONE_3DP)

    # 2. Text richness component: smooth scaling across sparse threshold (80) -> rich (200)
    #    with modest keyword-only dampener when keyword-only skills dominate.
    sparse_threshold = max(1, int(conf_cfg.sparse_cv_word_threshold))
    rich_target = max(sparse_threshold + 1, _RICH_WORD_TARGET)
    word_count = max(0, int(parsed_cv.word_count))

    if word_count < sparse_threshold:
        richness_raw = (
            Decimal(word_count) / Decimal(sparse_threshold)
        ) * _SPARSE_TOP_RICHNESS
    elif word_count < rich_target:
        progress = Decimal(word_count - sparse_threshold) / Decimal(
            rich_target - sparse_threshold
        )
        richness_raw = _SPARSE_TOP_RICHNESS + progress * (
            _ONE_3DP - _SPARSE_TOP_RICHNESS
        )
    else:
        richness_raw = _ONE_3DP

    keyword_only_count = len(parsed_cv.keyword_only_skills)
    if keyword_only_count > 0:
        denom = max(len(parsed_cv.canonical_skills), keyword_only_count, 1)
        keyword_only_ratio = min(
            _ONE_3DP,
            Decimal(keyword_only_count) / Decimal(denom),
        )
        richness_raw -= _KEYWORD_ONLY_DAMPENER * keyword_only_ratio

    richness_component = clamp_decimal(quantize_3dp(richness_raw), _ZERO_3DP, _ONE_3DP)

    # 3. Taxonomy coverage component: clamp(taxonomy_match_coverage, 0, 1)
    taxonomy_component = clamp_decimal(
        quantize_3dp(parsed_cv.taxonomy_match_coverage), _ZERO_3DP, _ONE_3DP
    )

    # 4. Model certainty component: upstream confidence with fallback & grounding adjustments
    is_fallback = bool(
        fallback_used or match_result.match_status == MatchStatus.FALLBACK_COMPLETED
    )
    certainty_raw = match_result.confidence_score
    if is_fallback:
        certainty_raw = certainty_raw * _FALLBACK_CERTAINTY_MULTIPLIER
    if ungrounded_claim_count > 0:
        grounding_penalty = min(
            _UNGROUNDED_PENALTY_MAX,
            _UNGROUNDED_PENALTY_PER_CLAIM * Decimal(ungrounded_claim_count),
        )
        certainty_raw = certainty_raw - grounding_penalty

    certainty_component = clamp_decimal(
        quantize_3dp(certainty_raw), _ZERO_3DP, _ONE_3DP
    )

    # 5. Weighted aggregate confidence & band classification
    weighted_score = (
        w_parse * parse_component
        + w_rich * richness_component
        + w_tax * taxonomy_component
        + w_model * certainty_component
    )
    evaluation_confidence = clamp_decimal(
        quantize_3dp(weighted_score), _ZERO_3DP, _ONE_3DP
    )
    confidence_band = classify_confidence_band(evaluation_confidence, conf_cfg)
    alert_threshold = clamp_decimal(
        quantize_3dp(tenant_policy.confidence_alert_threshold), _ZERO_3DP, _ONE_3DP
    )
    low_confidence_alert_flag = evaluation_confidence < alert_threshold

    # 6. Objective, bounded confidence reasons (never PII, <= 280 chars each)
    reasons: list[str] = []
    if word_count < sparse_threshold:
        reasons.append(
            _bound_reason(
                f"Sparse CV content ({word_count} words < {sparse_threshold}-word threshold); "
                "human review recommended without penalizing rank score."
            )
        )
    if parsed_cv.ocr_noise_ratio >= Decimal("0.200"):
        reasons.append(
            _bound_reason(
                f"Elevated OCR noise ratio ({parsed_cv.ocr_noise_ratio}) reduced parse reliability."
            )
        )
    if parsed_cv.parse_completeness < Decimal("0.800"):
        reasons.append(
            _bound_reason(
                f"Incomplete CV parsing ({parsed_cv.parse_completeness}); verify original CV layout."
            )
        )
    if taxonomy_component < Decimal("0.750"):
        reasons.append(
            _bound_reason(
                f"Reduced skill taxonomy match coverage ({taxonomy_component}); "
                "niche or non-standard terminology may require manual review."
            )
        )
    if keyword_only_count > 0:
        reasons.append(
            _bound_reason(
                f"{keyword_only_count} skill(s) listed only as keywords without contextual narrative."
            )
        )
    if is_fallback:
        reasons.append(
            _bound_reason(
                "Deterministic fallback mode applied; narrative AI synthesis degraded for manual review."
            )
        )
    if ungrounded_claim_count > 0:
        reasons.append(
            _bound_reason(
                f"{ungrounded_claim_count} ungrounded AI citation(s) removed during BR-011 verification."
            )
        )
    if match_result.confidence_score < alert_threshold:
        reasons.append(
            _bound_reason(
                f"Upstream semantic match confidence ({match_result.confidence_score}) "
                f"is below tenant alert threshold ({alert_threshold})."
            )
        )

    if low_confidence_alert_flag and not reasons:
        reasons.append(
            _bound_reason(
                f"Aggregate evaluation confidence ({evaluation_confidence}) is below "
                f"tenant alert threshold ({alert_threshold}); human deep-review recommended."
            )
        )
    elif not reasons:
        reasons.append(
            _bound_reason(
                "All confidence signals healthy (parse completeness, text richness, "
                "taxonomy coverage, and model certainty meet policy thresholds)."
            )
        )

    return ConfidenceBreakdown(
        parse_completeness_component=parse_component,
        text_richness_component=richness_component,
        taxonomy_coverage_component=taxonomy_component,
        model_certainty_component=certainty_component,
        evaluation_confidence=evaluation_confidence,
        confidence_band=confidence_band,
        alert_threshold=alert_threshold,
        low_confidence_alert_flag=low_confidence_alert_flag,
        confidence_reasons=reasons,
    )


def build_low_confidence_event(
    evaluation: CandidateEvaluation,
    *,
    job_id: str,
    alert_threshold: Decimal,
    correlation_id: Optional[str] = None,
    occurred_at: Optional[datetime] = None,
) -> Optional[EvaluationLowConfidenceEvent]:
    """Build a zero-PII `EvaluationLowConfidenceEvent` when alert flag is active.

    Returns `None` if `evaluation.low_confidence_alert_flag` is `False`.
    """
    if not evaluation.low_confidence_alert_flag:
        return None

    timestamp = occurred_at if occurred_at is not None else datetime.now(timezone.utc)
    return EvaluationLowConfidenceEvent(
        event_id=f"evt-lowconf-{uuid4().hex[:12]}",
        tenant_id=evaluation.tenant_id,
        evaluation_id=evaluation.evaluation_id,
        application_id=evaluation.application_id,
        job_id=job_id,
        cv_snapshot_id=evaluation.cv_snapshot_id,
        requirement_version=evaluation.requirement_version,
        evaluation_version=evaluation.evaluation_version,
        evaluation_confidence=evaluation.evaluation_confidence,
        confidence_band=evaluation.confidence_band,
        alert_threshold=clamp_decimal(quantize_3dp(alert_threshold), _ZERO_3DP, _ONE_3DP),
        prompt_model_version=evaluation.prompt_model_version,
        correlation_id=correlation_id,
        occurred_at=timestamp,
    )
