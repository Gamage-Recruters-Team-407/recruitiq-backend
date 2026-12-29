"""Mock adapter for DEV-14 PipelineStageSource.

Returns tenant-scoped pipeline stage, finalized/locked decision state, and
assigned Recruiter / Hiring Manager / Interviewer IDs.
"""

from collections.abc import Iterable
from typing import Optional

from app.modules.candidate_ranking.schemas import (
    ActorRole,
    ApplicationStageContext,
)


class MockPipelineStageAdapter:
    """In-memory tenant-scoped mock implementation of `PipelineStageSource`."""

    def __init__(self, stage_contexts: Iterable[ApplicationStageContext]) -> None:
        self._by_application: dict[tuple[str, str], ApplicationStageContext] = {}
        self._by_job: dict[tuple[str, str], list[ApplicationStageContext]] = {}

        for ctx in stage_contexts:
            self._by_application[(ctx.tenant_id, ctx.application_id)] = ctx
            self._by_job.setdefault((ctx.tenant_id, ctx.job_id), []).append(ctx)

        for contexts in self._by_job.values():
            contexts.sort(key=lambda item: item.application_id)

    def get_stage_context(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[ApplicationStageContext]:
        record = self._by_application.get((tenant_id, application_id))
        return record.model_copy(deep=True) if record is not None else None

    def list_stage_contexts_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> list[ApplicationStageContext]:
        records = self._by_job.get((tenant_id, job_id), [])
        return [rec.model_copy(deep=True) for rec in records]

    def is_user_assigned(
        self,
        tenant_id: str,
        application_id: str,
        user_id: str,
        role: ActorRole,
    ) -> bool:
        ctx = self._by_application.get((tenant_id, application_id))
        if ctx is None:
            return False
        if role == ActorRole.RECRUITER:
            return user_id in ctx.assigned_recruiter_ids
        if role == ActorRole.HIRING_MANAGER:
            return user_id in ctx.assigned_hiring_manager_ids
        if role == ActorRole.INTERVIEWER:
            return user_id in ctx.assigned_interviewer_ids
        return False

    def is_application_locked(self, tenant_id: str, application_id: str) -> bool:
        """Return True if the application has reached a finalized hiring decision."""
        ctx = self._by_application.get((tenant_id, application_id))
        return bool(ctx.is_final_decision) if ctx is not None else False
