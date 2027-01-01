"""Adapter packages for DEV-16 Candidate Ranking & Evaluation.

Provides:
- `adapters.mock`: deterministic SRS-shaped mock adapters & `FakeLLMAdapter`.
- `adapters.llm`: `GeminiLLMAdapter` and `resolve_llm_adapter` factory (Decision B10).
"""

from .llm import (
    DEFAULT_GEMINI_MODEL,
    SUPPORTED_GEMINI_MODELS,
    SUPPORTED_LLM_PROVIDERS,
    GeminiLLMAdapter,
    resolve_llm_adapter,
)
from .mock import (
    AdapterMode,
    FakeLLMAdapter,
    MockAdapterBundle,
    MockCVSnapshotAdapter,
    MockPanelScorecardAdapter,
    MockPipelineStageAdapter,
    MockPolicyRegistryAdapter,
    MockSemanticMatchAdapter,
    MockSkillGapAdapter,
    build_adapter_bundle,
    get_eval_adapter_mode,
)

__all__ = [
    "AdapterMode",
    "DEFAULT_GEMINI_MODEL",
    "FakeLLMAdapter",
    "GeminiLLMAdapter",
    "MockAdapterBundle",
    "MockCVSnapshotAdapter",
    "MockPanelScorecardAdapter",
    "MockPipelineStageAdapter",
    "MockPolicyRegistryAdapter",
    "MockSemanticMatchAdapter",
    "MockSkillGapAdapter",
    "SUPPORTED_GEMINI_MODELS",
    "SUPPORTED_LLM_PROVIDERS",
    "build_adapter_bundle",
    "get_eval_adapter_mode",
    "resolve_llm_adapter",
]
