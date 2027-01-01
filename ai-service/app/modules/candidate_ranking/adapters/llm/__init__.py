"""LLM provider adapters and factory for DEV-16 evaluation synthesis.

Defaults to deterministic `FakeLLMAdapter` (Decision B10) until an external
provider is explicitly enabled via `LLM_PROVIDER=gemini`, approved for
zero-retention in DEV-06 `ModelRegistryConfig`, and configured with credentials.
"""

from .factory import SUPPORTED_LLM_PROVIDERS, resolve_llm_adapter
from .gemini_adapter import (
    DEFAULT_GEMINI_MODEL,
    SUPPORTED_GEMINI_MODELS,
    GeminiLLMAdapter,
)

__all__ = [
    "DEFAULT_GEMINI_MODEL",
    "SUPPORTED_GEMINI_MODELS",
    "SUPPORTED_LLM_PROVIDERS",
    "GeminiLLMAdapter",
    "resolve_llm_adapter",
]
