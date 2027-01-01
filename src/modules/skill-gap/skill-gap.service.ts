import { createHash, randomUUID } from 'node:crypto';
import type {
  SkillGapAnalysisRequest,
  SkillGapAnalysisResponse,
  SkillGapAuthContext,
  SkillGapCorrectionInput,
  SkillGapJobContext,
  SkillGapProviders,
  SkillGapReport,
  SkillGapVisibilityPolicy,
  SkillGapRole,
  SkillGapVerifiedIdentity,
} from './skill-gap.types';
import type {
  SkillGapReportRecord,
  SkillGapStoredCorrection,
} from './skill-gap.model';
import { SkillGapReportRepository } from './skill-gap.repository';
import type { SkillGapAnalyzer } from './skill-gap.ai-client';
import { SkillGapAiClient, SkillGapAiClientError } from './skill-gap.ai-client';
import {
  buildMatchCompletionIdempotencyKey,
  type MatchCompletedEvent,
} from './skill-gap.events';
import {
  skillGapAiConfigurationSchema,
  skillGapAnalysisRequestSchema,
  skillGapAnalysisResponseSchema,
  skillGapVisibilityPolicySchema,
} from './skill-gap.validation';

export class SkillGapServiceError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SkillGapServiceError';
  }
}

export interface SkillGapReportProcessingInput {
  tenantId: string;
  candidateId: string;
  jobId: string;
  applicationId: string | null;
  idempotencyKey?: string;
}

export interface SkillGapReportExport {
  report: SkillGapReport;
  audience: 'CANDIDATE' | 'STAFF';
  blindScreening: boolean;
}

export class SkillGapService {
  constructor(
    private readonly providers: SkillGapProviders,
    private readonly repository = new SkillGapReportRepository(),
    private readonly analyzer: SkillGapAnalyzer = new SkillGapAiClient(),
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async resolveContext(identity: SkillGapVerifiedIdentity): Promise<SkillGapAuthContext> {
    const resolved = await this.providers.authContext.getContext(identity);
    if (
      resolved.userId !== identity.userId ||
      resolved.role !== identity.role ||
      (identity.tenantId !== null && resolved.tenantId !== identity.tenantId)
    ) {
      throw new SkillGapServiceError(
        403,
        'FORBIDDEN',
        'Authorization context does not match the authenticated user',
      );
    }

    return {
      ...resolved,
      userId: identity.userId,
      role: identity.role,
    };
  }

  async runPreApplicationCheck(
    actor: SkillGapAuthContext,
    jobId: string,
  ): Promise<SkillGapAnalysisResponse> {
    if (actor.role !== 'CANDIDATE' || !actor.candidateId) {
      throw new SkillGapServiceError(
        403,
        'FORBIDDEN',
        'Only a candidate can run a pre-application check',
      );
    }

    const job = await this.getJobContext(jobId);
    if (!job.isPublished || !job.isOpen) {
      throw new SkillGapServiceError(
        404,
        'JOB_NOT_AVAILABLE',
        'Job is not available for a pre-application check',
      );
    }

    const request = await this.buildAnalysisRequest({
      tenantId: job.tenantId,
      candidateId: actor.candidateId,
      jobId,
      applicationId: null,
      requirementVersion: job.requirementVersion,
    });

    // This path intentionally does not write a report or create an application.
    const analysis = await this.analyze(request, job.tenantId);
    return { ...analysis, recruiterTrainabilityBrief: null };
  }

  async processReport(
    identity: SkillGapVerifiedIdentity,
    input: SkillGapReportProcessingInput,
  ): Promise<SkillGapReport> {
    const actor = await this.resolveContext(identity);
    this.assertTenant(actor, input.tenantId);
    this.assertJobAccess(actor, input.jobId, input.applicationId);

    const job = await this.getJobContext(input.jobId, input.tenantId);
    if (job.tenantId !== input.tenantId) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Job not found');
    }

    const policy = await this.getVisibilityPolicy(
      input.tenantId,
      input.jobId,
      input.candidateId,
    );
    const request = await this.buildAnalysisRequest({
      ...input,
      requirementVersion: job.requirementVersion,
    });
    const analysis = await this.analyze(request, input.tenantId);
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      createHash('sha256')
        .update(
          [
            input.tenantId,
            input.applicationId ?? input.candidateId,
            input.jobId,
            job.requirementVersion,
          ].join(':'),
        )
        .digest('hex');
    const record = await this.repository.upsertReport({
      ...analysis,
      tenantId: input.tenantId,
      applicationId: input.applicationId,
      candidateId: input.candidateId,
      jobId: input.jobId,
      idempotencyKey,
      candidateVisibleAt:
        policy.candidateVisibilityMode === 'ALWAYS' ? this.clock() : null,
    });

    if (
      record.tenantId !== input.tenantId ||
      record.candidateId !== input.candidateId ||
      record.jobId !== input.jobId ||
      record.applicationId !== input.applicationId ||
      record.requirementVersion !== job.requirementVersion
    ) {
      throw new SkillGapServiceError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'The idempotency key is already associated with a different report',
      );
    }

    await this.repository.markOutdatedReports(
      input.tenantId,
      input.jobId,
      job.requirementVersion,
    );
    return this.toReport(record);
  }

  async processMatchCompleted(
    event: MatchCompletedEvent,
  ): Promise<SkillGapReport> {
    const job = await this.getJobContext(event.job_id, event.tenant_id);
    if (
      parseNumericRequirementVersion(job.requirementVersion) !==
      event.requirement_version
    ) {
      throw new SkillGapServiceError(
        409,
        'MATCH_REQUIREMENT_VERSION_MISMATCH',
        'Match completion does not reference the current job requirement version',
      );
    }

    const idempotencyKey = buildMatchCompletionIdempotencyKey(event);
    const reportInput = {
      tenantId: event.tenant_id,
      candidateId: event.candidate_id,
      jobId: event.job_id,
      applicationId: event.application_id,
      idempotencyKey,
    };
    const existing = await this.repository.findByIdempotencyKey(
      event.tenant_id,
      idempotencyKey,
    );
    if (existing) {
      this.assertProcessedReportMatches(existing, reportInput, job.requirementVersion);
      return this.toReport(existing);
    }

    const policy = await this.getVisibilityPolicy(
      event.tenant_id,
      event.job_id,
      event.candidate_id,
    );
    const request = await this.buildAnalysisRequest({
      ...reportInput,
      requirementVersion: job.requirementVersion,
      matchId: event.match_id,
      cvSnapshotId: event.cv_snapshot_id,
    });
    const analysis = await this.analyze(request, event.tenant_id);
    const record = await this.repository.upsertReport({
      ...analysis,
      tenantId: event.tenant_id,
      applicationId: event.application_id,
      candidateId: event.candidate_id,
      jobId: event.job_id,
      idempotencyKey,
      candidateVisibleAt:
        policy.candidateVisibilityMode === 'ALWAYS' ? this.clock() : null,
    });

    this.assertProcessedReportMatches(record, reportInput, job.requirementVersion);
    await this.repository.markOutdatedReports(
      event.tenant_id,
      event.job_id,
      job.requirementVersion,
    );
    return this.toReport(record);
  }

  async getReport(
    identity: SkillGapVerifiedIdentity,
    reportId: string,
  ): Promise<SkillGapReport> {
    const { actor, record } = await this.loadReadableReport(identity, reportId);
    return this.toReport(record, actor.role !== 'CANDIDATE');
  }

  async getReportForExport(
    identity: SkillGapVerifiedIdentity,
    reportId: string,
  ): Promise<SkillGapReportExport> {
    const { actor, record, policy } = await this.loadReadableReport(
      identity,
      reportId,
    );
    return {
      report: this.toReport(record, actor.role !== 'CANDIDATE'),
      audience: actor.role === 'CANDIDATE' ? 'CANDIDATE' : 'STAFF',
      blindScreening: policy.blindScreening,
    };
  }

  async getApplicationReport(
    identity: SkillGapVerifiedIdentity,
    applicationId: string,
  ): Promise<SkillGapReport> {
    const actor = await this.resolveContext(identity);
    if (!actor.tenantId || actor.role === 'CANDIDATE') {
      throw new SkillGapServiceError(403, 'FORBIDDEN', 'Staff tenant access is required');
    }
    const record = await this.repository.findByApplicationForTenant(
      actor.tenantId,
      applicationId,
    );
    if (!record) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }

    await this.assertReportReadable(actor, record);
    const current = await this.refreshOutdatedReport(record);
    return this.toReport(current, true);
  }

  async getMyLatestReport(
    identity: SkillGapVerifiedIdentity,
  ): Promise<SkillGapReport> {
    const actor = await this.resolveContext(identity);
    if (actor.role !== 'CANDIDATE' || !actor.candidateId) {
      throw new SkillGapServiceError(403, 'FORBIDDEN', 'Candidate access is required');
    }
    const record = await this.repository.findLatestForCandidateAcrossTenants(
      actor.candidateId,
    );
    if (!record) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }

    await this.assertCandidateVisibility(record);
    const current = await this.refreshOutdatedReport(record);
    return this.toReport(current, false);
  }

  private async loadReadableReport(
    identity: SkillGapVerifiedIdentity,
    reportId: string,
  ): Promise<{
    actor: SkillGapAuthContext;
    record: SkillGapReportRecord;
    policy: SkillGapVisibilityPolicy;
  }> {
    const actor = await this.resolveContext(identity);
    const record =
      actor.role === 'CANDIDATE'
        ? actor.candidateId
          ? await this.repository.findByIdForCandidate(actor.candidateId, reportId)
          : null
        : actor.tenantId
          ? await this.repository.findByIdForTenant(actor.tenantId, reportId)
          : null;
    if (!record) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }

    const policy = await this.assertReportReadable(actor, record);
    return {
      actor,
      record: await this.refreshOutdatedReport(record),
      policy,
    };
  }

  async correctReport(
    identity: SkillGapVerifiedIdentity,
    reportId: string,
    input: SkillGapCorrectionInput,
  ): Promise<SkillGapReport> {
    const actor = await this.resolveContext(identity);
    const record =
      actor.role === 'CANDIDATE'
        ? actor.candidateId
          ? await this.repository.findByIdForCandidate(actor.candidateId, reportId)
          : null
        : actor.tenantId
          ? await this.repository.findByIdForTenant(actor.tenantId, reportId)
          : null;
    if (!record) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }
    await this.assertReportReadable(actor, record);

    if (actor.role === 'CANDIDATE' && input.field !== 'actualLevel' && input.field !== 'evidenceState') {
      throw new SkillGapServiceError(
        403,
        'FORBIDDEN',
        'Candidates may correct only their reported proficiency or evidence status',
      );
    }

    const item = record.items.find(
      (candidateItem) => candidateItem.skillName === input.itemSkillName,
    );
    if (!item) {
      throw new SkillGapServiceError(404, 'SKILL_NOT_FOUND', 'Report skill not found');
    }
    if (
      record.items.filter(
        (candidateItem) => candidateItem.skillName === input.itemSkillName,
      ).length > 1
    ) {
      throw new SkillGapServiceError(
        409,
        'AMBIGUOUS_SKILL',
        'This report has multiple matching skill entries and cannot be corrected by name alone',
      );
    }

    const source = correctionSource(actor.role);
    const correction: SkillGapStoredCorrection = {
      correctionId: randomUUID(),
      itemSkillName: item.skillName,
      field: input.field,
      previousValue: item[input.field] ?? null,
      correctedValue: input.correctedValue,
      source,
      reviewerId: actor.userId,
      correctedAt: this.clock(),
    };
    const updated = await this.repository.applyCorrection(
      record.tenantId,
      reportId,
      item.skillName,
      input.field,
      correction.previousValue,
      correction,
    );
    if (!updated) {
      throw new SkillGapServiceError(
        409,
        'CORRECTION_CONFLICT',
        'Report changed while the correction was being applied; reload and retry',
      );
    }
    return this.toReport(updated, actor.role !== 'CANDIDATE');
  }

  private async buildAnalysisRequest(input: {
    tenantId: string;
    candidateId: string;
    jobId: string;
    applicationId: string | null;
    requirementVersion: string;
    matchId?: string;
    cvSnapshotId?: string;
  }): Promise<SkillGapAnalysisRequest> {
    const [jobSkillMatrix, candidateSkills, matchEvidence] = await Promise.all([
      this.providers.jobSkillMatrix.getRequirements({
        tenantId: input.tenantId,
        jobId: input.jobId,
        ...(input.requirementVersion
          ? { requirementVersion: input.requirementVersion }
          : {}),
      }),
      this.providers.candidateSkills.getSkills({
        tenantId: input.tenantId,
        candidateId: input.candidateId,
        ...(input.cvSnapshotId ? { cvSnapshotId: input.cvSnapshotId } : {}),
      }),
      this.providers.matchEvidence.getEvidence({
        tenantId: input.tenantId,
        candidateId: input.candidateId,
        jobId: input.jobId,
        ...(input.matchId ? { matchId: input.matchId } : {}),
        ...(input.cvSnapshotId ? { cvSnapshotId: input.cvSnapshotId } : {}),
      }),
    ]);

    return skillGapAnalysisRequestSchema.parse({
      schemaVersion: '1.0',
      tenantId: input.tenantId,
      candidateId: input.candidateId,
      jobId: input.jobId,
      applicationId: input.applicationId,
      requirementVersion: input.requirementVersion,
      jobSkillMatrix,
      candidateSkills,
      matchEvidence,
    });
  }

  private async analyze(
    request: SkillGapAnalysisRequest,
    tenantId: string,
  ): Promise<SkillGapAnalysisResponse> {
    const configuration = skillGapAiConfigurationSchema.parse(
      await this.providers.aiConfiguration.getConfiguration(tenantId),
    );
    if (!configuration.enabled) {
      throw new SkillGapServiceError(
        503,
        'SKILL_GAP_AI_DISABLED',
        'Skill-gap analysis is not enabled for this company',
      );
    }

    if (!configuration.zeroRetention || !configuration.provider) {
      throw new SkillGapServiceError(
        503,
        'SKILL_GAP_AI_NOT_APPROVED',
        'Skill-gap analysis is not configured for approved zero-retention processing',
      );
    }

    try {
      const response = skillGapAnalysisResponseSchema.parse(
        await this.analyzer.analyze(request, configuration),
      );
      if (response.requirementVersion !== request.requirementVersion) {
        throw new SkillGapServiceError(
          502,
          'AI_REQUIREMENT_VERSION_MISMATCH',
          'Skill-gap analysis returned a different requirement version',
        );
      }
      return response;
    } catch (error: unknown) {
      if (error instanceof SkillGapAiClientError) {
        throw new SkillGapServiceError(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  private assertProcessedReportMatches(
    record: SkillGapReportRecord,
    input: SkillGapReportProcessingInput,
    requirementVersion: string,
  ): void {
    if (
      record.tenantId !== input.tenantId ||
      record.candidateId !== input.candidateId ||
      record.jobId !== input.jobId ||
      record.applicationId !== input.applicationId ||
      record.requirementVersion !== requirementVersion
    ) {
      throw new SkillGapServiceError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'The idempotency key is already associated with a different report',
      );
    }
  }

  private async getJobContext(
    jobId: string,
    tenantId?: string,
  ): Promise<SkillGapJobContext> {
    const getJobContext = this.providers.jobSkillMatrix.getJobContext;
    if (!getJobContext) {
      throw new SkillGapServiceError(
        503,
        'JOB_CONTEXT_UNAVAILABLE',
        'Job publication and requirement-version data is not configured',
      );
    }
    const job = await getJobContext({ jobId, ...(tenantId ? { tenantId } : {}) });
    if (!job || (tenantId !== undefined && job.tenantId !== tenantId)) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Job not found');
    }
    return job;
  }

  private async getVisibilityPolicy(
    tenantId: string,
    jobId: string,
    candidateId: string,
  ) {
    return skillGapVisibilityPolicySchema.parse(
      await this.providers.visibilityPolicy.getPolicy({
        tenantId,
        jobId,
        candidateId,
      }),
    );
  }

  private assertTenant(actor: SkillGapAuthContext, tenantId: string): void {
    if (!actor.tenantId || actor.tenantId !== tenantId) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Resource not found');
    }
  }

  private assertJobAccess(
    actor: SkillGapAuthContext,
    jobId: string,
    applicationId: string | null,
  ): void {
    if (actor.role === 'RECRUITER' || actor.role === 'COMPANY_ADMIN' || actor.role === 'SUPER_ADMIN') {
      return;
    }
    if (
      (actor.role === 'HIRING_MANAGER' || actor.role === 'INTERVIEWER') &&
      (actor.assignedJobIds.includes(jobId) ||
        (applicationId !== null && actor.assignedApplicationIds.includes(applicationId)))
    ) {
      return;
    }
    throw new SkillGapServiceError(403, 'FORBIDDEN', 'Job is outside your assigned scope');
  }

  private async assertReportReadable(
    actor: SkillGapAuthContext,
    record: SkillGapReportRecord,
  ): Promise<SkillGapVisibilityPolicy> {
    if (actor.role === 'CANDIDATE') {
      return this.assertCandidateVisibility(record);
    }
    this.assertTenant(actor, record.tenantId);
    this.assertJobAccess(actor, record.jobId, record.applicationId);
    return this.getVisibilityPolicy(
      record.tenantId,
      record.jobId,
      record.candidateId ?? '',
    );
  }

  private async assertCandidateVisibility(
    record: SkillGapReportRecord,
  ): Promise<SkillGapVisibilityPolicy> {
    if (!record.candidateId || !record.candidateVisibleAt) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }
    const policy = await this.getVisibilityPolicy(
      record.tenantId,
      record.jobId,
      record.candidateId,
    );
    if (policy.candidateVisibilityMode === 'DISABLED') {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }
    return policy;
  }

  private async refreshOutdatedReport(
    record: SkillGapReportRecord,
  ): Promise<SkillGapReportRecord> {
    const currentJob = await this.providers.jobSkillMatrix.getJobContext?.({
      jobId: record.jobId,
      tenantId: record.tenantId,
    });
    if (currentJob && currentJob.requirementVersion !== record.requirementVersion) {
      await this.repository.markOutdatedReports(
        record.tenantId,
        record.jobId,
        currentJob.requirementVersion,
      );
      const reportId = '_id' in record ? String(record._id) : null;
      if (!reportId) return { ...record, isOutdated: true };
      return (
        (await this.repository.findByIdForTenant(
          record.tenantId,
          reportId,
        )) ?? { ...record, isOutdated: true }
      );
    }
    return record;
  }

  private toReport(
    record: SkillGapReportRecord,
    includeCorrections = true,
  ): SkillGapReport {
    const reportId = '_id' in record ? String(record._id) : '';
    if (
      !reportId ||
      !record.candidateId ||
      record.readinessScore === null ||
      record.readinessTier === null ||
      record.mandatoryCoveragePct === null ||
      record.preferredCoveragePct === null
    ) {
      throw new SkillGapServiceError(404, 'NOT_FOUND', 'Report not found');
    }

    return {
      schemaVersion: record.schemaVersion,
      requirementVersion: record.requirementVersion,
      readinessScore: record.readinessScore,
      readinessTier: record.readinessTier,
      mandatoryCoveragePct: record.mandatoryCoveragePct,
      preferredCoveragePct: record.preferredCoveragePct,
      criticalCount: record.criticalCount,
      moderateCount: record.moderateCount,
      minorCount: record.minorCount,
      items: includeCorrections
        ? record.items
        : record.items.map(
            ({ verificationQuestion: _question, ...item }) => item,
          ),
      reportId,
      tenantId: record.tenantId,
      applicationId: record.applicationId,
      candidateId: record.candidateId,
      jobId: record.jobId,
      candidateVisibleAt: record.candidateVisibleAt?.toISOString() ?? null,
      createdAt: record.createdAt.toISOString(),
      isOutdated: record.isOutdated,
      ...(includeCorrections
        ? record.recruiterTrainabilityBrief
          ? { recruiterTrainabilityBrief: record.recruiterTrainabilityBrief }
          : {}
        : record.candidateGrowthReport
          ? { candidateGrowthReport: record.candidateGrowthReport }
          : {}),
      ...(includeCorrections
        ? {
            corrections: record.corrections.map((correction) => ({
              correctionId: correction.correctionId,
              itemSkillName: correction.itemSkillName ?? '',
              field: correction.field,
              previousValue: correction.previousValue,
              correctedValue: correction.correctedValue,
              source: correction.source,
              reviewerId: correction.reviewerId,
              correctedAt: correction.correctedAt.toISOString(),
            })),
          }
        : {}),
    };
  }
}

function correctionSource(role: SkillGapRole): SkillGapStoredCorrection['source'] {
  switch (role) {
    case 'CANDIDATE':
      return 'CANDIDATE';
    case 'RECRUITER':
      return 'RECRUITER';
    case 'HIRING_MANAGER':
      return 'HIRING_MANAGER';
    case 'COMPANY_ADMIN':
    case 'SUPER_ADMIN':
      return 'ADMIN';
    case 'INTERVIEWER':
      throw new SkillGapServiceError(
        403,
        'FORBIDDEN',
        'Interviewers cannot correct skill-gap reports',
      );
  }
}

function parseNumericRequirementVersion(value: string): number | null {
  const match = /^(?:requirements-v)?([1-9]\d*)$/.exec(value);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
