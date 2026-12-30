"""DEV-16 Candidate Ranking & Evaluation — Application Service Layer.

Wraps `CandidateRankingEngine` with request validation, timing telemetry, and
port/adapter convenience orchestration (`rank_job_from_adapters`) for both
synchronous FastAPI endpoints and async worker jobs.
"""

from __future__ import annotations

from datetime import datetime
import time
from typing import Optional

from .adapters.mock.registry import MockAdapterBundle
from .engine import CandidateRankingEngine
from .schemas import RankJobRequest, RankJobResponse


class RankingValidationError(ValueError):
    """Raised when ranking request parameters or tenant governance checks fail."""


class RankingService:
    """Service layer exposing deterministic ranking operations for DEV-16."""

    def __init__(
        self,
        engine: Optional[CandidateRankingEngine] = None,
    ) -> None:
        self._engine = engine if engine is not None else CandidateRankingEngine()

    @property
    def engine(self) -> CandidateRankingEngine:
        """Return the underlying `CandidateRankingEngine`."""
        return self._engine

    def rank_job(
        self,
        job_id: str,
        request: RankJobRequest,
        *,
        computed_at: Optional[datetime] = None,
        strict_skill_gap: bool = False,
    ) -> RankJobResponse:
        """Validate `RankJobRequest`, run deterministic ranking, and return `RankJobResponse`."""
        normalized_job_id = job_id.strip()
        if not normalized_job_id:
            raise RankingValidationError("job_id path parameter must be non-empty.")

        if not request.scoring_policy_version.strip():
            raise RankingValidationError("scoring_policy_version must be non-empty.")

        model_registry = request.tenant_policy.model_registry
        if model_registry is not None and not model_registry.ranking_enabled:
            raise RankingValidationError(
                f"Candidate ranking is disabled in DEV-06 policy for tenant '{request.tenant_id}'."
            )

        started = time.perf_counter()
        leaderboard, reranker_applied = self._engine.rank_job(
            tenant_id=request.tenant_id,
            job_id=normalized_job_id,
            requirement_version=request.requirement_version,
            match_results=request.match_results,
            skill_gap_reports=request.skill_gap_reports,
            tenant_policy=request.tenant_policy,
            top_k_override=request.top_k_rerank,
            computed_at=computed_at,
            strict_skill_gap=strict_skill_gap,
        )
        processing_ms = max(0, int((time.perf_counter() - started) * 1000))

        return RankJobResponse(
            leaderboard=leaderboard,
            reranker_applied=reranker_applied,
            processing_ms=processing_ms,
        )

    def rank_job_from_adapters(
        self,
        tenant_id: str,
        job_id: str,
        bundle: MockAdapterBundle,
        *,
        requirement_version: Optional[int] = None,
        scoring_policy_version: Optional[str] = None,
        top_k_rerank: Optional[int] = None,
        correlation_id: Optional[str] = None,
        computed_at: Optional[datetime] = None,
        strict_skill_gap: bool = False,
    ) -> RankJobResponse:
        """Fetch tenant-scoped upstream records from ports/adapters and compute ranking.

        Ready for async worker triggers (`skill_gap.completed`) and Swagger/integration tests.
        """
        normalized_tenant = tenant_id.strip()
        normalized_job = job_id.strip()
        if not normalized_tenant:
            raise RankingValidationError("tenant_id must be non-empty.")
        if not normalized_job:
            raise RankingValidationError("job_id must be non-empty.")

        tenant_policy = bundle.policy_registry.get_tenant_policy(normalized_tenant)
        if tenant_policy is None:
            raise RankingValidationError(
                f"No DEV-06 TenantPolicyConfig found for tenant '{normalized_tenant}'."
            )

        match_results = bundle.semantic_match.list_matches_for_job(
            normalized_tenant,
            normalized_job,
            requirement_version=requirement_version,
        )
        skill_gap_reports = bundle.skill_gap.list_gap_reports_for_job(
            normalized_tenant,
            normalized_job,
            requirement_version=requirement_version,
        )

        resolved_req_version = (
            requirement_version
            if requirement_version is not None
            else max((m.requirement_version for m in match_results), default=1)
        )
        resolved_policy_version = (
            scoring_policy_version
            if scoring_policy_version is not None
            else self._engine.scoring_policy.scoring_policy_version
        )

        request = RankJobRequest(
            tenant_id=normalized_tenant,
            requirement_version=resolved_req_version,
            scoring_policy_version=resolved_policy_version,
            match_results=match_results,
            skill_gap_reports=skill_gap_reports,
            tenant_policy=tenant_policy,
            top_k_rerank=top_k_rerank,
            correlation_id=correlation_id,
        )
        return self.rank_job(
            normalized_job,
            request,
            computed_at=computed_at,
            strict_skill_gap=strict_skill_gap,
        )


_default_ranking_service = RankingService()


def get_ranking_service() -> RankingService:
    """Return the default stateless `RankingService` instance."""
    return _default_ranking_service
