"""SRS-shaped mock adapters for DEV-16 upstream dependencies and LLM inference."""

from .dev06_mock import (
    MockPolicyRegistryAdapter,
    build_default_model_registry,
    default_tenant_policies,
)
from .dev14_mock import MockPipelineStageAdapter
from .dev15_mock import MockSemanticMatchAdapter
from .dev17_mock import MockSkillGapAdapter
from .dev21_mock import MockPanelScorecardAdapter
from .fake_llm import FakeLLMAdapter, FakeLLMMode
from .registry import (
    AdapterMode,
    MockAdapterBundle,
    MockCVSnapshotAdapter,
    build_adapter_bundle,
    get_eval_adapter_mode,
)

__all__ = [
    "AdapterMode",
    "FakeLLMAdapter",
    "FakeLLMMode",
    "MockAdapterBundle",
    "MockCVSnapshotAdapter",
    "MockPanelScorecardAdapter",
    "MockPipelineStageAdapter",
    "MockPolicyRegistryAdapter",
    "MockSemanticMatchAdapter",
    "MockSkillGapAdapter",
    "build_adapter_bundle",
    "build_default_model_registry",
    "default_tenant_policies",
    "get_eval_adapter_mode",
]
