"""DEV-16 Candidate Ranking & Evaluation — Deterministic Core Public API."""

from .blind import (
    BlindAnonymizationResult,
    BlindTextRecord,
    apply_blind_anonymization,
    mask_academic_text,
    neutralize_pronouns,
    redact_entities_with_spacy,
    verify_no_pii_leaks,
)
from .confidence import (
    ConfidenceBreakdown,
    build_low_confidence_event,
    compute_evaluation_confidence,
)
from .evaluator import (
    EvaluationGovernanceError,
    build_fallback_evaluation,
    extract_blind_text_record,
    generate_candidate_evaluation,
    maybe_build_low_confidence_event,
)
from .evidence_validator import (
    EvidenceValidationResult,
    validate_evidence_grounding,
)
from .policy_guard import (
    PolicyGuardResult,
    enforce_policy_guard,
)
from .proficiency import (
    ProficiencySignalSummary,
    detect_verification_flags,
    infer_skill_proficiencies,
)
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
from .sanitizer import (
    SanitizedCVResult,
    extract_academic_identifiers,
    sanitize_cv_summary,
    sanitize_evidence_items,
    sanitize_text,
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
    # Tiers & confidence bands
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
    # Phase 3: Sanitizer
    "SanitizedCVResult",
    "extract_academic_identifiers",
    "sanitize_text",
    "sanitize_cv_summary",
    "sanitize_evidence_items",
    # Phase 3: Proficiency & neutral verification flags
    "ProficiencySignalSummary",
    "infer_skill_proficiencies",
    "detect_verification_flags",
    # Phase 3: Evidence grounding validator
    "EvidenceValidationResult",
    "validate_evidence_grounding",
    # Phase 3: Bias/PII/structural policy guard
    "PolicyGuardResult",
    "enforce_policy_guard",
    # Phase 4: Confidence & low-confidence escalation
    "ConfidenceBreakdown",
    "compute_evaluation_confidence",
    "build_low_confidence_event",
    # Phase 4: Blind screening anonymization & PII leak verification
    "BlindTextRecord",
    "BlindAnonymizationResult",
    "neutralize_pronouns",
    "mask_academic_text",
    "redact_entities_with_spacy",
    "verify_no_pii_leaks",
    "apply_blind_anonymization",
    # Phase 3 & 4: Evaluation orchestrator & helpers
    "EvaluationGovernanceError",
    "build_fallback_evaluation",
    "generate_candidate_evaluation",
    "extract_blind_text_record",
    "maybe_build_low_confidence_event",
]
