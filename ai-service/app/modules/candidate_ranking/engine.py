"""DEV-16 Candidate Ranking & Evaluation — Pipeline Orchestration Engine.

Coordinates both:
- Phase 2 deterministic ranking core (`core/ranker.py`, `core/reranker.py`,
  `core/tiers.py`, `core/tiebreak.py`).
- Phase 3 grounded evaluation synthesis (`core/evaluator.py`, `core/sanitizer.py`,
  `core/proficiency.py`, `core/evidence_validator.py`, `core/policy_guard.py`,
  `prompts/evaluation_prompt.py`).

ARCHITECTURAL INVARIANTS:
- Strictly advisory: never invokes or exposes Hire/Reject dispositions (BR-001).
- Pure & deterministic: identical inputs produce identical leaderboards & scorecards.
- Config-driven: thresholds, penalty cap, reranker alpha/top-K, rubric, and tie-break
  order come from YAML configs or injected config dataclasses, never hardcoded.
"""

from __future__ import annotations

from datetime import datetime
from typing import Mapping, Optional, Sequence

from .core import (
    CrossEncoderScorer,
    generate_candidate_evaluation,
    rank_candidates,
)
from .ports.llm import EvaluationLLMPort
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
    RubricConfig,
    ScoringPolicyConfig,
    TiersConfig,
    load_confidence_config,
    load_rubric_config,
    load_scoring_policy,
    load_tiers_config,
)


class CandidateRankingEngine:
    """Orchestration facade for DEV-16 deterministic ranking and grounded evaluation pipelines."""

    def __init__(
        self,
        *,
        scoring_policy: Optional[ScoringPolicyConfig] = None,
        tiers_config: Optional[TiersConfig] = None,
        confidence_config: Optional[ConfidenceThresholdsConfig] = None,
        rubric_config: Optional[RubricConfig] = None,
        scorer: Optional[CrossEncoderScorer] = None,
        llm_adapter: Optional[EvaluationLLMPort] = None,
    ) -> None:
        self._scoring_policy = scoring_policy
        self._tiers_config = tiers_config
        self._confidence_config = confidence_config
        self._rubric_config = rubric_config
        self._scorer = scorer
        self._llm_adapter = llm_adapter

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
    def rubric_config(self) -> RubricConfig:
        """Return injected rubric config or load the cached YAML default."""
        return (
            self._rubric_config
            if self._rubric_config is not None
            else load_rubric_config()
        )

    @property
    def scorer(self) -> Optional[CrossEncoderScorer]:
        """Return the configured cross-encoder scorer override, if any."""
        return self._scorer

    @property
    def llm_adapter(self) -> Optional[EvaluationLLMPort]:
        """Return the configured LLM adapter override, if any."""
        return self._llm_adapter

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
        *,
        llm_adapter: Optional[EvaluationLLMPort] = None,
        computed_at: Optional[datetime] = None,
    ) -> tuple[CandidateEvaluation, bool, list[str]]:
        """Run the Phase 3 grounded evaluation synthesis pipeline.

        Returns `(CandidateEvaluation, fallback_used, warnings)`.
        """
        effective_llm = llm_adapter if llm_adapter is not None else self._llm_adapter
        return generate_candidate_evaluation(
            request,
            llm_adapter=effective_llm,
            scoring_policy=self.scoring_policy,
            tiers_config=self.tiers_config,
            confidence_config=self.confidence_config,
            rubric_config=self.rubric_config,
            computed_at=computed_at,
        )
