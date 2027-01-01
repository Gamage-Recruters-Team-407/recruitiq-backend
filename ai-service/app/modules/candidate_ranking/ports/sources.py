"""Upstream read-only data source port interfaces for DEV-16.

ARCHITECTURAL INVARIANTS:
- Every lookup method REQUIRES `tenant_id` for strict multi-tenant isolation.
  Implementations MUST return None / empty collection when `tenant_id` does not match
  the owning tenant (never raise cross-tenant data leakage).
- DEV-16 holds NO write ports for hiring dispositions (Hire/Reject) per BR-001.
"""

from typing import Optional, Protocol, runtime_checkable

from app.modules.candidate_ranking.schemas import (
    ActorRole,
    ApplicationStageContext,
    PanelScorecardSummary,
    ParsedCVSummary,
    SemanticMatchResult,
    SkillGapReport,
)


@runtime_checkable
class SemanticMatchSource(Protocol):
    """Port for reading DEV-15 SemanticMatchResult records (SRS §11.6)."""

    def get_match_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[SemanticMatchResult]:
        """Return the latest semantic match for a tenant-scoped application, or None."""
        ...

    def get_match_by_id(
        self,
        tenant_id: str,
        match_id: str,
    ) -> Optional[SemanticMatchResult]:
        """Return a semantic match by match_id if owned by tenant_id, else None."""
        ...

    def list_matches_for_job(
        self,
        tenant_id: str,
        job_id: str,
        requirement_version: Optional[int] = None,
    ) -> list[SemanticMatchResult]:
        """Return all semantic match records for a tenant-scoped job requisition."""
        ...


@runtime_checkable
class SkillGapSource(Protocol):
    """Port for reading DEV-17 SkillGapReport diagnostics (SRS §13.5)."""

    def get_gap_report_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[SkillGapReport]:
        """Return the latest skill gap report for a tenant-scoped application, or None."""
        ...

    def get_gap_report_by_id(
        self,
        tenant_id: str,
        gap_report_id: str,
    ) -> Optional[SkillGapReport]:
        """Return a skill gap report by gap_report_id if owned by tenant_id, else None."""
        ...

    def list_gap_reports_for_job(
        self,
        tenant_id: str,
        job_id: str,
        requirement_version: Optional[int] = None,
    ) -> list[SkillGapReport]:
        """Return all skill gap reports for a tenant-scoped job requisition."""
        ...


@runtime_checkable
class PipelineStageSource(Protocol):
    """Port for reading DEV-14 pipeline stage, finality lock, and reviewer assignments."""

    def get_stage_context(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[ApplicationStageContext]:
        """Return pipeline stage & assignment context for a tenant-scoped application."""
        ...

    def list_stage_contexts_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> list[ApplicationStageContext]:
        """Return stage contexts for all applications in a tenant-scoped job."""
        ...

    def is_user_assigned(
        self,
        tenant_id: str,
        application_id: str,
        user_id: str,
        role: ActorRole,
    ) -> bool:
        """Verify whether a Recruiter, Hiring Manager, or Interviewer is assigned."""
        ...


@runtime_checkable
class PanelScorecardSource(Protocol):
    """Port for reading DEV-21 aggregated human interview panel scorecards (FR-EVL-008)."""

    def get_panel_summary(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[PanelScorecardSummary]:
        """Return aggregated human panel scores (1.00–5.00), or None if not yet interviewed."""
        ...

    def list_panel_summaries_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> dict[str, PanelScorecardSummary]:
        """Return a map of application_id -> PanelScorecardSummary for interviewed candidates."""
        ...


@runtime_checkable
class CVSnapshotSource(Protocol):
    """Port for reading DEV-09 / MOD-002 immutable parsed CV snapshots."""

    def get_cv_snapshot(
        self,
        tenant_id: str,
        cv_snapshot_id: str,
    ) -> Optional[ParsedCVSummary]:
        """Return an immutable parsed CV snapshot by id if owned by tenant_id, else None."""
        ...

    def get_cv_snapshot_by_application(
        self,
        tenant_id: str,
        application_id: str,
    ) -> Optional[ParsedCVSummary]:
        """Return the parsed CV snapshot attached to a tenant-scoped application, or None."""
        ...

    def list_cv_snapshots_for_job(
        self,
        tenant_id: str,
        job_id: str,
    ) -> dict[str, ParsedCVSummary]:
        """Return a map of application_id -> ParsedCVSummary for a tenant-scoped job."""
        ...
