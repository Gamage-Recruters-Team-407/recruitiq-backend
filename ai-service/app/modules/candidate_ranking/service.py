"""DEV-16 Candidate Ranking & Evaluation — Application Service Layer.

Wraps `CandidateRankingEngine` with request validation, timing telemetry, and
port/adapter convenience orchestration for both:
- `RankingService` (`POST /internal/v1/jobs/{job_id}/rank`)
- `EvaluationService` (`POST /ai/v1/evaluations/generate`)
"""

from __future__ import annotations

from datetime import datetime
import time
from typing import Optional

from .adapters.mock.registry import MockAdapterBundle
from .core import (
    BlindTextRecord,
    extract_blind_text_record,
    maybe_build_low_confidence_event,
)
from .engine import CandidateRankingEngine
from .ports.llm import EvaluationLLMPort
from .schemas import (
    EvaluationGenerateRequest,
    EvaluationGenerateResponse,
    EvaluationLowConfidenceEvent,
    ParsedCVSummary,
    RankJobRequest,
    RankJobResponse,
    TenantPolicyConfig,
)


class RankingValidationError(ValueError):
    """Raised when ranking or evaluation service request parameters fail validation."""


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


class EvaluationService:
    """Service layer exposing Phase 3 & 4 grounded evaluation generation for DEV-16."""

    def __init__(
        self,
        engine: Optional[CandidateRankingEngine] = None,
    ) -> None:
        self._engine = engine if engine is not None else CandidateRankingEngine()

    @property
    def engine(self) -> CandidateRankingEngine:
        """Return the underlying `CandidateRankingEngine`."""
        return self._engine

    def evaluate_candidate(
        self,
        request: EvaluationGenerateRequest,
        *,
        llm_adapter: Optional[EvaluationLLMPort] = None,
        computed_at: Optional[datetime] = None,
    ) -> EvaluationGenerateResponse:
        """Run the grounded evaluation synthesis pipeline and measure `processing_ms`."""
        if not request.scoring_policy_version.strip():
            raise RankingValidationError("scoring_policy_version must be non-empty.")

        started = time.perf_counter()
        evaluation, fallback_used, warnings = self._engine.evaluate_candidate(
            request,
            llm_adapter=llm_adapter,
            computed_at=computed_at,
        )
        processing_ms = max(0, int((time.perf_counter() - started) * 1000))

        return EvaluationGenerateResponse(
            evaluation=evaluation,
            fallback_used=fallback_used,
            warnings=warnings,
            processing_ms=processing_ms,
        )

    def evaluate_candidate_from_adapters(
        self,
        tenant_id: str,
        application_id: str,
        bundle: MockAdapterBundle,
        *,
        evaluation_version: int = 1,
        scoring_policy_version: Optional[str] = None,
        correlation_id: Optional[str] = None,
        llm_adapter: Optional[EvaluationLLMPort] = None,
        computed_at: Optional[datetime] = None,
    ) -> EvaluationGenerateResponse:
        """Fetch tenant-scoped upstream records from ports/adapters and generate evaluation."""
        normalized_tenant = tenant_id.strip()
        normalized_app = application_id.strip()
        if not normalized_tenant:
            raise RankingValidationError("tenant_id must be non-empty.")
        if not normalized_app:
            raise RankingValidationError("application_id must be non-empty.")

        tenant_policy = bundle.policy_registry.get_tenant_policy(normalized_tenant)
        if tenant_policy is None:
            raise RankingValidationError(
                f"No DEV-06 TenantPolicyConfig found for tenant '{normalized_tenant}'."
            )

        match_result = bundle.semantic_match.get_match_by_application(
            normalized_tenant, normalized_app
        )
        if match_result is None:
            raise RankingValidationError(
                f"No DEV-15 SemanticMatchResult found for application '{normalized_app}' "
                f"under tenant '{normalized_tenant}'."
            )

        skill_gap = bundle.skill_gap.get_gap_report_by_application(
            normalized_tenant, normalized_app
        )
        if skill_gap is None:
            raise RankingValidationError(
                f"No DEV-17 SkillGapReport found for application '{normalized_app}' "
                f"under tenant '{normalized_tenant}'."
            )

        parsed_cv = bundle.cv_snapshot.get_cv_snapshot_by_application(
            normalized_tenant, normalized_app
        )
        if parsed_cv is None:
            raise RankingValidationError(
                f"No DEV-09 ParsedCVSummary found for application '{normalized_app}' "
                f"under tenant '{normalized_tenant}'."
            )

        resolved_policy_version = (
            scoring_policy_version
            if scoring_policy_version is not None
            else self._engine.scoring_policy.scoring_policy_version
        )

        request = EvaluationGenerateRequest(
            tenant_id=normalized_tenant,
            application_id=normalized_app,
            job_id=match_result.job_id,
            match_result=match_result,
            skill_gap_report=skill_gap,
            parsed_cv=parsed_cv,
            tenant_policy=tenant_policy,
            scoring_policy_version=resolved_policy_version,
            evaluation_version=evaluation_version,
            correlation_id=correlation_id,
        )
        effective_llm = llm_adapter if llm_adapter is not None else bundle.llm
        return self.evaluate_candidate(
            request,
            llm_adapter=effective_llm,
            computed_at=computed_at,
        )

    @staticmethod
    def build_low_confidence_event(
        response: EvaluationGenerateResponse,
        job_id: str,
        tenant_policy: TenantPolicyConfig,
        *,
        correlation_id: Optional[str] = None,
        occurred_at: Optional[datetime] = None,
    ) -> Optional[EvaluationLowConfidenceEvent]:
        """Build a zero-PII `EvaluationLowConfidenceEvent` when alert flag is active (FR-EVL-005)."""
        return maybe_build_low_confidence_event(
            response.evaluation,
            job_id=job_id,
            tenant_policy=tenant_policy,
            correlation_id=correlation_id,
            occurred_at=occurred_at,
        )

    @staticmethod
    def extract_blind_text_artifact(
        response: EvaluationGenerateResponse,
        tenant_policy: TenantPolicyConfig,
        *,
        original_cv: Optional[ParsedCVSummary] = None,
        use_spacy: Optional[bool] = None,
    ) -> BlindTextRecord:
        """Extract a separate anonymized `BlindTextRecord` artifact decoupled from PII (FR-EVL-006)."""
        return extract_blind_text_record(
            response.evaluation,
            tenant_policy,
            original_cv=original_cv,
            use_spacy=use_spacy,
        )


_default_ranking_service = RankingService()
_default_evaluation_service = EvaluationService()


def get_ranking_service() -> RankingService:
    """Return the default stateless `RankingService` instance."""
    return _default_ranking_service


def get_evaluation_service() -> EvaluationService:
    """Return the default stateless `EvaluationService` instance."""
    return _default_evaluation_service
