from fastapi import FastAPI

app = FastAPI(title="RecruitIQ AI service")


@app.get("/health")
def health():
    return {"status": "ok", "service": "recruitiq-ai"}
