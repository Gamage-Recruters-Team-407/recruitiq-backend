from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.modules.candidate_ranking.auth import ServiceAuthError
from app.modules.candidate_ranking.router import router as candidate_ranking_router
from app.modules.skill_gap.router import router as skill_gap_router
from dev21_interview_ai import router as dev21_interview_router

app = FastAPI(
    title="RecruitIQ AI service",
    version="1.0.0",
    description=(
        "Internal AI Intelligence Service for RecruitIQ. "
        "Includes DEV-16 Candidate Ranking & Multi-Criteria Evaluation contracts."
    ),
)


@app.exception_handler(ServiceAuthError)
async def handle_service_auth_error(
    _request: Request, exc: ServiceAuthError
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content=exc.to_response_body(),
        headers=exc.headers,
    )


app.include_router(candidate_ranking_router)
app.include_router(skill_gap_router)
app.include_router(dev21_interview_router)


@app.get("/health")
def health():
    return {"status": "ok", "service": "recruitiq-ai"}
