# RecruitIQ backend

Run npm ci on a fresh clone. Use npm run build, npm test, then npm run dev.
Check http://127.0.0.1:5000/api/health. This checks the API process only.
See docs/ownership.md for module assignments. Branch flow is feature -> dev -> test -> main.

Optional Python service from ai-service in Windows PowerShell

    python -m venv .venv
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt
    .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000

Check http://127.0.0.1:8000/health. Only health endpoints are implemented.
Database migrations, authentication, queue workers and real AI integrations remain pending.
Keep credentials and candidate files out of Git.
