"""Versioned, config-driven deterministic tie-breaking (Build Plan Phase 2).

Guarantees a strict total order independent of input list order using the
configured `tiebreak_order` from `config/scoring_policy.yaml`.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Callable, Optional, Sequence, TypeVar, Union

from ..utils import TiebreakRule, load_scoring_policy, quantize_2dp, quantize_4dp

T = TypeVar("T")

SUPPORTED_TIEBREAK_FIELDS: frozenset[str] = frozenset(
    {
        "composite_compatibility_score",
        "mandatory_met_count",
        "readiness_index_score",
        "rerank_score",
        "application_id",
    }
)

_MISSING_RERANK_SENTINEL = Decimal("-1.0000")


@dataclass(frozen=True)
class TiebreakMetrics:
    """Normalized candidate metrics used to build versioned tie-break keys."""

    application_id: str
    composite_compatibility_score: Decimal
    mandatory_met_count: int
    readiness_index_score: Decimal
    rerank_score: Optional[Decimal] = None


class _DescendingStr:
    """Wrapper providing reverse lexicographic comparison for `direction='desc'` strings."""

    __slots__ = ("value",)

    def __init__(self, value: str) -> None:
        self.value = value

    def __lt__(self, other: object) -> bool:
        if not isinstance(other, _DescendingStr):
            return NotImplemented
        return self.value > other.value

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, _DescendingStr):
            return NotImplemented
        return self.value == other.value


def _resolve_tiebreak_order(
    tiebreak_order: Optional[Sequence[TiebreakRule]],
) -> tuple[TiebreakRule, ...]:
    rules = (
        tuple(tiebreak_order)
        if tiebreak_order is not None
        else load_scoring_policy().tiebreak_order
    )
    if not rules:
        raise ValueError("tiebreak_order must contain at least one rule.")
    for rule in rules:
        if rule.field not in SUPPORTED_TIEBREAK_FIELDS:
            raise ValueError(
                f"Unsupported tiebreak field {rule.field!r}; "
                f"supported fields: {sorted(SUPPORTED_TIEBREAK_FIELDS)}."
            )
        if rule.direction not in ("asc", "desc"):
            raise ValueError(f"Invalid tiebreak direction: {rule.direction!r}")
    return rules


def _extract_field_value(
    metrics: TiebreakMetrics,
    field: str,
    *,
    for_sort: bool,
) -> Union[str, int, Decimal]:
    if field == "composite_compatibility_score":
        return quantize_2dp(metrics.composite_compatibility_score)
    if field == "mandatory_met_count":
        return int(metrics.mandatory_met_count)
    if field == "readiness_index_score":
        return quantize_2dp(metrics.readiness_index_score)
    if field == "rerank_score":
        if metrics.rerank_score is None:
            return _MISSING_RERANK_SENTINEL if for_sort else Decimal("0.0000")
        return quantize_4dp(metrics.rerank_score)
    if field == "application_id":
        return metrics.application_id
    raise ValueError(f"Unsupported tiebreak field: {field!r}")


def build_tiebreak_keys(
    metrics: TiebreakMetrics,
    tiebreak_order: Optional[Sequence[TiebreakRule]] = None,
) -> list[Union[str, int, Decimal]]:
    """Build ordered tie-break key values recorded on `RankComponents.tiebreak_keys`."""
    rules = _resolve_tiebreak_order(tiebreak_order)
    return [_extract_field_value(metrics, rule.field, for_sort=False) for rule in rules]


def make_sort_key(
    metrics: TiebreakMetrics,
    tiebreak_order: Optional[Sequence[TiebreakRule]] = None,
) -> tuple[Any, ...]:
    """Build a total-order Python sort key tuple for `metrics` under `tiebreak_order`."""
    rules = _resolve_tiebreak_order(tiebreak_order)
    key_parts: list[Any] = []
    has_application_id = False

    for rule in rules:
        value = _extract_field_value(metrics, rule.field, for_sort=True)
        if rule.field == "application_id":
            has_application_id = True
        if isinstance(value, str):
            key_parts.append(_DescendingStr(value) if rule.direction == "desc" else value)
        else:
            key_parts.append(-value if rule.direction == "desc" else value)

    # Always append application_id ascending as final deterministic tie-breaker.
    if not has_application_id:
        key_parts.append(metrics.application_id)

    return tuple(key_parts)


def sort_by_tiebreak(
    items: Sequence[T],
    metrics_fn: Callable[[T], TiebreakMetrics],
    tiebreak_order: Optional[Sequence[TiebreakRule]] = None,
) -> list[T]:
    """Return a newly sorted list ordered strictly by `tiebreak_order` (pure function)."""
    rules = _resolve_tiebreak_order(tiebreak_order)
    return sorted(items, key=lambda item: make_sort_key(metrics_fn(item), rules))
