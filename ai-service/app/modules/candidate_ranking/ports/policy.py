"""Policy & Model Registry port interface for DEV-06 governance integration.

Provides tenant-scoped configuration for blind screening mode, strict academic
anonymization, confidence alert thresholds, rubric score scale, model registry
entries, and Super Admin per-feature AI kill-switches (SRS §29.10).
"""

from typing import Optional, Protocol, runtime_checkable

from app.modules.candidate_ranking.schemas import (
    ModelRegistryConfig,
    TenantPolicyConfig,
)


@runtime_checkable
class PolicyRegistryPort(Protocol):
    """Port for reading DEV-06 tenant governance policy & model registry config."""

    def get_tenant_policy(self, tenant_id: str) -> Optional[TenantPolicyConfig]:
        """Return the active TenantPolicyConfig for tenant_id, or None if unknown."""
        ...

    def get_model_registry(self, tenant_id: str) -> Optional[ModelRegistryConfig]:
        """Return the ModelRegistryConfig effective for tenant_id, or None if unknown."""
        ...

    def is_kill_switch_active(self, tenant_id: str) -> bool:
        """Return True if the AI evaluation kill-switch is active for tenant_id.

        Fails closed (returns True) when tenant policy or model registry is missing.
        """
        ...

    def is_blind_mode_enabled(
        self,
        tenant_id: str,
        job_id: Optional[str] = None,
    ) -> bool:
        """Return True when blind screening mode applies to the tenant or job."""
        ...
