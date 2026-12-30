"""DEV-16 Candidate Ranking & Evaluation — Internal FastAPI Router.

Exposes internal service-to-service endpoints consumed by the Express API / worker:
- POST /internal/v1/jobs/{job_id}/rank      (LIVE Phase 2 deterministic ranking)
- POST /ai/v1/evaluations/generate          (Phase 3 placeholder; returns HTTP 501)

All endpoints require a verified internal HS256 Service-to-Service Bearer JWT
(`Depends(verify_service_jwt)`) and emit SRS §24.3 error envelopes on failure.
"""

from typing import Union
from uuid import uuid4

from fastapi import APIRouter, Depends, Path, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from .auth import ServicePrincipal, verify_service_jwt
from .core import (
    InvalidWeightsError,
    MissingSkillGapError,
    RankingIsolationError,
)
from .schemas import (
    EvaluationGenerateRequest,
    EvaluationGenerateResponse,
    RankJobRequest,
    RankJobResponse,
)
from .service import RankingService, RankingValidationError, get_ranking_service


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
        "description": "Validation, tenant/job isolation, or pillar weight error.",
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
}

_EVALUATION_ERROR_RESPONSES = {
    **_COMMON_ERROR_RESPONSES,
    status.HTTP_501_NOT_IMPLEMENTED: {
        "model": ApiErrorResponse,
        "description": "Phase 3 evaluation generation placeholder.",
    },
}

router = APIRouter(tags=["DEV-16 Candidate Ranking & Evaluation"])


def _error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    reference_id: str,
) -> JSONResponse:
    body = ApiErrorResponse(
        error=ApiErrorDetail(
            code=code,
            message=message,
            referenceId=reference_id,
        )
    )
    return JSONResponse(
        status_code=status_code,
        content=body.model_dump(mode="json"),
    )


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
    responses=_EVALUATION_ERROR_RESPONSES,
)
async def generate_candidate_evaluation(
    payload: EvaluationGenerateRequest,
    _principal: ServicePrincipal = Depends(verify_service_jwt),
) -> JSONResponse:
    """Phase 3 contract stub returning HTTP 501 with SRS §24.3 error envelope."""
    ref_id = payload.correlation_id or f"ref-{uuid4().hex[:12]}"
    return _error_response(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        code="NOT_IMPLEMENTED_PHASE_1",
        message=(
            "DEV-16 Phase 1 contract placeholder: evaluation generation engine "
            "is scheduled for Phase 3."
        ),
        reference_id=ref_id,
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
    ranking_service: RankingService = Depends(get_ranking_service),
) -> Union[RankJobResponse, JSONResponse]:
    """Execute the live Phase 2 deterministic ranking pipeline for `job_id`."""
    ref_id = payload.correlation_id or f"ref-{uuid4().hex[:12]}"
    try:
        return ranking_service.rank_job(job_id=job_id, request=payload)
    except RankingIsolationError as exc:
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RANKING_ISOLATION_ERROR",
            message=str(exc),
            reference_id=ref_id,
        )
    except InvalidWeightsError as exc:
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="INVALID_SCORING_WEIGHTS",
            message=str(exc),
            reference_id=ref_id,
        )
    except MissingSkillGapError as exc:
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="MISSING_SKILL_GAP_REPORT",
            message=str(exc),
            reference_id=ref_id,
        )
    except RankingValidationError as exc:
        return _error_response(
            status_code=status.HTTP_400_BAD_REQUEST,
            code="RANKING_VALIDATION_ERROR",
            message=str(exc),
            reference_id=ref_id,
        )
    except Exception:
        return _error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            code="RANKING_INTERNAL_ERROR",
            message="An unexpected internal error occurred while ranking candidates.",
            reference_id=ref_id,
        )
