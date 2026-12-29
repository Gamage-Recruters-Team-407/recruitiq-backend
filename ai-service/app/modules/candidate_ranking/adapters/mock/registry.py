"""Mock adapter bundle factory and `EVAL_ADAPTER_MODE` resolution helper.

Wires all DEV-16 mock adapters (DEV-15, DEV-17, DEV-06, DEV-14, DEV-21, DEV-09,
and FakeLLMAdapter) onto the shared deterministic 90-candidate fixture dataset.
"""

from collections.abc import Iterable
from dataclasses import dataclass
from enum import Enum
import os
from pathlib import Path
import sys
from typing import Any, Optional

from app.modules.candidate_ranking.schemas import ParsedCVSummary

from .dev06_mock import MockPolicyRegistryAdapter
from .dev14_mock import MockPipelineStageAdapter
from .dev15_mock import MockSemanticMatchAdapter
from .dev17_mock import MockSkillGapAdapter
from .dev21_mock import MockPanelScorecardAdapter
from .fake_llm import FakeLLMAdapter, FakeLLMMode


class AdapterMode(str, Enum):
    """Supported adapter wiring modes controlled via `EVAL_ADAPTER_MODE`."""

    MOCK = "mock"
    LIVE = "live"


def get_eval_adapter_mode(override: Optional[str] = None) -> AdapterMode:
    """Resolve `EVAL_ADAPTER_MODE` environment variable (defaults to 'mock')."""
    raw = (
        override
        if override is not None
        else os.environ.get("EVAL_ADAPTER_MODE", AdapterMode.MOCK.value)
    )
    normalized = raw.strip().lower()
    if normalized == AdapterMode.MOCK.value:
        return AdapterMode.MOCK
    if normalized == AdapterMode.LIVE.value:
        return AdapterMode.LIVE
    raise ValueError(
        f"Invalid EVAL_ADAPTER_MODE='{raw}'. Expected 'mock' or 'live'."
    )


class MockCVSnapshotAdapter:
    """In-memory tenant-scoped mock implementation of `CVSnapshotSource` (DEV-09)."""

    def __init__(
        self,
        snapshots: Iterable[ParsedCVSummary],
        application_to_snapshot: Optional[dict[tuple[str, str], str]] = None,
        job_application_map: Optional[dict[tuple[str, str], list[str]]] = None,
    ) -> None:
        self._by_id: dict[tuple[str, str], ParsedCVSummary] = {
            (snap.tenant_id, snap.cv_snapshot_id): snap for snap in snapshots
        }
        self._app_to_snap: dict[tuple[str, str], str] = dict(
            application_to_snapshot or {}
        )
        self._job_app_map: dict[tuple[str, str], list[str]] = {
            key: list(app_ids) for key, app_ids in (job_application_map or {}).items()
        }

    def get_cv_snapshot(
        self,
        tenant_id: str,
        cv_snapshot_id: str,
    ) -> Optional[ParsedCVSummary]:
        record = self._by_id.get((tenant_id, cv_snapshot_id))
        return record.model_copy(deep=True) if record is not None else None

    def get_cv_snapshot_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[ParsedCVSummary]:
        snap_id = self._app_to_snap.get((tenant_id, application_id))
        if snap_id is None:
            return None
        return self.get_cv_snapshot(tenant_id, snap_id)

    def list_cv_snapshots_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> dict[str, ParsedCVSummary]:
        result: dict[str, ParsedCVSummary] = {}
        for app_id in self._job_app_map.get((tenant_id, job_id), []):
            snap = self.get_cv_snapshot_by_application(tenant_id, app_id)
            if snap is not None:
                result[app_id] = snap
        return result


@dataclass
class MockAdapterBundle:
    """Complete set of Phase-1 mock adapters bound to a shared fixture dataset."""

    semantic_match: MockSemanticMatchAdapter
    skill_gap: MockSkillGapAdapter
    policy_registry: MockPolicyRegistryAdapter
    pipeline_stage: MockPipelineStageAdapter
    panel_scorecard: MockPanelScorecardAdapter
    cv_snapshot: MockCVSnapshotAdapter
    llm: FakeLLMAdapter
    dataset: Optional[Any] = None

    @classmethod
    def from_dataset(
        cls,
        dataset: Any,
        *,
        llm_mode: FakeLLMMode = "normal",
    ) -> "MockAdapterBundle":
        """Build a fully wired `MockAdapterBundle` from a `FixtureDataset`."""
        matches = [rec.semantic_match for rec in dataset.candidates]
        gaps = [rec.skill_gap for rec in dataset.candidates]
        stages = [rec.stage_context for rec in dataset.candidates]
        panels = [
            rec.panel_scorecard
            for rec in dataset.candidates
            if rec.panel_scorecard is not None
        ]
        snapshots = [rec.parsed_cv for rec in dataset.candidates]

        app_to_snap: dict[tuple[str, str], str] = {}
        job_app_map: dict[tuple[str, str], list[str]] = {}
        for rec in dataset.candidates:
            app_to_snap[(rec.tenant_id, rec.application_id)] = rec.parsed_cv.cv_snapshot_id
            job_app_map.setdefault((rec.tenant_id, rec.job_id), []).append(
                rec.application_id
            )

        return cls(
            semantic_match=MockSemanticMatchAdapter(matches),
            skill_gap=MockSkillGapAdapter(gaps),
            policy_registry=MockPolicyRegistryAdapter(policies=dataset.tenant_policies),
            pipeline_stage=MockPipelineStageAdapter(stages),
            panel_scorecard=MockPanelScorecardAdapter(
                panels, job_application_map=job_app_map
            ),
            cv_snapshot=MockCVSnapshotAdapter(
                snapshots,
                application_to_snapshot=app_to_snap,
                job_application_map=job_app_map,
            ),
            llm=FakeLLMAdapter(mode=llm_mode),
            dataset=dataset,
        )

    @classmethod
    def from_default_fixtures(
        cls,
        *,
        seed: Optional[int] = None,
        llm_mode: FakeLLMMode = "normal",
    ) -> "MockAdapterBundle":
        """Load the cached 90-candidate synthetic fixture dataset and wire all mocks."""
        ai_service_root = Path(__file__).resolve().parents[5]
        if str(ai_service_root) not in sys.path:
            sys.path.insert(0, str(ai_service_root))

        from tests.fixtures.dataset import get_fixture_dataset
        from tests.fixtures.generator import DEFAULT_SEED

        resolved_seed = DEFAULT_SEED if seed is None else seed
        dataset = get_fixture_dataset(seed=resolved_seed)
        return cls.from_dataset(dataset, llm_mode=llm_mode)


def build_adapter_bundle(
    *,
    mode: Optional[str] = None,
    llm_mode: FakeLLMMode = "normal",
) -> MockAdapterBundle:
    """Factory selecting mock vs. live adapters based on `EVAL_ADAPTER_MODE`."""
    resolved = get_eval_adapter_mode(override=mode)
    if resolved == AdapterMode.MOCK:
        return MockAdapterBundle.from_default_fixtures(llm_mode=llm_mode)
    raise NotImplementedError(
        "EVAL_ADAPTER_MODE='live' HTTP/LLM adapters are scheduled for Phase 7. "
        "Use EVAL_ADAPTER_MODE='mock' for Phase 1–6 development and testing."
    )
