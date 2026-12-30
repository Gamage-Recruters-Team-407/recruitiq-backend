"""DEV-16 Candidate Ranking & Evaluation — Configuration Loaders & Decimal Utilities.

Provides typed frozen dataclasses, cached YAML loaders for all five config files
under `config/`, and exact `Decimal` (`ROUND_HALF_UP`) math utilities so core
ranking calculations are 100% deterministic across Python environments without
requiring `numpy`.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import lru_cache
from pathlib import Path
from types import MappingProxyType
from typing import Any, Literal, Mapping, Optional, Union

import yaml

from .schemas import (
    ConfidenceBand,
    DimensionKey,
    MatchTier,
    ReasonCode,
    ScoreScale,
)

CONFIG_DIR = Path(__file__).resolve().parent / "config"

_QUANT_2DP = Decimal("0.01")
_QUANT_3DP = Decimal("0.001")
_QUANT_4DP = Decimal("0.0001")


def to_decimal(value: Union[Decimal, int, float, str]) -> Decimal:
    """Safely convert numeric/string input to exact `Decimal` without binary float drift."""
    if isinstance(value, bool):
        raise ValueError("Boolean value cannot be converted to Decimal.")
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"Invalid numeric value for Decimal conversion: {value!r}") from exc


def quantize_2dp(value: Union[Decimal, int, float, str]) -> Decimal:
    """Quantize to 2 decimal places using `ROUND_HALF_UP`."""
    return to_decimal(value).quantize(_QUANT_2DP, rounding=ROUND_HALF_UP)


def quantize_3dp(value: Union[Decimal, int, float, str]) -> Decimal:
    """Quantize to 3 decimal places using `ROUND_HALF_UP`."""
    return to_decimal(value).quantize(_QUANT_3DP, rounding=ROUND_HALF_UP)


def quantize_4dp(value: Union[Decimal, int, float, str]) -> Decimal:
    """Quantize to 4 decimal places using `ROUND_HALF_UP`."""
    return to_decimal(value).quantize(_QUANT_4DP, rounding=ROUND_HALF_UP)


def clamp_decimal(value: Decimal, minimum: Decimal, maximum: Decimal) -> Decimal:
    """Clamp a `Decimal` value inclusively to `[minimum, maximum]`."""
    if value < minimum:
        return minimum
    if value > maximum:
        return maximum
    return value


@dataclass(frozen=True)
class MandatoryGapPenaltyConfig:
    """Configurable penalty cap for high-priority mandatory skill gaps."""

    enabled: bool
    penalty_cap_score: Decimal
    apply_on_missing_evidence: bool


@dataclass(frozen=True)
class RerankerConfig:
    """Stage 1 Cross-Encoder top-K reranking policy parameters."""

    enabled: bool
    model_name: str
    fallback_model_name: str
    top_k: int
    alpha: Decimal


@dataclass(frozen=True)
class TiebreakRule:
    """Single ordered tie-breaking rule from `scoring_policy.yaml`."""

    field: str
    direction: Literal["asc", "desc"]


@dataclass(frozen=True)
class SafeguardsConfig:
    """HITL and resilience safeguard defaults from `scoring_policy.yaml`."""

    advisory_only: bool
    allow_terminal_disposition: bool
    llm_timeout_seconds: int
    llm_max_retries: int


@dataclass(frozen=True)
class ScoringPolicyConfig:
    """Typed immutable view of `config/scoring_policy.yaml`."""

    scoring_policy_version: str
    schema_version: str
    default_pillar_weights: Mapping[str, int]
    mandatory_gap_penalty: MandatoryGapPenaltyConfig
    reranker: RerankerConfig
    tiebreak_version: str
    tiebreak_order: tuple[TiebreakRule, ...]
    safeguards: SafeguardsConfig


@dataclass(frozen=True)
class TierThreshold:
    """Single compatibility tier band from `config/tiers.yaml`."""

    code: MatchTier
    label: str
    min_score: Decimal
    max_score: Decimal
    description: str


@dataclass(frozen=True)
class TiersConfig:
    """Typed immutable view of `config/tiers.yaml`."""

    version: str
    tiers: tuple[TierThreshold, ...]


@dataclass(frozen=True)
class ConfidenceBandThreshold:
    """Single confidence band definition from `config/confidence.yaml`."""

    code: ConfidenceBand
    label: str
    min_score: Decimal
    max_score: Decimal


@dataclass(frozen=True)
class ConfidenceThresholdsConfig:
    """Typed immutable view of `config/confidence.yaml`."""

    version: str
    weights: Mapping[str, Decimal]
    bands: tuple[ConfidenceBandThreshold, ...]
    alert_threshold: Decimal
    sparse_cv_word_threshold: int
    penalize_rank_on_low_confidence: bool


@dataclass(frozen=True)
class ReasonCodeItemConfig:
    """Single override reason code definition from `config/reason_codes.yaml`."""

    code: ReasonCode
    label: str
    description: str
    requires_commentary: bool
    active: bool


@dataclass(frozen=True)
class ReasonCodesConfig:
    """Typed immutable view of `config/reason_codes.yaml`."""

    version: str
    reason_codes: tuple[ReasonCodeItemConfig, ...]


@dataclass(frozen=True)
class RubricDimensionConfig:
    """Single evaluation rubric dimension from `config/rubric.yaml`."""

    key: DimensionKey
    display_name: str
    srs_label: str
    criteria: str
    evidence_sources: tuple[str, ...]


@dataclass(frozen=True)
class RubricConfig:
    """Typed immutable view of `config/rubric.yaml`."""

    version: str
    default_scale: ScoreScale
    supported_scales: tuple[ScoreScale, ...]
    dimensions: tuple[RubricDimensionConfig, ...]


def _read_yaml_file(path: Path) -> dict[str, Any]:
    raw = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(raw, dict):
        raise ValueError(f"YAML configuration file must contain a mapping: {path}")
    return raw


@lru_cache(maxsize=8)
def _load_scoring_policy_cached(resolved_path: Path) -> ScoringPolicyConfig:
    data = _read_yaml_file(resolved_path)

    weights_raw = data["default_pillar_weights"]
    weights = MappingProxyType({str(k): int(v) for k, v in weights_raw.items()})

    penalty_raw = data["mandatory_gap_penalty"]
    penalty = MandatoryGapPenaltyConfig(
        enabled=bool(penalty_raw["enabled"]),
        penalty_cap_score=quantize_2dp(penalty_raw["penalty_cap_score"]),
        apply_on_missing_evidence=bool(penalty_raw["apply_on_missing_evidence"]),
    )

    reranker_raw = data["reranker"]
    reranker = RerankerConfig(
        enabled=bool(reranker_raw["enabled"]),
        model_name=str(reranker_raw["model_name"]),
        fallback_model_name=str(reranker_raw["fallback_model_name"]),
        top_k=int(reranker_raw["top_k"]),
        alpha=quantize_2dp(reranker_raw["alpha"]),
    )

    tiebreak_rules: list[TiebreakRule] = []
    for item in data["tiebreak_order"]:
        direction = str(item["direction"]).lower()
        if direction not in ("asc", "desc"):
            raise ValueError(f"Invalid tiebreak direction: {direction!r}")
        tiebreak_rules.append(
            TiebreakRule(field=str(item["field"]), direction=direction)  # type: ignore[arg-type]
        )

    safeguards_raw = data["safeguards"]
    safeguards = SafeguardsConfig(
        advisory_only=bool(safeguards_raw["advisory_only"]),
        allow_terminal_disposition=bool(safeguards_raw["allow_terminal_disposition"]),
        llm_timeout_seconds=int(safeguards_raw["llm_timeout_seconds"]),
        llm_max_retries=int(safeguards_raw["llm_max_retries"]),
    )

    return ScoringPolicyConfig(
        scoring_policy_version=str(data["scoring_policy_version"]),
        schema_version=str(data["schema_version"]),
        default_pillar_weights=weights,
        mandatory_gap_penalty=penalty,
        reranker=reranker,
        tiebreak_version=str(data["tiebreak_version"]),
        tiebreak_order=tuple(tiebreak_rules),
        safeguards=safeguards,
    )


def load_scoring_policy(path: Optional[Path] = None) -> ScoringPolicyConfig:
    """Load and cache `scoring_policy.yaml` (or a custom policy YAML path)."""
    target = (path or (CONFIG_DIR / "scoring_policy.yaml")).resolve()
    return _load_scoring_policy_cached(target)


@lru_cache(maxsize=8)
def _load_tiers_config_cached(resolved_path: Path) -> TiersConfig:
    data = _read_yaml_file(resolved_path)
    tiers = tuple(
        TierThreshold(
            code=MatchTier(str(item["code"])),
            label=str(item["label"]),
            min_score=quantize_2dp(item["min_score"]),
            max_score=quantize_2dp(item["max_score"]),
            description=str(item["description"]),
        )
        for item in data["tiers"]
    )
    return TiersConfig(version=str(data["version"]), tiers=tiers)


def load_tiers_config(path: Optional[Path] = None) -> TiersConfig:
    """Load and cache `tiers.yaml` (or a custom tiers YAML path)."""
    target = (path or (CONFIG_DIR / "tiers.yaml")).resolve()
    return _load_tiers_config_cached(target)


@lru_cache(maxsize=8)
def _load_confidence_config_cached(resolved_path: Path) -> ConfidenceThresholdsConfig:
    data = _read_yaml_file(resolved_path)
    weights = MappingProxyType(
        {str(k): quantize_3dp(v) for k, v in data["weights"].items()}
    )
    bands = tuple(
        ConfidenceBandThreshold(
            code=ConfidenceBand(str(item["code"])),
            label=str(item["label"]),
            min_score=quantize_3dp(item["min_score"]),
            max_score=quantize_3dp(item["max_score"]),
        )
        for item in data["bands"]
    )
    return ConfidenceThresholdsConfig(
        version=str(data["version"]),
        weights=weights,
        bands=bands,
        alert_threshold=quantize_3dp(data["alert_threshold"]),
        sparse_cv_word_threshold=int(data["sparse_cv_word_threshold"]),
        penalize_rank_on_low_confidence=bool(data["penalize_rank_on_low_confidence"]),
    )


def load_confidence_config(path: Optional[Path] = None) -> ConfidenceThresholdsConfig:
    """Load and cache `confidence.yaml` (or a custom confidence YAML path)."""
    target = (path or (CONFIG_DIR / "confidence.yaml")).resolve()
    return _load_confidence_config_cached(target)


@lru_cache(maxsize=8)
def _load_reason_codes_config_cached(resolved_path: Path) -> ReasonCodesConfig:
    data = _read_yaml_file(resolved_path)
    codes = tuple(
        ReasonCodeItemConfig(
            code=ReasonCode(str(item["code"])),
            label=str(item["label"]),
            description=str(item["description"]),
            requires_commentary=bool(item["requires_commentary"]),
            active=bool(item["active"]),
        )
        for item in data["reason_codes"]
    )
    return ReasonCodesConfig(version=str(data["version"]), reason_codes=codes)


def load_reason_codes_config(path: Optional[Path] = None) -> ReasonCodesConfig:
    """Load and cache `reason_codes.yaml` (or a custom reason codes YAML path)."""
    target = (path or (CONFIG_DIR / "reason_codes.yaml")).resolve()
    return _load_reason_codes_config_cached(target)


@lru_cache(maxsize=8)
def _load_rubric_config_cached(resolved_path: Path) -> RubricConfig:
    data = _read_yaml_file(resolved_path)
    dimensions = tuple(
        RubricDimensionConfig(
            key=DimensionKey(str(item["key"])),
            display_name=str(item["display_name"]),
            srs_label=str(item["srs_label"]),
            criteria=str(item["criteria"]),
            evidence_sources=tuple(str(src) for src in item["evidence_sources"]),
        )
        for item in data["dimensions"]
    )
    return RubricConfig(
        version=str(data["version"]),
        default_scale=ScoreScale(str(data["default_scale"])),
        supported_scales=tuple(ScoreScale(str(s)) for s in data["supported_scales"]),
        dimensions=dimensions,
    )


def load_rubric_config(path: Optional[Path] = None) -> RubricConfig:
    """Load and cache `rubric.yaml` (or a custom rubric YAML path)."""
    target = (path or (CONFIG_DIR / "rubric.yaml")).resolve()
    return _load_rubric_config_cached(target)


def clear_config_caches() -> None:
    """Clear all cached YAML configuration loaders (useful for test isolation)."""
    _load_scoring_policy_cached.cache_clear()
    _load_tiers_config_cached.cache_clear()
    _load_confidence_config_cached.cache_clear()
    _load_reason_codes_config_cached.cache_clear()
    _load_rubric_config_cached.cache_clear()
