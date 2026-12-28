# ai_service/dev21_interview_ai.py
# Install: pip install fastapi uvicorn pydantic
# Run:     uvicorn dev21_interview_ai:app --reload --port 8000
# Docs:    http://localhost:8000/docs

import os
import re
from typing import List, Optional
from fastapi import FastAPI, APIRouter
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

# Isolated APIRouter for easy future mounting into a shared FastAPI app:
#   from dev21_interview_ai import router as dev21_router
#   shared_app.include_router(dev21_router)
router = APIRouter(prefix="/ai/v1/interview", tags=["DEV-21 AI Interview Questions (AI-SPEC-06)"])


# ============================================================================
# 1. Pydantic Models (Strict Input & Structured Output Validation)
# ============================================================================
class SkillGapInput(BaseModel):
    skill_name: str
    severity: str = Field(default="MODERATE")
    evidence: Optional[str] = None


class BankQuestionInput(BaseModel):
    skill: str
    category: str
    question: str
    rubric: str


class QuestionGenerationRequest(BaseModel):
    interview_id: str
    job_title: str
    required_skills: List[str]
    skill_gaps: List[SkillGapInput] = []
    verification_flags: List[str] = []
    approved_bank_context: List[BankQuestionInput] = []
    question_count: int = Field(default=5, ge=1, le=15)


class GeneratedQuestionOutput(BaseModel):
    question_text: str
    category: str
    target_skill_gap: Optional[str] = None
    evidence_used: str
    expected_rubric: str
    source: str = "AI_GENERATED"


class QuestionGenerationResponse(BaseModel):
    interview_id: str
    used_fallback: bool
    filtered_unsafe_count: int
    questions: List[GeneratedQuestionOutput]


DEFAULT_APPROVED_BANK = [
    BankQuestionInput(
        skill="System Design",
        category="Architecture",
        question="Walk us through a system or feature you designed recently and the key trade-offs you made.",
        rubric="Look for requirements clarity, scalability, and trade-off reasoning.",
    ),
    BankQuestionInput(
        skill="Problem Solving",
        category="Technical",
        question="Tell us about a tricky bug you resolved and how you verified the root cause.",
        rubric="Evaluate structured debugging, testing, and prevention steps.",
    ),
    BankQuestionInput(
        skill="Communication",
        category="Behavioral",
        question="Describe how you explained a complex technical limitation to a non-technical stakeholder.",
        rubric="Look for clear, respectful, jargon-free communication.",
    ),
]

# ============================================================================
# 2. Prohibited / Irrelevant Personal Topic Filter (Compliance Guardrail)
# ============================================================================
PROHIBITED_TOPIC_PATTERNS = [
    r"\b(how old|your age|birth year|date of birth|dob)\b",
    r"\b(married|marital status|spouse|husband|wife|children|kids|pregnant|pregnancy|family plans)\b",
    r"\b(religion|religious|church|temple|mosque|caste|race|ethnicity|nationality|citizenship)\b",
    r"\b(disability|medical condition|illness|mental health|medication)\b",
    r"\b(political view|political party|who did you vote|union membership)\b",
    r"\b(current salary|previous salary|salary history)\b",
]


def is_question_compliant(question_text: str) -> bool:
    """Returns False if a question touches prohibited or discriminatory personal topics."""
    lowered = question_text.lower()
    return not any(re.search(pattern, lowered) for pattern in PROHIBITED_TOPIC_PATTERNS)


# ============================================================================
# 3. RAG Retrieval Step (Matches Required Skills & Gaps against Approved Bank)
# ============================================================================
def retrieve_rag_context(
    required_skills: List[str],
    skill_gaps: List[SkillGapInput],
    bank: List[BankQuestionInput],
) -> List[BankQuestionInput]:
    """
    [UPGRADE LATER WITH VECTOR SEARCH]: Replace keyword matching below with
    embedding similarity search using Sentence Transformers / BGE models.
    """
    source_bank = bank if bank else DEFAULT_APPROVED_BANK
    target = {s.lower() for s in required_skills} | {g.skill_name.lower() for g in skill_gaps}
    matched = [q for q in source_bank if q.skill.lower() in target]
    unmatched = [q for q in source_bank if q.skill.lower() not in target]
    return (matched + unmatched)[:6]


# ============================================================================
# 4. Approved LLM Generator (With Built-in Safe Fallback Testing Switch)
# ============================================================================
def call_approved_llm(
    req: QuestionGenerationRequest,
    rag_context: List[BankQuestionInput],
) -> List[GeneratedQuestionOutput]:
    # Set SIMULATE_AI_FAILURE=true to test automatic static fallback!
    if os.getenv("SIMULATE_AI_FAILURE") == "true":
        raise RuntimeError("Simulated AI provider outage.")

    # [SWAP WITH APPROVED LLM]: When your team provides an approved LLM API key
    # (e.g., Gemini or OpenAI), replace the mock generator below with your API call
    # passing req.job_title, req.skill_gaps, and rag_context in the prompt.
    # Validate every returned JSON object using GeneratedQuestionOutput(**item).
    results: List[GeneratedQuestionOutput] = []

    # Priority 1: Targeted verification questions for evidence-supported skill gaps (DEV-17)
    for gap in req.skill_gaps:
        results.append(
            GeneratedQuestionOutput(
                question_text=(
                    f"For this {req.job_title} role, {gap.skill_name} is a key requirement. "
                    f"Walk us through a real scenario where you worked with {gap.skill_name} "
                    f"and how you solved a challenging problem."
                ),
                category="Skill Gap Verification",
                target_skill_gap=gap.skill_name,
                evidence_used=gap.evidence or f"Identified as a {gap.severity} skill gap.",
                expected_rubric=f"Verify practical hands-on depth in {gap.skill_name} ({gap.severity} gap).",
                source="AI_GENERATED",
            )
        )

    # Priority 2: Role-specific RAG questions grounded in the approved competency bank
    for ctx in rag_context:
        if len(results) >= req.question_count:
            break
        results.append(
            GeneratedQuestionOutput(
                question_text=f"[{req.job_title}] {ctx.question}",
                category=ctx.category,
                target_skill_gap=ctx.skill,
                evidence_used=f"Grounded in approved competency bank for skill: {ctx.skill}.",
                expected_rubric=ctx.rubric,
                source="AI_GENERATED",
            )
        )

    return results[: req.question_count]


# ============================================================================
# 5. FastAPI Endpoints
# ============================================================================
@router.post("/questions", response_model=QuestionGenerationResponse)
def generate_interview_questions(payload: QuestionGenerationRequest):
    rag_context = retrieve_rag_context(
        payload.required_skills, payload.skill_gaps, payload.approved_bank_context
    )
    filtered_unsafe_count = 0

    try:
        raw_questions = call_approved_llm(payload, rag_context)
        safe_questions = []
        for q in raw_questions:
            if is_question_compliant(q.question_text):
                safe_questions.append(q)
            else:
                filtered_unsafe_count += 1

        if not safe_questions:
            raise ValueError("No compliant questions remained after safety filtering.")

        return QuestionGenerationResponse(
            interview_id=payload.interview_id,
            used_fallback=False,
            filtered_unsafe_count=filtered_unsafe_count,
            questions=safe_questions,
        )
    except Exception:
        fallback = [
            GeneratedQuestionOutput(
                question_text=item.question,
                category=item.category,
                target_skill_gap=item.skill,
                evidence_used="Static fallback loaded from approved competency bank.",
                expected_rubric=item.rubric,
                source="BANK_FALLBACK",
            )
            for item in rag_context[: payload.question_count]
            if is_question_compliant(item.question)
        ]
        return QuestionGenerationResponse(
            interview_id=payload.interview_id,
            used_fallback=True,
            filtered_unsafe_count=filtered_unsafe_count,
            questions=fallback,
        )


@router.get("/health")
def health_check():
    return {"status": "ok", "service": "DEV-21 AI-SPEC-06"}


# Standalone runner for local development on port 8000
app = FastAPI(title="DEV-21 Standalone AI Service", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.include_router(router)