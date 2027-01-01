"""DEV-16 LLM Adapter Factory governed by `LLM_PROVIDER` and DEV-06 Policy (Decision B10).

Defaults strictly to `FakeLLMAdapter` unless:
1. `LLM_PROVIDER=gemini` (or `provider="gemini"`), AND
2. `tenant_policy.model_registry.zero_retention_approved is True`, AND
3. `GEMINI_API_KEY` (or `AI_API_KEY`) is configured.
"""

from __future__ import annotations

import os
from typing import Optional

from app.modules.candidate_ranking.adapters.mock.fake_llm import (
    FakeLLMAdapter,
    FakeLLMMode,
)
from app.modules.candidate_ranking.ports.llm import (
    EvaluationLLMError,
    EvaluationLLMPort,
)
from app.modules.candidate_ranking.schemas import TenantPolicyConfig

from .gemini_adapter import (
    DEFAULT_GEMINI_MODEL,
    SUPPORTED_GEMINI_MODELS,
    GeminiLLMAdapter,
)

SUPPORTED_LLM_PROVIDERS: frozenset[str] = frozenset({"fake", "gemini"})


def resolve_llm_adapter(
    *,
    provider: Optional[str] = None,
    tenant_policy: Optional[TenantPolicyConfig] = None,
    fallback_to_fake: bool = True,
    fake_mode: FakeLLMMode = "normal",
) -> EvaluationLLMPort:
    """Resolve the active `EvaluationLLMPort` honoring Decision B10 & DEV-06 governance."""
    raw_provider = (
        provider if provider is not None else os.getenv("LLM_PROVIDER", "fake")
    )
    normalized = raw_provider.strip().lower() or "fake"

    if normalized not in SUPPORTED_LLM_PROVIDERS:
        raise ValueError(
            f"Unsupported LLM_PROVIDER={raw_provider!r}. "
            f"Expected one of {sorted(SUPPORTED_LLM_PROVIDERS)}."
        )

    if normalized == "fake":
        return FakeLLMAdapter(mode=fake_mode)

    # Live Gemini provider requires explicit DEV-06 zero-retention approval + API key.
    registry = tenant_policy.model_registry if tenant_policy is not None else None
    zero_retention_ok = bool(registry is not None and registry.zero_retention_approved)
    api_key = (
        os.getenv("GEMINI_API_KEY", "").strip()
        or os.getenv("AI_API_KEY", "").strip()
    )

    if not zero_retention_ok:
        if fallback_to_fake:
            return FakeLLMAdapter(mode=fake_mode)
        raise EvaluationLLMError(
            "Live LLM provider 'gemini' refused: DEV-06 tenant policy does not have "
            "model_registry.zero_retention_approved=True."
        )

    if not api_key:
        if fallback_to_fake:
            return FakeLLMAdapter(mode=fake_mode)
        raise EvaluationLLMError(
            "Live LLM provider 'gemini' refused: GEMINI_API_KEY is not configured."
        )

    requested_model = (
        registry.llm_model_version.strip()
        if registry is not None and registry.llm_model_version
        else DEFAULT_GEMINI_MODEL
    )
    model_name = (
        requested_model
        if requested_model in SUPPORTED_GEMINI_MODELS
        else DEFAULT_GEMINI_MODEL
    )
    reranker_version = (
        registry.reranker_model_version
        if registry is not None and registry.reranker_model_version
        else "BAAI/bge-reranker-v2-m3"
    )
    return GeminiLLMAdapter(
        api_key=api_key,
        model_name=model_name,
        reranker_version=reranker_version,
        allow_live_network=True,
    )
