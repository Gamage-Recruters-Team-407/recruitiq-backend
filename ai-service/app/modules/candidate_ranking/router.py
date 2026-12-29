"""DEV-16 Candidate Ranking & Evaluation — Internal FastAPI Contract Router.

Exposes internal service-to-service endpoints consumed by the Express API / worker:
- POST /ai/v1/evaluations/generate
- POST /internal/v1/jobs/{job_id}/rank

Phase 1 delivers the fully typed Pydantic v2 / OpenAPI 3.1 contract with explicit
501 Not Implemented placeholders (SRS §24.3 error format). Deterministic ranking
(Phase 2) and grounded evaluation synthesis (Phase 3) will replace the stubs.
"""

from uuid import uuid4

from fastapi import APIRouter, Depends, Path, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from .auth import ServicePrincipal, verify_service_jwt
from .schemas import (
    EvaluationGenerateRequest,
    EvaluationGenerateResponse,
    RankJobRequest,
    RankJobResponse,
)


class ApiErrorDetail(BaseModel):
    """Standard SRS §24.3 error detail payload."""

    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=1, max_length=64)
    message: str = Field(..., min_length=1, max_length=1000)
    referenceId: str = Field(..., min_length=1, max_length=128)


class ApiErrorResponse(BaseModel):
    """Standard SRS §24.3 error envelope."""

    model_config = ConfigDict(extra="forbid")

    error: ApiErrorDetail


_COMMON_ERROR_RESPONSES = {
    status.HTTP_400_BAD_REQUEST: {
        "model": ApiErrorResponse,
        "description": "Validation or tenant-alignment error.",
    },
    status.HTTP_401_UNAUTHORIZED: {
        "model": ApiErrorResponse,
        "description": "Missing or invalid internal service JWT.",
    },
    status.HTTP_403_FORBIDDEN: {
        "model": ApiErrorResponse,
        "description": "Caller not authorized for internal AI service route.",
    },
    status.HTTP_500_INTERNAL_SERVER_ERROR: {
        "model": ApiErrorResponse,
        "description": "Unexpected internal error (referenceId only; no stack trace).",
    },
    status.HTTP_501_NOT_IMPLEMENTED: {
        "model": ApiErrorResponse,
        "description": "Phase 1 contract placeholder; engine execution lands in Phases 2-3.",
    },
}

router = APIRouter(tags=["DEV-16 Candidate Ranking & Evaluation"])


@router.post(
    "/ai/v1/evaluations/generate",
    response_model=EvaluationGenerateResponse,
    status_code=status.HTTP_200_OK,
    operation_id="generateCandidateEvaluation",
    summary="Generate structured multi-criteria AI candidate evaluation scorecard",
    description=(
        "Internal-only endpoint (service JWT). Synthesizes a grounded, blind-compliant "
        "6-dimension CandidateEvaluation scorecard from upstream DEV-15 SemanticMatchResult, "
        "DEV-17 SkillGapReport, DEV-09 ParsedCVSummary, and DEV-06 TenantPolicyConfig. "
        "Advisory only — never performs hiring dispositions (BR-001)."
    ),
    responses=_COMMON_ERROR_RESPONSES,
)
async def generate_candidate_evaluation(
    payload: EvaluationGenerateRequest,
    _principal: ServicePrincipal = Depends(verify_service_jwt),
) -> JSONResponse:
    """Phase 1 contract stub returning HTTP 501 with SRS §24.3 error envelope."""
    ref_id = payload.correlation_id or f"ref-{uuid4().hex[:12]}"
    body = ApiErrorResponse(
        error=ApiErrorDetail(
            code="NOT_IMPLEMENTED_PHASE_1",
            message=(
                "DEV-16 Phase 1 contract placeholder: evaluation generation engine "
                "is scheduled for Phase 3."
            ),
            referenceId=ref_id,
        )
    )
    return JSONResponse(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        content=body.model_dump(mode="json"),
    )


@router.post(
    "/internal/v1/jobs/{job_id}/rank",
    response_model=RankJobResponse,
    status_code=status.HTTP_200_OK,
    operation_id="rankJobCandidates",
    summary="Compute deterministic advisory candidate ranking for a job requisition",
    description=(
        "Internal-only endpoint (service JWT). Ranks active applicants for a single "
        "tenant-scoped job requisition using DEV-15 composite scores, mandatory skill "
        "coverage, configurable penalty cap, top-K cross-encoder reranking, and "
        "versioned tie-breaking (AI-SPEC-05). Advisory only (BR-001)."
    ),
    responses=_COMMON_ERROR_RESPONSES,
)
async def rank_job_candidates(
    payload: RankJobRequest,
    job_id: str = Path(
        ...,
        min_length=1,
        max_length=128,
        description="Target job requisition identifier.",
    ),
    _principal: ServicePrincipal = Depends(verify_service_jwt),
) -> JSONResponse:
    """Phase 1 contract stub returning HTTP 501 with SRS §24.3 error envelope."""
    ref_id = payload.correlation_id or f"ref-{uuid4().hex[:12]}"
    body = ApiErrorResponse(
        error=ApiErrorDetail(
            code="NOT_IMPLEMENTED_PHASE_1",
            message=(
                f"DEV-16 Phase 1 contract placeholder: deterministic ranking engine "
                f"for job '{job_id}' is scheduled for Phase 2."
            ),
            referenceId=ref_id,
        )
    )
    return JSONResponse(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        content=body.model_dump(mode="json"),
    )
