"""Mock adapter for DEV-21 PanelScorecardSource (SRS FR-EVL-008).

Returns aggregated human interview panel scorecards (1.00–5.00 scale) with strict
tenant scoping, or `None` when a candidate has not yet been interviewed.
"""

from collections.abc import Iterable
from typing import Optional

from app.modules.candidate_ranking.schemas import PanelScorecardSummary


class MockPanelScorecardAdapter:
    """In-memory tenant-scoped mock implementation of `PanelScorecardSource`."""

    def __init__(
        self,
        summaries: Iterable[PanelScorecardSummary],
        job_application_map: Optional[dict[tuple[str, str], list[str]]] = None,
    ) -> None:
        self._by_application: dict[tuple[str, str], PanelScorecardSummary] = {}
        for summary in summaries:
            self._by_application[(summary.tenant_id, summary.application_id)] = summary

        self._job_application_map: dict[tuple[str, str], list[str]] = {
            key: list(app_ids) for key, app_ids in (job_application_map or {}).items()
        }

    def get_panel_summary(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[PanelScorecardSummary]:
        record = self._by_application.get((tenant_id, application_id))
        if record is None or record.completed_interviews_count == 0:
            return None
        return record.model_copy(deep=True)

    def list_panel_summaries_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> dict[str, PanelScorecardSummary]:
        app_ids = self._job_application_map.get((tenant_id, job_id), [])
        result: dict[str, PanelScorecardSummary] = {}
        for app_id in app_ids:
            record = self.get_panel_summary(tenant_id, app_id)
            if record is not None:
                result[app_id] = record
        return result
