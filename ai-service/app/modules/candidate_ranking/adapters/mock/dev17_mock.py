"""Mock adapter for DEV-17 SkillGapSource (SRS §13.5).

Returns SRS-shaped `SkillGapReport` diagnostics with strict multi-tenant
isolation: cross-tenant lookups always return `None` or an empty list.
"""

from collections.abc import Iterable
from typing import Optional

from app.modules.candidate_ranking.schemas import SkillGapReport


class MockSkillGapAdapter:
    """In-memory tenant-scoped mock implementation of `SkillGapSource`."""

    def __init__(self, reports: Iterable[SkillGapReport]) -> None:
        self._by_application: dict[tuple[str, str], SkillGapReport] = {}
        self._by_id: dict[tuple[str, str], SkillGapReport] = {}
        self._by_job: dict[tuple[str, str], list[SkillGapReport]] = {}

        for report in reports:
            if report.application_id is not None:
                self._by_application[(report.tenant_id, report.application_id)] = report
            self._by_id[(report.tenant_id, report.gap_report_id)] = report
            self._by_job.setdefault((report.tenant_id, report.job_id), []).append(report)

        for job_reports in self._by_job.values():
            job_reports.sort(key=lambda item: item.application_id or item.gap_report_id)

    def get_gap_report_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[SkillGapReport]:
        record = self._by_application.get((tenant_id, application_id))
        return record.model_copy(deep=True) if record is not None else None

    def get_gap_report_by_id(
        self,
        tenant_id: str,
        gap_report_id: str,
    ) -> Optional[SkillGapReport]:
        record = self._by_id.get((tenant_id, gap_report_id))
        return record.model_copy(deep=True) if record is not None else None

    def list_gap_reports_for_job(
        self,
        tenant_id: str,
        job_id: str,
        requirement_version: Optional[int] = None,
    ) -> list[SkillGapReport]:
        records = self._by_job.get((tenant_id, job_id), [])
        if requirement_version is not None:
            records = [
                rec for rec in records if rec.requirement_version == requirement_version
            ]
        return [rec.model_copy(deep=True) for rec in records]
