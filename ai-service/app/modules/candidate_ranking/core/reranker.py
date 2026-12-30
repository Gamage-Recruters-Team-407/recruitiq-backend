"""Stage 1 Top-K Cross-Encoder Re-Ranking (AI-SPEC-05, Build Plan Phase 2).

Provides:
- `CrossEncoderScorer`: runtime-checkable scoring protocol.
- `DeterministicCrossEncoderScorer`: pure blind-safe `Decimal` scorer with exact
  `0.0000` counterfactual name/gender twin delta and zero external dependencies.
- `LazyCrossEncoderScorer`: wraps `sentence_transformers.CrossEncoder` with strict
  lazy import/load and automatic graceful fallback to `DeterministicCrossEncoderScorer`.
- `apply_topk_rerank`: blends only the top-K candidates with configured `alpha`,
  enforcing both the mandatory penalty-cap ceiling and missing-evidence safeguard.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
import math
import os
from typing import Any, Optional, Protocol, Sequence, Union, runtime_checkable

from ..schemas import EvidenceItem, EvidenceMatchType
from ..utils import (
    TiebreakRule,
    clamp_decimal,
    quantize_2dp,
    quantize_4dp,
    to_decimal,
)
from .tiebreak import TiebreakMetrics, sort_by_tiebreak

_ZERO_4DP = Decimal("0.0000")
_ONE_4DP = Decimal("1.0000")
_ZERO_2DP = Decimal("0.00")
_HUNDRED_2DP = Decimal("100.00")

_W_COSINE = Decimal("0.40")
_W_MANDATORY = Decimal("0.25")
_W_READINESS = Decimal("0.20")
_W_EVIDENCE = Decimal("0.15")
_EVIDENCE_SATURATION_TARGET = Decimal("6.0000")

_MATCH_TYPE_WEIGHTS: dict[EvidenceMatchType, Decimal] = {
    EvidenceMatchType.EXACT: Decimal("1.0000"),
    EvidenceMatchType.SEMANTIC: Decimal("0.8500"),
    EvidenceMatchType.PARTIAL: Decimal("0.6000"),
}


@dataclass(frozen=True)
class RerankCandidateInput:
    """Blind-safe input record for Stage 1 top-K reranking (ZERO PII fields)."""

    application_id: str
    base_score: Decimal
    semantic_cosine_score: Decimal
    mandatory_coverage_ratio: Decimal
    mandatory_met_count: int
    readiness_index_score: Decimal
    evidence_items: tuple[EvidenceItem, ...] = ()
    penalty_cap_applied: bool = False
    penalty_cap_value: Optional[Decimal] = None
    protect_missing_evidence: bool = False
    query_text: Optional[str] = None
    document_text: Optional[str] = None


@dataclass(frozen=True)
class RerankCandidateOutput:
    """Output record for a candidate after top-K rerank evaluation."""

    application_id: str
    rerank_score: Optional[Decimal]
    final_score: Decimal
    was_reranked: bool


@runtime_checkable
class CrossEncoderScorer(Protocol):
    """Protocol for pluggable Stage 1 cross-encoder rerankers."""

    @property
    def model_version(self) -> str:
        """Exact version identifier of the active reranker model."""
        ...

    def score_candidates(
        self,
        candidates: Sequence[RerankCandidateInput],
    ) -> dict[str, Decimal]:
        """Return `{application_id: Decimal('[0.0000..1.0000]')}` quantized to 4dp."""
        ...


class DeterministicCrossEncoderScorer:
    """Pure, blind-safe deterministic reranker using exact `Decimal` math.

    Combines only quantitative, non-PII signals:
    - 40% semantic cosine similarity (`[0, 1]`)
    - 25% mandatory skill coverage ratio (`[0, 1]`)
    - 20% normalized skill-gap readiness index (`readiness / 100`)
    - 15% normalized verified evidence density (match type + similarity, capped at 6 items)

    Guarantees exact `0.0000` delta for counterfactual name/gender twins.
    """

    MODEL_VERSION = "deterministic-cross-encoder-v1.0.0"

    @property
    def model_version(self) -> str:
        return self.MODEL_VERSION

    @staticmethod
    def _evidence_density(evidence_items: Sequence[EvidenceItem]) -> Decimal:
        if not evidence_items:
            return _ZERO_4DP
        weighted_sum = _ZERO_4DP
        for item in evidence_items:
            type_weight = _MATCH_TYPE_WEIGHTS.get(item.match_type, Decimal("0.6000"))
            sim = (
                clamp_decimal(quantize_4dp(item.similarity_score), _ZERO_4DP, _ONE_4DP)
                if item.similarity_score is not None
                else _ONE_4DP
            )
            weighted_sum += type_weight * sim
        return clamp_decimal(
            quantize_4dp(weighted_sum / _EVIDENCE_SATURATION_TARGET),
            _ZERO_4DP,
            _ONE_4DP,
        )

    def score_candidates(
        self,
        candidates: Sequence[RerankCandidateInput],
    ) -> dict[str, Decimal]:
        scores: dict[str, Decimal] = {}
        for candidate in candidates:
            cosine = clamp_decimal(
                quantize_4dp(candidate.semantic_cosine_score), _ZERO_4DP, _ONE_4DP
            )
            mandatory = clamp_decimal(
                quantize_4dp(candidate.mandatory_coverage_ratio), _ZERO_4DP, _ONE_4DP
            )
            readiness = clamp_decimal(
                quantize_4dp(candidate.readiness_index_score / _HUNDRED_2DP),
                _ZERO_4DP,
                _ONE_4DP,
            )
            evidence_density = self._evidence_density(candidate.evidence_items)

            combined = (
                _W_COSINE * cosine
                + _W_MANDATORY * mandatory
                + _W_READINESS * readiness
                + _W_EVIDENCE * evidence_density
            )
            scores[candidate.application_id] = clamp_decimal(
                quantize_4dp(combined), _ZERO_4DP, _ONE_4DP
            )
        return scores


def _sigmoid_decimal(raw_logit: float) -> Decimal:
    """Numerically stable sigmoid mapping any real logit into `[0.0000, 1.0000]`."""
    if raw_logit >= 0:
        z = math.exp(-raw_logit)
        prob = 1.0 / (1.0 + z)
    else:
        z = math.exp(raw_logit)
        prob = z / (1.0 + z)
    return clamp_decimal(quantize_4dp(to_decimal(prob)), _ZERO_4DP, _ONE_4DP)


class LazyCrossEncoderScorer:
    """Lazy-loading `sentence_transformers.CrossEncoder` wrapper with deterministic fallback.

    - NEVER imports `sentence_transformers` at module import time.
    - Defaults to deterministic mode unless `RERANKER_MODE=cross_encoder` (or `mode="cross_encoder"`).
    - Automatically falls back to `DeterministicCrossEncoderScorer` if `sentence_transformers`
      is unavailable or model initialization fails, recording the exact active `model_version`.
    """

    def __init__(
        self,
        model_name: str = "cross-encoder/ms-marco-MiniLM-L-6-v2",
        fallback_model_name: str = "BAAI/bge-reranker-v2-m3",
        *,
        mode: Optional[str] = None,
        fallback_scorer: Optional[CrossEncoderScorer] = None,
    ) -> None:
        self._model_name = model_name
        self._fallback_model_name = fallback_model_name
        self._mode = (
            mode.strip().lower()
            if mode is not None
            else os.getenv("RERANKER_MODE", "deterministic").strip().lower()
        )
        self._fallback_scorer: CrossEncoderScorer = (
            fallback_scorer or DeterministicCrossEncoderScorer()
        )
        self._cross_encoder: Any = None
        self._load_attempted: bool = False
        self._active_model_version: str = self._fallback_scorer.model_version

    @property
    def is_loaded(self) -> bool:
        """Return True if a live `sentence_transformers.CrossEncoder` has been loaded."""
        return self._cross_encoder is not None

    @property
    def model_version(self) -> str:
        """Exact version string of the active model (loaded cross-encoder or fallback)."""
        return self._active_model_version

    def _ensure_loaded(self) -> None:
        if self._load_attempted:
            return
        self._load_attempted = True

        if self._mode != "cross_encoder":
            self._active_model_version = self._fallback_scorer.model_version
            return

        try:
            from sentence_transformers import CrossEncoder  # type: ignore[import-not-found]
        except Exception:
            self._cross_encoder = None
            self._active_model_version = self._fallback_scorer.model_version
            return

        for candidate_model in (self._model_name, self._fallback_model_name):
            try:
                self._cross_encoder = CrossEncoder(candidate_model)
                self._active_model_version = candidate_model
                return
            except Exception:
                continue

        self._cross_encoder = None
        self._active_model_version = self._fallback_scorer.model_version

    @staticmethod
    def _build_blind_pair(candidate: RerankCandidateInput) -> tuple[str, str]:
        query = candidate.query_text or " ".join(
            sorted({item.job_skill for item in candidate.evidence_items})
        )
        doc = candidate.document_text or " | ".join(
            f"{item.job_skill}: {item.verbatim_snippet}"
            for item in candidate.evidence_items
        )
        return (query or "role requirements", doc or "no evidence snippets")

    def score_candidates(
        self,
        candidates: Sequence[RerankCandidateInput],
    ) -> dict[str, Decimal]:
        if not candidates:
            return {}

        self._ensure_loaded()
        if self._cross_encoder is None:
            self._active_model_version = self._fallback_scorer.model_version
            return self._fallback_scorer.score_candidates(candidates)

        try:
            pairs = [self._build_blind_pair(candidate) for candidate in candidates]
            raw_predictions = self._cross_encoder.predict(pairs)
            scores: dict[str, Decimal] = {}
            for candidate, raw_logit in zip(candidates, raw_predictions):
                scores[candidate.application_id] = _sigmoid_decimal(float(raw_logit))
            return scores
        except Exception:
            self._cross_encoder = None
            self._active_model_version = self._fallback_scorer.model_version
            return self._fallback_scorer.score_candidates(candidates)


def apply_topk_rerank(
    candidates: Sequence[RerankCandidateInput],
    *,
    top_k: int,
    alpha: Union[Decimal, int, float, str],
    scorer: Optional[CrossEncoderScorer] = None,
    tiebreak_order: Optional[Sequence[TiebreakRule]] = None,
) -> tuple[dict[str, RerankCandidateOutput], str, bool]:
    """Apply cross-encoder reranking strictly to the top-K candidates.

    Invariants enforced:
    1. Only the top `top_k` candidates (by pre-rerank base score + tie-break) receive
       a `rerank_score` and blended score; candidates beyond `top_k` keep
       `rerank_score=None` and `final_score=base_score`.
    2. Blend formula: `blended = (1 - alpha) * base_score + alpha * (rerank_score * 100)`,
       quantized to 2dp `ROUND_HALF_UP`, clamped to `[0.00, 100.00]`.
    3. Missing-evidence safeguard: when `protect_missing_evidence=True`, `blended` is
       never lowered below `base_score` (`max(base_score, blended)`).
    4. Mandatory penalty-cap ceiling: when `penalty_cap_applied=True`, `blended` is
       clamped to `<= penalty_cap_value` (reranking can never bypass the penalty cap).
    """
    if top_k < 0:
        raise ValueError(f"top_k must be non-negative (got {top_k}).")

    alpha_dec = to_decimal(alpha)
    if alpha_dec < _ZERO_2DP or alpha_dec > Decimal("1.00"):
        raise ValueError(f"alpha must be within [0.00, 1.00] (got {alpha_dec}).")

    active_scorer: CrossEncoderScorer = (
        scorer if scorer is not None else LazyCrossEncoderScorer()
    )

    if not candidates or top_k == 0:
        unchanged = {
            c.application_id: RerankCandidateOutput(
                application_id=c.application_id,
                rerank_score=None,
                final_score=quantize_2dp(c.base_score),
                was_reranked=False,
            )
            for c in candidates
        }
        return unchanged, active_scorer.model_version, False

    pre_sorted = sort_by_tiebreak(
        candidates,
        lambda c: TiebreakMetrics(
            application_id=c.application_id,
            composite_compatibility_score=c.base_score,
            mandatory_met_count=c.mandatory_met_count,
            readiness_index_score=c.readiness_index_score,
            rerank_score=None,
        ),
        tiebreak_order,
    )

    top_slice = pre_sorted[:top_k]
    tail_slice = pre_sorted[top_k:]

    raw_rerank_scores = active_scorer.score_candidates(top_slice)
    one_minus_alpha = Decimal("1") - alpha_dec

    outputs: dict[str, RerankCandidateOutput] = {}
    for candidate in top_slice:
        raw_score = raw_rerank_scores.get(candidate.application_id)
        if raw_score is None:
            raise ValueError(
                f"CrossEncoderScorer did not return a score for application_id={candidate.application_id!r}."
            )
        rerank_score = clamp_decimal(quantize_4dp(raw_score), _ZERO_4DP, _ONE_4DP)
        base = quantize_2dp(candidate.base_score)

        blended = quantize_2dp(
            one_minus_alpha * base + alpha_dec * (rerank_score * _HUNDRED_2DP)
        )
        blended = clamp_decimal(blended, _ZERO_2DP, _HUNDRED_2DP)

        # Missing-evidence safeguard (AI-SPEC-05): sparse/low-confidence CVs never lose score.
        if candidate.protect_missing_evidence and blended < base:
            blended = base

        # Ceiling invariant: reranking can never bypass the mandatory penalty cap.
        if (
            candidate.penalty_cap_applied
            and candidate.penalty_cap_value is not None
            and blended > candidate.penalty_cap_value
        ):
            blended = quantize_2dp(candidate.penalty_cap_value)

        outputs[candidate.application_id] = RerankCandidateOutput(
            application_id=candidate.application_id,
            rerank_score=rerank_score,
            final_score=blended,
            was_reranked=True,
        )

    for candidate in tail_slice:
        outputs[candidate.application_id] = RerankCandidateOutput(
            application_id=candidate.application_id,
            rerank_score=None,
            final_score=quantize_2dp(candidate.base_score),
            was_reranked=False,
        )

    return outputs, active_scorer.model_version, True
