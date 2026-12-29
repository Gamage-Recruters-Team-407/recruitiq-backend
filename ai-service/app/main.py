from fastapi import FastAPI

from app.modules.candidate_ranking.router import router as candidate_ranking_router

app = FastAPI(
    title="RecruitIQ AI service",
    version="1.0.0",
    description=(
        "Internal AI Intelligence Service for RecruitIQ. "
        "Includes DEV-16 Candidate Ranking & Multi-Criteria Evaluation contracts."
    ),
)

app.include_router(candidate_ranking_router)


@app.get("/health")
def health():
    return {"status": "ok", "service": "recruitiq-ai"}
