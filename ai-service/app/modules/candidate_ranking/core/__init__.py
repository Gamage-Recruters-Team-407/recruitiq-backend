"""DEV-16 Candidate Ranking & Evaluation — Deterministic Core Public API."""

from .ranker import (
    InvalidWeightsError,
    MissingSkillGapError,
    RankingIsolationError,
    assign_unique_candidate_labels,
    compute_median_decimal,
    compute_proficiency_depth_score,
    derive_blind_candidate_label,
    rank_candidates,
    validate_applied_weights,
)
from .reranker import (
    CrossEncoderScorer,
    DeterministicCrossEncoderScorer,
    LazyCrossEncoderScorer,
    RerankCandidateInput,
    RerankCandidateOutput,
    apply_topk_rerank,
)
from .tiebreak import (
    SUPPORTED_TIEBREAK_FIELDS,
    TiebreakMetrics,
    build_tiebreak_keys,
    make_sort_key,
    sort_by_tiebreak,
)
from .tiers import classify_confidence_band, classify_match_tier

__all__ = [
    # Tiers & confidence
    "classify_match_tier",
    "classify_confidence_band",
    # Tie-breaking
    "SUPPORTED_TIEBREAK_FIELDS",
    "TiebreakMetrics",
    "build_tiebreak_keys",
    "make_sort_key",
    "sort_by_tiebreak",
    # Reranker
    "CrossEncoderScorer",
    "DeterministicCrossEncoderScorer",
    "LazyCrossEncoderScorer",
    "RerankCandidateInput",
    "RerankCandidateOutput",
    "apply_topk_rerank",
    # Ranker
    "RankingIsolationError",
    "InvalidWeightsError",
    "MissingSkillGapError",
    "validate_applied_weights",
    "compute_proficiency_depth_score",
    "derive_blind_candidate_label",
    "assign_unique_candidate_labels",
    "compute_median_decimal",
    "rank_candidates",
]
