# ai-service/tests/test_dev21_interview_ai.py
# Install: pip install pytest httpx
# Run:     cd ai-service && pytest tests/test_dev21_interview_ai.py -v

import os
import sys
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from dev21_interview_ai import app, is_question_compliant

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/ai/v1/interview/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_prohibited_personal_topic_guardrail():
    assert is_question_compliant("How do you optimize MongoDB indexes?") is True
    assert is_question_compliant("How old are you and are you married?") is False
    assert is_question_compliant("What is your religion or caste?") is False
    assert is_question_compliant("Do you have plans for pregnancy or children?") is False
    assert is_question_compliant("What is your current salary history?") is False


def test_generate_questions_with_skill_gaps():
    payload = {
        "interview_id": "int-test-001",
        "job_title": "Full-Stack Engineer",
        "required_skills": ["React", "MongoDB", "Docker"],
        "skill_gaps": [
            {
                "skill_name": "MongoDB",
                "severity": "CRITICAL",
                "evidence": "Missing indexing experience on CV.",
            }
        ],
        "question_count": 4,
    }
    res = client.post("/ai/v1/interview/questions", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["used_fallback"] is False
    assert len(body["questions"]) == 4
    assert body["questions"][0]["target_skill_gap"] == "MongoDB"
    assert body["questions"][0]["category"] == "Skill Gap Verification"


def test_static_fallback_when_ai_fails(monkeypatch):
    monkeypatch.setenv("SIMULATE_AI_FAILURE", "true")
    payload = {
        "interview_id": "int-test-fallback",
        "job_title": "Backend Engineer",
        "required_skills": ["Node.js"],
        "question_count": 3,
    }
    res = client.post("/ai/v1/interview/questions", json=payload)
    assert res.status_code == 200
    body = res.json()
    assert body["used_fallback"] is True
    assert len(body["questions"]) >= 1
    assert all(q["source"] == "BANK_FALLBACK" for q in body["questions"])