"""Adapter packages for DEV-16 Candidate Ranking & Evaluation.

Phase 1 provides deterministic SRS-shaped mock adapters (`adapters.mock`).
Phase 7 adds live HTTP & approved LLM provider adapters behind `EVAL_ADAPTER_MODE`.
"""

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
    "FakeLLMAdapter",
    "MockAdapterBundle",
    "MockCVSnapshotAdapter",
    "MockPanelScorecardAdapter",
    "MockPipelineStageAdapter",
    "MockPolicyRegistryAdapter",
    "MockSemanticMatchAdapter",
    "MockSkillGapAdapter",
    "build_adapter_bundle",
    "get_eval_adapter_mode",
]
