"""Mock adapter for DEV-15 SemanticMatchSource (SRS §11.6).

Returns SRS-shaped `SemanticMatchResult` records with strict multi-tenant
isolation: any request whose `tenant_id` does not match the owning tenant
receives `None` or an empty list.
"""

from collections.abc import Iterable
from typing import Optional

from app.modules.candidate_ranking.schemas import SemanticMatchResult


class MockSemanticMatchAdapter:
    """In-memory tenant-scoped mock implementation of `SemanticMatchSource`."""

    def __init__(self, matches: Iterable[SemanticMatchResult]) -> None:
        self._by_application: dict[tuple[str, str], SemanticMatchResult] = {}
        self._by_id: dict[tuple[str, str], SemanticMatchResult] = {}
        self._by_job: dict[tuple[str, str], list[SemanticMatchResult]] = {}

        for match in matches:
            self._by_application[(match.tenant_id, match.application_id)] = match
            self._by_id[(match.tenant_id, match.match_id)] = match
            self._by_job.setdefault((match.tenant_id, match.job_id), []).append(match)

        for job_matches in self._by_job.values():
            job_matches.sort(key=lambda item: item.application_id)

    def get_match_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[SemanticMatchResult]:
        record = self._by_application.get((tenant_id, application_id))
        return record.model_copy(deep=True) if record is not None else None

    def get_match_by_id(
        self,
        tenant_id: str,
        match_id: str,
    ) -> Optional[SemanticMatchResult]:
        record = self._by_id.get((tenant_id, match_id))
        return record.model_copy(deep=True) if record is not None else None

    def list_matches_for_job(
        self,
        tenant_id: str,
        job_id: str,
        requirement_version: Optional[int] = None,
    ) -> list[SemanticMatchResult]:
        records = self._by_job.get((tenant_id, job_id), [])
        if requirement_version is not None:
            records = [
                rec for rec in records if rec.requirement_version == requirement_version
            ]
        return [rec.model_copy(deep=True) for rec in records]
