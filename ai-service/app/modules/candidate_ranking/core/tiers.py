"""Config-driven match tier and confidence band classifiers (pure functions).

Thresholds are loaded from `config/tiers.yaml` and `config/confidence.yaml` (or
injected via custom config objects) — never hardcoded in logic.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Optional, Union

from ..schemas import ConfidenceBand, MatchTier
from ..utils import (
    ConfidenceThresholdsConfig,
    TiersConfig,
    load_confidence_config,
    load_tiers_config,
    to_decimal,
)

_SCORE_MIN = Decimal("0.00")
_SCORE_MAX = Decimal("100.00")
_CONF_MIN = Decimal("0.000")
_CONF_MAX = Decimal("1.000")


def classify_match_tier(
    score: Union[Decimal, int, float, str],
    tiers_config: Optional[TiersConfig] = None,
) -> MatchTier:
    """Classify a `[0.00, 100.00]` compatibility score into a `MatchTier`.

    Evaluates configured thresholds from highest `min_score` downward so boundary
    values (`80.00`, `65.00`, `45.00`, `0.00`) and intermediate fractions map
    deterministically without gaps.
    """
    numeric_score = to_decimal(score)
    if numeric_score < _SCORE_MIN or numeric_score > _SCORE_MAX:
        raise ValueError(
            f"Compatibility score must be within [0.00, 100.00] (got {numeric_score})."
        )

    config = tiers_config if tiers_config is not None else load_tiers_config()
    if not config.tiers:
        raise ValueError("TiersConfig must define at least one tier threshold.")

    ordered_tiers = sorted(config.tiers, key=lambda tier: tier.min_score, reverse=True)
    for tier in ordered_tiers:
        if numeric_score >= tier.min_score:
            return tier.code

    return ordered_tiers[-1].code


def classify_confidence_band(
    confidence: Union[Decimal, int, float, str],
    confidence_config: Optional[ConfidenceThresholdsConfig] = None,
) -> ConfidenceBand:
    """Classify a `[0.000, 1.000]` confidence score into a `ConfidenceBand`."""
    numeric_conf = to_decimal(confidence)
    if numeric_conf < _CONF_MIN or numeric_conf > _CONF_MAX:
        raise ValueError(
            f"Confidence score must be within [0.000, 1.000] (got {numeric_conf})."
        )

    config = (
        confidence_config
        if confidence_config is not None
        else load_confidence_config()
    )
    if not config.bands:
        raise ValueError("ConfidenceThresholdsConfig must define at least one band.")

    ordered_bands = sorted(config.bands, key=lambda band: band.min_score, reverse=True)
    for band in ordered_bands:
        if numeric_conf >= band.min_score:
            return band.code

    return ordered_bands[-1].code
