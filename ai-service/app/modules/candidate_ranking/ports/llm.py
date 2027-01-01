"""Structured LLM inference port interface for DEV-16 evaluation synthesis.

Isolates structured LLM generation behind a strict Pydantic v2 boundary so
tests and Phase 1–6 development run deterministically on FakeLLMAdapter while
production swaps in an approved zero-retention provider via DEV-06 policy.
"""

from typing import Optional, Protocol, runtime_checkable

from app.modules.candidate_ranking.schemas import (
    CandidateEvaluation,
    EvaluationGenerateRequest,
)


class EvaluationLLMError(RuntimeError):
    """Base error raised when structured evaluation generation fails."""


class EvaluationLLMTimeoutError(EvaluationLLMError):
    """Raised when structured LLM inference breaches its configured timeout SLA."""


class EvaluationLLMSchemaError(EvaluationLLMError):
    """Raised when LLM output fails strict JSON/Pydantic schema validation."""


@runtime_checkable
class EvaluationLLMPort(Protocol):
    """Port for generating schema-valid, CV-grounded CandidateEvaluation scorecards."""

    @property
    def provider_name(self) -> str:
        """Identifier for the backing LLM provider (e.g., 'fake', 'gemini')."""
        ...

    @property
    def model_version(self) -> str:
        """Exact model version string recorded for evaluation reproducibility."""
        ...

    def generate_evaluation(
        self,
        request: EvaluationGenerateRequest,
        *,
        prompt_template_version: str = "1.0.0",
        prompt_hash: Optional[str] = None,
        temperature: float = 0.0,
        timeout_seconds: float = 15.0,
    ) -> CandidateEvaluation:
        """Synthesize a grounded CandidateEvaluation for the given request.

        Implementations MUST:
        - Honor `request.tenant_policy.blind_mode_enabled` and academic anonymization.
        - Ground strengths and dimension scores in `request.match_result.evidence_items_json`.
        - Raise `EvaluationLLMTimeoutError` on SLA timeout or `EvaluationLLMSchemaError`
          on malformed output so callers can execute retry-once -> RULE_FALLBACK.
        """
        ...
