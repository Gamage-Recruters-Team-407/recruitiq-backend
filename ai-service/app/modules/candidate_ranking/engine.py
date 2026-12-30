"""DEV-16 Candidate Ranking & Evaluation — Pipeline Orchestration Engine.

Coordinates the Phase 2 deterministic ranking core (`core/ranker.py`,
`core/reranker.py`, `core/tiers.py`, `core/tiebreak.py`) and defines the
Phase 3 evaluation synthesis entry point.

ARCHITECTURAL INVARIANTS:
- Strictly advisory: never invokes or exposes Hire/Reject dispositions (BR-001).
- Pure & deterministic: identical inputs produce byte-for-byte identical leaderboards.
- Config-driven: thresholds, penalty cap, reranker alpha/top-K, and tie-break order
  come from YAML configs or injected config dataclasses, never hardcoded.
"""

from __future__ import annotations

from datetime import datetime
from typing import Mapping, Optional, Sequence

from .core import CrossEncoderScorer, rank_candidates
from .schemas import (
    CandidateEvaluation,
    EvaluationGenerateRequest,
    RankedLeaderboard,
    SemanticMatchResult,
    SkillGapReport,
    TenantPolicyConfig,
)
from .utils import (
    ConfidenceThresholdsConfig,
    ScoringPolicyConfig,
    TiersConfig,
    load_confidence_config,
    load_scoring_policy,
    load_tiers_config,
)


class CandidateRankingEngine:
    """Orchestration facade for DEV-16 deterministic ranking and evaluation pipelines."""

    def __init__(
        self,
        *,
        scoring_policy: Optional[ScoringPolicyConfig] = None,
        tiers_config: Optional[TiersConfig] = None,
        confidence_config: Optional[ConfidenceThresholdsConfig] = None,
        scorer: Optional[CrossEncoderScorer] = None,
    ) -> None:
        self._scoring_policy = scoring_policy
        self._tiers_config = tiers_config
        self._confidence_config = confidence_config
        self._scorer = scorer

    @property
    def scoring_policy(self) -> ScoringPolicyConfig:
        """Return injected scoring policy or load the cached YAML default."""
        return (
            self._scoring_policy
            if self._scoring_policy is not None
            else load_scoring_policy()
        )

    @property
    def tiers_config(self) -> TiersConfig:
        """Return injected tier thresholds or load the cached YAML default."""
        return (
            self._tiers_config
            if self._tiers_config is not None
            else load_tiers_config()
        )

    @property
    def confidence_config(self) -> ConfidenceThresholdsConfig:
        """Return injected confidence policy or load the cached YAML default."""
        return (
            self._confidence_config
            if self._confidence_config is not None
            else load_confidence_config()
        )

    @property
    def scorer(self) -> Optional[CrossEncoderScorer]:
        """Return the configured cross-encoder scorer override, if any."""
        return self._scorer

    def rank_job(
        self,
        *,
        tenant_id: str,
        job_id: str,
        requirement_version: int,
        match_results: Sequence[SemanticMatchResult],
        skill_gap_reports: Sequence[SkillGapReport],
        tenant_policy: TenantPolicyConfig,
        top_k_override: Optional[int] = None,
        computed_at: Optional[datetime] = None,
        strict_skill_gap: bool = False,
        candidate_labels: Optional[Mapping[str, str]] = None,
    ) -> tuple[RankedLeaderboard, bool]:
        """Run the deterministic Phase 2 ranking pipeline for a single job requisition.

        Returns `(RankedLeaderboard, reranker_applied)`.
        """
        return rank_candidates(
            tenant_id=tenant_id,
            job_id=job_id,
            requirement_version=requirement_version,
            match_results=match_results,
            skill_gap_reports=skill_gap_reports,
            tenant_policy=tenant_policy,
            scoring_policy=self.scoring_policy,
            tiers_config=self.tiers_config,
            confidence_config=self.confidence_config,
            scorer=self._scorer,
            top_k_override=top_k_override,
            computed_at=computed_at,
            strict_skill_gap=strict_skill_gap,
            candidate_labels=candidate_labels,
        )

    def evaluate_candidate(
        self,
        request: EvaluationGenerateRequest,
    ) -> CandidateEvaluation:
        """Phase 3 placeholder for grounded multi-criteria evaluation synthesis.

        Scheduled for Phase 3 (sanitizer -> proficiency -> LLM -> evidence validator
        -> policy guard -> confidence -> blind neutralization).
        """
        raise NotImplementedError(
            "DEV-16 Phase 3 grounded evaluation synthesis is not yet implemented "
            f"(application_id={request.application_id!r})."
        )
