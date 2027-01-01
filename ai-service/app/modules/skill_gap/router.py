from uuid import uuid4

from fastapi.exceptions import RequestValidationError
from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute

from app.modules.candidate_ranking.auth import ServicePrincipal, verify_service_jwt

from .schemas import (
    SkillGapAnalysisRequest,
    SkillGapAnalysisResponse,
    SkillGapError,
    SkillGapErrorDetail,
    SkillGapErrorResponse,
)
from .service import (
    SkillGapAIProviderUnavailableError,
    SkillGapAnalysisService,
    get_skill_gap_analysis_service,
)


def _error_response(
    *,
    status_code: int,
    code: str,
    message: str,
    details: list[SkillGapErrorDetail] | None = None,
) -> JSONResponse:
    error = SkillGapErrorResponse(
        error=SkillGapError(
            code=code,
            message=message,
            request_id=f"skill-gap-{uuid4().hex}",
            details=details,
        )
    )
    return JSONResponse(
        status_code=status_code,
        content=error.model_dump(mode="json", by_alias=True),
    )


class SkillGapValidationRoute(APIRoute):
    def get_route_handler(self):
        route_handler = super().get_route_handler()

        async def handler(request: Request):
            try:
                return await route_handler(request)
            except RequestValidationError as exc:
                details = [
                    SkillGapErrorDetail(
                        field=".".join(str(part) for part in error["loc"])
                        or "request",
                        issue=str(error["type"]),
                    )
                    for error in exc.errors()
                ]
                return _error_response(
                    status_code=422,
                    code="INVALID_SKILL_GAP_REQUEST",
                    message="Request body does not match the skill-gap contract.",
                    details=details,
                )

        return handler


router = APIRouter(
    tags=["DEV-17 Skill Gap Analysis"],
    route_class=SkillGapValidationRoute,
)


@router.post(
    "/ai/v1/skill-gap/analyze",
    response_model=SkillGapAnalysisResponse,
    summary="Analyze candidate skills against a job skill matrix",
    responses={
        401: {"description": "Internal service auth failed"},
        422: {
            "model": SkillGapErrorResponse,
            "description": "Request contract validation failed",
        },
        503: {
            "model": SkillGapErrorResponse,
            "description": "Configured AI provider is unavailable",
        },
    },
)
async def analyze_skill_gap(
    analysis_request: SkillGapAnalysisRequest,
    response: Response,
    _principal: ServicePrincipal = Depends(verify_service_jwt),
    service: SkillGapAnalysisService = Depends(get_skill_gap_analysis_service),
) -> SkillGapAnalysisResponse | JSONResponse:
    del _principal
    try:
        result = await service.analyze(analysis_request)
    except SkillGapAIProviderUnavailableError:
        return _error_response(
            status_code=503,
            code="SKILL_GAP_AI_PROVIDER_UNAVAILABLE",
            message="The configured skill-gap explanation provider is unavailable.",
        )

    response.headers["X-Skill-Gap-Explanation-Source"] = result.explanation_source
    if result.fallback_reason is not None:
        response.headers["X-Skill-Gap-Explanation-Fallback"] = result.fallback_reason
    return result.analysis
