"""Mock adapter for DEV-06 PolicyRegistryPort.

Supports:
- Default tenant policy (`tenant-acme-001`)
- Blind-mode + strict academic anonymization tenant (`tenant-medcore-002`)
- Strict academic offer-stage unmasking tenant (`tenant-blind-strict-003`)
- Per-job blind mode overrides and runtime kill-switch toggling for tests
"""

from decimal import Decimal
from typing import Optional

from app.modules.candidate_ranking.schemas import (
    ModelRegistryConfig,
    ScoreScale,
    TenantPolicyConfig,
)


def build_default_model_registry(
    *,
    kill_switch_active: bool = False,
    llm_provider: str = "fake",
    llm_model_version: str = "fake-eval-llm-v1.0",
) -> ModelRegistryConfig:
    """Create the default Phase-1 DEV-06 model registry configuration."""
    return ModelRegistryConfig(
        llm_provider=llm_provider,
        llm_model_version=llm_model_version,
        reranker_model_version="BAAI/bge-reranker-v2-m3",
        prompt_template_version="1.0.0",
        kill_switch_active=kill_switch_active,
        ranking_enabled=True,
        evaluation_enabled=not kill_switch_active,
        zero_retention_approved=True,
    )


def default_tenant_policies() -> dict[str, TenantPolicyConfig]:
    """Return canonical Phase-1 mock tenant policies keyed by tenant_id."""
    return {
        "tenant-acme-001": TenantPolicyConfig(
            tenant_id="tenant-acme-001",
            policy_version="1.0.0",
            blind_mode_enabled=False,
            blind_policy_version=None,
            unmask_stage="INTERVIEW",
            strict_academic_anonymization=False,
            confidence_alert_threshold=Decimal("0.700"),
            dimension_score_scale=ScoreScale.ZERO_TO_100,
            mandatory_penalty_cap_enabled=True,
            mandatory_penalty_cap_score=Decimal("69.00"),
            interview_questions_enabled=True,
            hiring_manager_override_allowed=True,
            model_registry=build_default_model_registry(),
        ),
        "tenant-medcore-002": TenantPolicyConfig(
            tenant_id="tenant-medcore-002",
            policy_version="1.0.0",
            blind_mode_enabled=True,
            blind_policy_version="blind-policy-v1.0",
            unmask_stage="INTERVIEW",
            strict_academic_anonymization=True,
            confidence_alert_threshold=Decimal("0.700"),
            dimension_score_scale=ScoreScale.ZERO_TO_100,
            mandatory_penalty_cap_enabled=True,
            mandatory_penalty_cap_score=Decimal("69.00"),
            interview_questions_enabled=True,
            hiring_manager_override_allowed=True,
            model_registry=build_default_model_registry(),
        ),
        "tenant-blind-strict-003": TenantPolicyConfig(
            tenant_id="tenant-blind-strict-003",
            policy_version="1.0.0",
            blind_mode_enabled=True,
            blind_policy_version="blind-policy-strict-v1.0",
            unmask_stage="OFFER",
            strict_academic_anonymization=True,
            confidence_alert_threshold=Decimal("0.750"),
            dimension_score_scale=ScoreScale.ONE_TO_FIVE,
            mandatory_penalty_cap_enabled=True,
            mandatory_penalty_cap_score=Decimal("69.00"),
            interview_questions_enabled=True,
            hiring_manager_override_allowed=False,
            model_registry=build_default_model_registry(),
        ),
    }


class MockPolicyRegistryAdapter:
    """In-memory tenant-scoped mock implementation of `PolicyRegistryPort`."""

    def __init__(
        self,
        policies: Optional[dict[str, TenantPolicyConfig]] = None,
        job_blind_overrides: Optional[dict[tuple[str, str], bool]] = None,
    ) -> None:
        source = policies if policies is not None else default_tenant_policies()
        self._policies: dict[str, TenantPolicyConfig] = {
            tenant_id: policy.model_copy(deep=True)
            for tenant_id, policy in source.items()
        }
        self._job_blind_overrides: dict[tuple[str, str], bool] = dict(
            job_blind_overrides or {}
        )

    def get_tenant_policy(self, tenant_id: str) -> Optional[TenantPolicyConfig]:
        policy = self._policies.get(tenant_id)
        return policy.model_copy(deep=True) if policy is not None else None

    def get_model_registry(self, tenant_id: str) -> Optional[ModelRegistryConfig]:
        policy = self._policies.get(tenant_id)
        if policy is None or policy.model_registry is None:
            return None
        return policy.model_registry.model_copy(deep=True)

    def is_kill_switch_active(self, tenant_id: str) -> bool:
        policy = self._policies.get(tenant_id)
        if policy is None or policy.model_registry is None:
            # Fail closed when tenant governance policy is absent.
            return True
        return (
            policy.model_registry.kill_switch_active
            or not policy.model_registry.evaluation_enabled
        )

    def is_blind_mode_enabled(
        self,
        tenant_id: str,
        job_id: Optional[str] = None,
    ) -> bool:
        policy = self._policies.get(tenant_id)
        if policy is None:
            return False
        if job_id is not None and (tenant_id, job_id) in self._job_blind_overrides:
            return self._job_blind_overrides[(tenant_id, job_id)]
        return policy.blind_mode_enabled

    def set_kill_switch(self, tenant_id: str, active: bool) -> None:
        """Toggle the Super Admin AI evaluation kill-switch for a tenant in tests."""
        policy = self._policies.get(tenant_id)
        if policy is None:
            raise KeyError(f"Unknown tenant_id '{tenant_id}' in MockPolicyRegistryAdapter.")
        registry = policy.model_registry or build_default_model_registry()
        updated_registry = registry.model_copy(
            update={
                "kill_switch_active": active,
                "evaluation_enabled": not active,
            }
        )
        self._policies[tenant_id] = policy.model_copy(
            update={"model_registry": updated_registry}
        )

    def set_blind_mode(
        self,
        tenant_id: str,
        enabled: bool,
        *,
        strict_academic_anonymization: Optional[bool] = None,
        blind_policy_version: Optional[str] = None,
        job_id: Optional[str] = None,
    ) -> None:
        """Toggle blind screening mode at tenant or job granularity for tests."""
        policy = self._policies.get(tenant_id)
        if policy is None:
            raise KeyError(f"Unknown tenant_id '{tenant_id}' in MockPolicyRegistryAdapter.")
        if job_id is not None:
            self._job_blind_overrides[(tenant_id, job_id)] = enabled
            return
        updates: dict[str, object] = {
            "blind_mode_enabled": enabled,
            "blind_policy_version": (
                blind_policy_version
                if blind_policy_version is not None
                else ("blind-policy-v1.0" if enabled else None)
            ),
        }
        if strict_academic_anonymization is not None:
            updates["strict_academic_anonymization"] = strict_academic_anonymization
        self._policies[tenant_id] = policy.model_copy(update=updates)

    def upsert_policy(self, policy: TenantPolicyConfig) -> None:
        """Register or replace a tenant policy for custom test scenarios."""
        self._policies[policy.tenant_id] = policy.model_copy(deep=True)
