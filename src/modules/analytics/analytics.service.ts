// DEV-23 | analytics | service

import type { AnalyticsRepository } from './analytics.repository';
import type {
  AiOperationalMonitoringAnalytics,
  AiPerformanceAnalytics,
  AnalyticsDateRange,
  AnalyticsDateRangeFilter,
  AnalyticsExportAuditRecord,
  AnalyticsExportJob,
  AnalyticsExportRequest,
  AnalyticsExportStatus,
  AnalyticsFilters,
  ExportRequester,
  IsoDateString,
  RecruiterPerformanceAnalytics,
  RecruitmentFunnelAnalytics,
  RecruitmentOverviewMetrics,
  RequisitionAgingAnalytics,
  RoleReadinessDistributionAnalytics,
  SkillGapAnalytics,
  SourcingChannelAnalytics,
  TimeToHireAnalytics,
  TimeToScreenAnalytics,
} from './analytics.types';

/** Configuration options for constructing {@link AnalyticsService}. */
export interface AnalyticsServiceOptions {
  /** Clock returning an ISO 8601 timestamp string for audit metadata. */
  now?: () => IsoDateString;
}

/** Details optionally supplied when transitioning an export job's status. */
export interface ExportJobStatusUpdateDetails {
  completedAt?: IsoDateString | null;
  failureReason?: string | null;
}

const ISO_DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATE_TIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const TERMINAL_EXPORT_STATUSES: ReadonlySet<AnalyticsExportStatus> = new Set([
  'completed',
  'failed',
  'cancelled',
]);

const ALLOWED_EXPORT_STATUS_TRANSITIONS: Record<
  AnalyticsExportStatus,
  readonly AnalyticsExportStatus[]
> = {
  pending: ['processing', 'failed', 'cancelled'],
  processing: ['completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

// ============================================================================
// Internal Validation & Calculation Helpers
// ============================================================================

function requireNonEmptyId(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Invalid ${fieldName}: must be a non-empty string.`);
  }
  return trimmed;
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseIsoTimestamp(value: string, fieldName: string): {
  normalized: IsoDateString;
  epochMs: number;
} {
  const normalized = value.trim();
  const dateOnlyMatch = ISO_DATE_ONLY_PATTERN.exec(normalized);
  const dateTimeMatch = dateOnlyMatch ? null : ISO_DATE_TIME_PATTERN.exec(normalized);

  if (!dateOnlyMatch && !dateTimeMatch) {
    throw new Error(`Invalid ${fieldName}: expected an ISO 8601 date or date-time string.`);
  }

  const epochMs = Date.parse(normalized);
  if (Number.isNaN(epochMs)) {
    throw new Error(`Invalid ${fieldName}: "${normalized}" is not a valid calendar date.`);
  }

  // Reject calendar rollovers such as 2026-02-30 that Date.parse coerces silently.
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const parsed = new Date(epochMs);
    if (
      parsed.getUTCFullYear() !== year ||
      parsed.getUTCMonth() + 1 !== month ||
      parsed.getUTCDate() !== day
    ) {
      throw new Error(`Invalid ${fieldName}: "${normalized}" is not a valid calendar date.`);
    }
  } else if (dateTimeMatch) {
    const year = Number(dateTimeMatch[1]);
    const month = Number(dateTimeMatch[2]);
    const day = Number(dateTimeMatch[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day
    ) {
      throw new Error(`Invalid ${fieldName}: "${normalized}" is not a valid calendar date.`);
    }
  }

  return { normalized, epochMs };
}

function validateDateRange(dateRange: AnalyticsDateRange): AnalyticsDateRange {
  const from = parseIsoTimestamp(dateRange.from, 'dateRange.from');
  const to = parseIsoTimestamp(dateRange.to, 'dateRange.to');

  if (from.epochMs > to.epochMs) {
    throw new Error('Invalid dateRange: "from" must be earlier than or equal to "to".');
  }

  return { from: from.normalized, to: to.normalized };
}

function normalizeDateRangeFilter(
  dateRange: AnalyticsDateRangeFilter | undefined,
): AnalyticsDateRangeFilter | undefined {
  if (!dateRange) {
    return undefined;
  }

  const fromRaw = normalizeOptionalString(dateRange.from);
  const toRaw = normalizeOptionalString(dateRange.to);

  if (fromRaw === undefined && toRaw === undefined) {
    return undefined;
  }

  const from = fromRaw !== undefined ? parseIsoTimestamp(fromRaw, 'dateRange.from') : undefined;
  const to = toRaw !== undefined ? parseIsoTimestamp(toRaw, 'dateRange.to') : undefined;

  if (from !== undefined && to !== undefined && from.epochMs > to.epochMs) {
    throw new Error('Invalid dateRange: "from" must be earlier than or equal to "to".');
  }

  const normalized: AnalyticsDateRangeFilter = {};
  if (from !== undefined) {
    normalized.from = from.normalized;
  }
  if (to !== undefined) {
    normalized.to = to.normalized;
  }
  return normalized;
}

function normalizeScopeFilters(
  filters: Omit<AnalyticsFilters, 'dateRange'> | undefined,
): Omit<AnalyticsFilters, 'dateRange'> | undefined {
  if (!filters) {
    return undefined;
  }

  const companyId = normalizeOptionalString(filters.companyId);
  const jobId = normalizeOptionalString(filters.jobId);
  const departmentId = normalizeOptionalString(filters.departmentId);
  const recruiterId = normalizeOptionalString(filters.recruiterId);
  const sourcingChannel = normalizeOptionalString(filters.sourcingChannel);
  const workMode = normalizeOptionalString(filters.workMode);
  const requisitionStatus = normalizeOptionalString(filters.requisitionStatus);

  if (
    companyId === undefined &&
    jobId === undefined &&
    departmentId === undefined &&
    recruiterId === undefined &&
    sourcingChannel === undefined &&
    workMode === undefined &&
    requisitionStatus === undefined
  ) {
    return undefined;
  }

  const normalized: Omit<AnalyticsFilters, 'dateRange'> = {};
  if (companyId !== undefined) {
    normalized.companyId = companyId;
  }
  if (jobId !== undefined) {
    normalized.jobId = jobId;
  }
  if (departmentId !== undefined) {
    normalized.departmentId = departmentId;
  }
  if (recruiterId !== undefined) {
    normalized.recruiterId = recruiterId;
  }
  if (sourcingChannel !== undefined) {
    normalized.sourcingChannel = sourcingChannel;
  }
  if (workMode !== undefined) {
    normalized.workMode = workMode;
  }
  if (requisitionStatus !== undefined) {
    normalized.requisitionStatus = requisitionStatus;
  }
  return normalized;
}

function normalizeFilters(filters: AnalyticsFilters | undefined): AnalyticsFilters | undefined {
  if (!filters) {
    return undefined;
  }

  const dateRange = normalizeDateRangeFilter(filters.dateRange);
  const scope = normalizeScopeFilters(filters);

  if (!dateRange && !scope) {
    return undefined;
  }

  const normalized: AnalyticsFilters = {};
  if (dateRange) {
    normalized.dateRange = dateRange;
  }
  if (scope?.companyId !== undefined) {
    normalized.companyId = scope.companyId;
  }
  if (scope?.jobId !== undefined) {
    normalized.jobId = scope.jobId;
  }
  if (scope?.departmentId !== undefined) {
    normalized.departmentId = scope.departmentId;
  }
  if (scope?.recruiterId !== undefined) {
    normalized.recruiterId = scope.recruiterId;
  }
  if (scope?.sourcingChannel !== undefined) {
    normalized.sourcingChannel = scope.sourcingChannel;
  }
  if (scope?.workMode !== undefined) {
    normalized.workMode = scope.workMode;
  }
  if (scope?.requisitionStatus !== undefined) {
    normalized.requisitionStatus = scope.requisitionStatus;
  }
  return normalized;
}

function normalizeRequester(requester: ExportRequester): ExportRequester {
  const normalized: ExportRequester = {
    userId: requireNonEmptyId(requester.userId, 'requester.userId'),
  };

  const name = normalizeOptionalString(requester.name);
  if (name !== undefined) {
    normalized.name = name;
  }

  const email = normalizeOptionalString(requester.email);
  if (email !== undefined) {
    normalized.email = email;
  }

  return normalized;
}

function assertFiniteNonNegative(value: number, fieldName: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid ${fieldName}: must be a finite non-negative number.`);
  }
}

function safeRate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator)) {
    throw new Error('Invalid rate inputs: numerator and denominator must be finite numbers.');
  }
  if (numerator < 0) {
    throw new Error('Invalid rate input: numerator must be non-negative.');
  }
  if (denominator <= 0) {
    return null;
  }
  const rate = numerator / denominator;
  if (!Number.isFinite(rate)) {
    throw new Error('Invalid rate result: computed rate is not finite.');
  }
  return rate;
}

function assertValidExportStatusTransition(
  current: AnalyticsExportStatus,
  next: AnalyticsExportStatus,
): void {
  const allowed = ALLOWED_EXPORT_STATUS_TRANSITIONS[current];
  if (!allowed.includes(next)) {
    throw new Error(`Invalid export status transition: cannot transition from "${current}" to "${next}".`);
  }
}

function buildExportAuditRecord(
  job: AnalyticsExportJob,
  requester: ExportRequester,
  timestamp: IsoDateString,
): AnalyticsExportAuditRecord {
  const record: AnalyticsExportAuditRecord = {
    exportId: job.exportId,
    requester,
    timestamp,
    format: job.format,
    status: job.status,
    requestedDateRange: job.requestedDateRange,
  };

  if (job.status === 'failed' && job.failureReason !== null) {
    record.failureReason = job.failureReason;
  }

  return record;
}

// ============================================================================
// Service
// ============================================================================

/**
 * Database-independent analytics application service orchestrating validation,
 * safe metric reconciliation, export lifecycle rules, and export audit logging.
 */
export class AnalyticsService {
  private readonly repository: AnalyticsRepository;
  private readonly now: () => IsoDateString;

  constructor(repository: AnalyticsRepository, options?: AnalyticsServiceOptions) {
    this.repository = repository;
    this.now = options?.now ?? (() => new Date().toISOString());
  }

  private getCurrentTimestamp(): IsoDateString {
    return parseIsoTimestamp(this.now(), 'clock timestamp').normalized;
  }

  // --------------------------------------------------------------------------
  // Analytics query operations
  // --------------------------------------------------------------------------

  async getRecruitmentOverview(filters?: AnalyticsFilters): Promise<RecruitmentOverviewMetrics> {
    const normalizedFilters = normalizeFilters(filters);
    return normalizedFilters
      ? this.repository.getRecruitmentOverview(normalizedFilters)
      : this.repository.getRecruitmentOverview();
  }

  async getRecruitmentFunnel(filters?: AnalyticsFilters): Promise<RecruitmentFunnelAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const funnel = normalizedFilters
      ? await this.repository.getRecruitmentFunnel(normalizedFilters)
      : await this.repository.getRecruitmentFunnel();

    const stages = funnel.stages.map((stage) => {
      assertFiniteNonNegative(
        stage.applicationCount,
        `funnel stage "${stage.stageName}" applicationCount`,
      );
      if (stage.conversionRate !== null) {
        assertFiniteNonNegative(
          stage.conversionRate,
          `funnel stage "${stage.stageName}" conversionRate`,
        );
      }
      return { ...stage };
    });

    // Preserve repository-provided overallConversionRate independently of stage-history
    // availability; only clear it to null when there are no applications.
    let overallConversionRate: number | null;
    if (funnel.totalApplications <= 0 || funnel.overallConversionRate === null) {
      overallConversionRate = null;
    } else {
      if (!Number.isFinite(funnel.overallConversionRate) || funnel.overallConversionRate < 0) {
        throw new Error(
          'Invalid funnel overallConversionRate: must be a finite non-negative number or null.',
        );
      }
      overallConversionRate = funnel.overallConversionRate;
    }

    return {
      ...funnel,
      stages,
      overallConversionRate,
    };
  }

  async getRecruiterPerformance(filters?: AnalyticsFilters): Promise<RecruiterPerformanceAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const result = normalizedFilters
      ? await this.repository.getRecruiterPerformance(normalizedFilters)
      : await this.repository.getRecruiterPerformance();

    for (const recruiter of result.recruiters) {
      const label = `recruiter "${recruiter.recruiterId}"`;
      assertFiniteNonNegative(recruiter.assignedJobsCount, `${label} assignedJobsCount`);
      assertFiniteNonNegative(
        recruiter.applicationsHandledCount,
        `${label} applicationsHandledCount`,
      );
      assertFiniteNonNegative(recruiter.interviewsCount, `${label} interviewsCount`);
      assertFiniteNonNegative(recruiter.hiresCount, `${label} hiresCount`);

      if (recruiter.applicationsReviewedCount !== undefined) {
        assertFiniteNonNegative(
          recruiter.applicationsReviewedCount,
          `${label} applicationsReviewedCount`,
        );
      }
      if (recruiter.interviewsCoordinatedCount !== undefined) {
        assertFiniteNonNegative(
          recruiter.interviewsCoordinatedCount,
          `${label} interviewsCoordinatedCount`,
        );
      }
      if (recruiter.positionsFilledCount !== undefined) {
        assertFiniteNonNegative(recruiter.positionsFilledCount, `${label} positionsFilledCount`);
      }
      if (recruiter.slaTargetHours !== undefined) {
        assertFiniteNonNegative(recruiter.slaTargetHours, `${label} slaTargetHours`);
      }
      if (
        recruiter.averageStageResponseTimeHours !== undefined &&
        recruiter.averageStageResponseTimeHours !== null
      ) {
        assertFiniteNonNegative(
          recruiter.averageStageResponseTimeHours,
          `${label} averageStageResponseTimeHours`,
        );
      }
      if (recruiter.slaComplianceRate !== undefined && recruiter.slaComplianceRate !== null) {
        if (
          !Number.isFinite(recruiter.slaComplianceRate) ||
          recruiter.slaComplianceRate < 0 ||
          recruiter.slaComplianceRate > 1
        ) {
          throw new Error(
            `Invalid ${label} slaComplianceRate: must be a finite number between 0 and 1, or null.`,
          );
        }
      }
    }

    return {
      ...result,
      recruiters: result.recruiters.map((recruiter) => ({ ...recruiter })),
    };
  }

  async getTimeToHire(filters?: AnalyticsFilters): Promise<TimeToHireAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    return normalizedFilters
      ? this.repository.getTimeToHire(normalizedFilters)
      : this.repository.getTimeToHire();
  }

  async getTimeToScreen(filters?: AnalyticsFilters): Promise<TimeToScreenAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const result = normalizedFilters
      ? await this.repository.getTimeToScreen(normalizedFilters)
      : await this.repository.getTimeToScreen();

    assertFiniteNonNegative(
      result.screenedApplicationsCount,
      'timeToScreen.screenedApplicationsCount',
    );

    if (result.screenedApplicationsCount <= 0 || result.averageTimeToScreenDays === null) {
      return {
        ...result,
        averageTimeToScreenDays: null,
      };
    }

    assertFiniteNonNegative(
      result.averageTimeToScreenDays,
      'timeToScreen.averageTimeToScreenDays',
    );

    return { ...result };
  }

  async getRequisitionAging(filters?: AnalyticsFilters): Promise<RequisitionAgingAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const result = normalizedFilters
      ? await this.repository.getRequisitionAging(normalizedFilters)
      : await this.repository.getRequisitionAging();

    assertFiniteNonNegative(
      result.totalOpenRequisitions,
      'requisitionAging.totalOpenRequisitions',
    );

    if (result.requisitions) {
      if (result.requisitions.length !== result.totalOpenRequisitions) {
        throw new Error(
          `Invalid requisitionAging response: requisitions length (${result.requisitions.length}) must equal totalOpenRequisitions (${result.totalOpenRequisitions}).`,
        );
      }
      for (const item of result.requisitions) {
        assertFiniteNonNegative(item.ageDays, `requisitionAging item "${item.jobId}" ageDays`);
        parseIsoTimestamp(item.publishedAt, `requisitionAging item "${item.jobId}" publishedAt`);
      }
    }

    if (result.buckets) {
      for (const bucket of result.buckets) {
        assertFiniteNonNegative(
          bucket.requisitionCount,
          `requisitionAging bucket "${bucket.label}" requisitionCount`,
        );
      }
    }

    if (result.totalOpenRequisitions === 0) {
      if (result.averageAgeDays !== null) {
        throw new Error(
          'Invalid requisitionAging response: averageAgeDays must be null when totalOpenRequisitions is 0.',
        );
      }
      return { ...result };
    }

    if (result.averageAgeDays === null) {
      throw new Error(
        'Invalid requisitionAging response: averageAgeDays cannot be null when totalOpenRequisitions is greater than 0.',
      );
    }

    assertFiniteNonNegative(result.averageAgeDays, 'requisitionAging.averageAgeDays');
    return { ...result };
  }

  async getSourcingChannelEffectiveness(
    filters?: AnalyticsFilters,
  ): Promise<SourcingChannelAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const result = normalizedFilters
      ? await this.repository.getSourcingChannelEffectiveness(normalizedFilters)
      : await this.repository.getSourcingChannelEffectiveness();

    assertFiniteNonNegative(
      result.totalApplications,
      'sourcingChannel.totalApplications',
    );

    const seenChannels = new Set<string>();
    let channelApplicationSum = 0;
    for (const channel of result.channels) {
      if (channel.channel.trim().length === 0) {
        throw new Error('Invalid sourcing channel name: must be a non-empty string.');
      }
      if (seenChannels.has(channel.channel)) {
        throw new Error(
          `Invalid sourcingChannel response: duplicate channel "${channel.channel}".`,
        );
      }
      seenChannels.add(channel.channel);

      const label = `sourcing channel "${channel.channel}"`;
      assertFiniteNonNegative(channel.applicationCount, `${label} applicationCount`);
      assertFiniteNonNegative(channel.hiresCount, `${label} hiresCount`);
      channelApplicationSum += channel.applicationCount;

      if (channel.hiresCount > channel.applicationCount) {
        throw new Error(
          `Invalid ${label}: hiresCount (${channel.hiresCount}) cannot exceed applicationCount (${channel.applicationCount}).`,
        );
      }

      if (channel.shortlistedCount !== undefined) {
        assertFiniteNonNegative(channel.shortlistedCount, `${label} shortlistedCount`);
        if (channel.shortlistedCount > channel.applicationCount) {
          throw new Error(
            `Invalid ${label}: shortlistedCount (${channel.shortlistedCount}) cannot exceed applicationCount (${channel.applicationCount}).`,
          );
        }
      }

      if (channel.applicationCount === 0) {
        if (channel.conversionRate !== null) {
          throw new Error(
            `Invalid ${label}: conversionRate must be null when applicationCount is 0.`,
          );
        }
      } else {
        if (
          channel.conversionRate === null ||
          !Number.isFinite(channel.conversionRate) ||
          channel.conversionRate < 0 ||
          channel.conversionRate > 1
        ) {
          throw new Error(
            `Invalid ${label} conversionRate: must be a finite number between 0 and 1.`,
          );
        }
        const expectedConversionRate = channel.hiresCount / channel.applicationCount;
        if (Math.abs(channel.conversionRate - expectedConversionRate) > 1e-12) {
          throw new Error(
            `Invalid ${label} conversionRate: expected ${expectedConversionRate}, received ${channel.conversionRate}.`,
          );
        }
      }

      if (channel.scoredApplicationsCount !== undefined) {
        assertFiniteNonNegative(
          channel.scoredApplicationsCount,
          `${label} scoredApplicationsCount`,
        );
        if (channel.scoredApplicationsCount > channel.applicationCount) {
          throw new Error(
            `Invalid ${label}: scoredApplicationsCount (${channel.scoredApplicationsCount}) cannot exceed applicationCount (${channel.applicationCount}).`,
          );
        }
        if (channel.scoredApplicationsCount === 0) {
          if (channel.averageAiMatchScore !== null) {
            throw new Error(
              `Invalid ${label}: averageAiMatchScore must be null when scoredApplicationsCount is 0.`,
            );
          }
        } else if (
          typeof channel.averageAiMatchScore !== 'number' ||
          !Number.isFinite(channel.averageAiMatchScore)
        ) {
          throw new Error(
            `Invalid ${label}: averageAiMatchScore must be a finite number when scoredApplicationsCount is greater than 0.`,
          );
        }
      } else if (
        channel.averageAiMatchScore !== undefined &&
        channel.averageAiMatchScore !== null &&
        !Number.isFinite(channel.averageAiMatchScore)
      ) {
        throw new Error(
          `Invalid ${label}: averageAiMatchScore must be a finite number or null.`,
        );
      }
    }

    if (channelApplicationSum !== result.totalApplications) {
      throw new Error(
        `Invalid sourcingChannel response: sum of channel applicationCount (${channelApplicationSum}) must equal totalApplications (${result.totalApplications}).`,
      );
    }

    return {
      ...result,
      channels: result.channels.map((channel) => ({ ...channel })),
    };
  }

  async getSkillGaps(filters?: AnalyticsFilters): Promise<SkillGapAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const skillGaps = normalizedFilters
      ? await this.repository.getSkillGaps(normalizedFilters)
      : await this.repository.getSkillGaps();

    if (skillGaps.evaluatedApplicationsCount !== undefined) {
      assertFiniteNonNegative(
        skillGaps.evaluatedApplicationsCount,
        'skillGaps.evaluatedApplicationsCount',
      );
    }

    const seenSkillIds = new Set<string>();
    for (const item of skillGaps.missingSkills) {
      if (item.skillName.trim().length === 0) {
        throw new Error('Invalid skill gap entry: skillName must be a non-empty string.');
      }

      if (item.skillId !== undefined) {
        const trimmedSkillId = item.skillId.trim();
        if (trimmedSkillId.length > 0) {
          if (seenSkillIds.has(trimmedSkillId)) {
            throw new Error(`Invalid skillGap response: duplicate skillId "${trimmedSkillId}".`);
          }
          seenSkillIds.add(trimmedSkillId);
        }
      }

      const label = `skill gap "${item.skillName}"`;
      assertFiniteNonNegative(item.occurrenceCount, `${label} occurrenceCount`);

      if (item.evaluatedApplicantsCount !== undefined) {
        assertFiniteNonNegative(
          item.evaluatedApplicantsCount,
          `${label} evaluatedApplicantsCount`,
        );
        if (item.occurrenceCount > item.evaluatedApplicantsCount) {
          throw new Error(
            `Invalid ${label}: occurrenceCount (${item.occurrenceCount}) cannot exceed evaluatedApplicantsCount (${item.evaluatedApplicantsCount}).`,
          );
        }
      }

      if (item.prevalenceRate !== undefined) {
        if (item.evaluatedApplicantsCount !== undefined) {
          if (item.evaluatedApplicantsCount === 0) {
            if (item.prevalenceRate !== null) {
              throw new Error(
                `Invalid ${label}: prevalenceRate must be null when evaluatedApplicantsCount is 0.`,
              );
            }
          } else {
            if (
              item.prevalenceRate === null ||
              !Number.isFinite(item.prevalenceRate) ||
              item.prevalenceRate < 0 ||
              item.prevalenceRate > 1
            ) {
              throw new Error(
                `Invalid ${label} prevalenceRate: must be a finite number between 0 and 1.`,
              );
            }
            const expectedPrevalence = item.occurrenceCount / item.evaluatedApplicantsCount;
            if (Math.abs(item.prevalenceRate - expectedPrevalence) > 1e-12) {
              throw new Error(
                `Invalid ${label} prevalenceRate: expected ${expectedPrevalence}, received ${item.prevalenceRate}.`,
              );
            }
          }
        } else if (
          item.prevalenceRate !== null &&
          (!Number.isFinite(item.prevalenceRate) ||
            item.prevalenceRate < 0 ||
            item.prevalenceRate > 1)
        ) {
          throw new Error(
            `Invalid ${label} prevalenceRate: must be a finite number between 0 and 1, or null.`,
          );
        }
      }
    }

    const totalOccurrences = skillGaps.missingSkills.reduce(
      (sum, item) => sum + item.occurrenceCount,
      0,
    );

    return {
      ...skillGaps,
      missingSkills: skillGaps.missingSkills.map((item) => ({ ...item })),
      totalOccurrences,
    };
  }

  /**
   * Returns application-level role readiness distribution using stored labels as-is.
   * Canonical readiness tiers and thresholds still require confirmation from DEV-17.
   */
  async getRoleReadinessDistribution(
    filters?: AnalyticsFilters,
  ): Promise<RoleReadinessDistributionAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const result = normalizedFilters
      ? await this.repository.getRoleReadinessDistribution(normalizedFilters)
      : await this.repository.getRoleReadinessDistribution();

    assertFiniteNonNegative(
      result.totalEvaluatedCount,
      'roleReadinessDistribution.totalEvaluatedCount',
    );

    if (result.totalEvaluatedCount === 0 && result.distribution.length > 0) {
      throw new Error(
        'Invalid roleReadinessDistribution response: distribution must be empty when totalEvaluatedCount is 0.',
      );
    }

    const seenLevels = new Set<string>();
    let applicationSum = 0;
    for (const band of result.distribution) {
      const trimmedLevel = band.readinessLevel.trim();
      if (trimmedLevel.length === 0) {
        throw new Error(
          'Invalid role readiness entry: readinessLevel must be a non-empty string.',
        );
      }
      if (seenLevels.has(trimmedLevel)) {
        throw new Error(
          `Invalid roleReadinessDistribution response: duplicate readinessLevel "${trimmedLevel}".`,
        );
      }
      seenLevels.add(trimmedLevel);

      const label = `role readiness "${trimmedLevel}"`;
      assertFiniteNonNegative(band.applicationCount, `${label} applicationCount`);
      applicationSum += band.applicationCount;

      if (
        band.share === null ||
        !Number.isFinite(band.share) ||
        band.share < 0 ||
        band.share > 1
      ) {
        throw new Error(
          `Invalid ${label} share: must be a finite number between 0 and 1.`,
        );
      }

      const expectedShare = band.applicationCount / result.totalEvaluatedCount;
      if (Math.abs(band.share - expectedShare) > 1e-12) {
        throw new Error(
          `Invalid ${label} share: expected ${expectedShare}, received ${band.share}.`,
        );
      }
    }

    if (!Number.isFinite(applicationSum) || applicationSum !== result.totalEvaluatedCount) {
      throw new Error(
        `Invalid roleReadinessDistribution response: sum of band applicationCount (${applicationSum}) must equal totalEvaluatedCount (${result.totalEvaluatedCount}).`,
      );
    }

    return {
      ...result,
      distribution: result.distribution.map((band) => ({ ...band })),
    };
  }

  async getAiPerformance(filters?: AnalyticsFilters): Promise<AiPerformanceAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    // Do not rescore candidates, invoke AI services, or derive errorRate from modelUsage
    // because total request count is not unambiguously present in AiPerformanceAnalytics.
    return normalizedFilters
      ? this.repository.getAiPerformance(normalizedFilters)
      : this.repository.getAiPerformance();
  }

  async getAiOperationalMonitoring(
    filters?: AnalyticsFilters,
  ): Promise<AiOperationalMonitoringAnalytics> {
    const normalizedFilters = normalizeFilters(filters);
    const monitoring = normalizedFilters
      ? await this.repository.getAiOperationalMonitoring(normalizedFilters)
      : await this.repository.getAiOperationalMonitoring();

    const { requests, overrides } = monitoring;
    assertFiniteNonNegative(requests.totalRequests, 'requests.totalRequests');
    assertFiniteNonNegative(requests.successCount, 'requests.successCount');
    assertFiniteNonNegative(requests.failureCount, 'requests.failureCount');

    const outcomeCountSum = requests.successCount + requests.failureCount;
    if (!Number.isFinite(outcomeCountSum) || outcomeCountSum > requests.totalRequests) {
      throw new Error(
        'Invalid AI request metrics: successCount + failureCount cannot exceed totalRequests.',
      );
    }

    assertFiniteNonNegative(overrides.totalOverrides, 'overrides.totalOverrides');
    assertFiniteNonNegative(
      overrides.totalEvaluationsReviewed,
      'overrides.totalEvaluationsReviewed',
    );
    if (overrides.totalOverrides > overrides.totalEvaluationsReviewed) {
      throw new Error(
        'Invalid recruiter override metrics: totalOverrides cannot exceed totalEvaluationsReviewed.',
      );
    }

    return {
      ...monitoring,
      requests: {
        ...requests,
        successRate: safeRate(requests.successCount, requests.totalRequests),
        failureRate: safeRate(requests.failureCount, requests.totalRequests),
      },
      overrides: {
        ...overrides,
        overrideRate: safeRate(overrides.totalOverrides, overrides.totalEvaluationsReviewed),
      },
    };
  }

  // --------------------------------------------------------------------------
  // Export job & audit operations
  // --------------------------------------------------------------------------

  async createExportJob(
    request: AnalyticsExportRequest,
    requester: ExportRequester,
  ): Promise<AnalyticsExportJob> {
    const normalizedRequester = normalizeRequester(requester);
    const normalizedDateRange = validateDateRange(request.dateRange);
    const normalizedScope = normalizeScopeFilters(request.filters);

    const normalizedRequest: AnalyticsExportRequest = {
      format: request.format,
      dateRange: normalizedDateRange,
    };
    if (normalizedScope) {
      normalizedRequest.filters = normalizedScope;
    }

    const job = await this.repository.createExportJob(normalizedRequest, normalizedRequester);
    const auditRecord = buildExportAuditRecord(job, normalizedRequester, this.getCurrentTimestamp());
    await this.repository.recordExportAudit(auditRecord);

    return job;
  }

  async getExportJobById(exportId: string): Promise<AnalyticsExportJob | null> {
    const normalizedId = requireNonEmptyId(exportId, 'exportId');
    return this.repository.getExportJobById(normalizedId);
  }

  async listExportJobs(filters?: AnalyticsFilters): Promise<AnalyticsExportJob[]> {
    const normalizedFilters = normalizeFilters(filters);
    return normalizedFilters
      ? this.repository.listExportJobs(normalizedFilters)
      : this.repository.listExportJobs();
  }

  async updateExportJobStatus(
    exportId: string,
    status: AnalyticsExportStatus,
    requester: ExportRequester,
    details?: ExportJobStatusUpdateDetails,
  ): Promise<AnalyticsExportJob | null> {
    const normalizedId = requireNonEmptyId(exportId, 'exportId');
    const normalizedRequester = normalizeRequester(requester);

    const existing = await this.repository.getExportJobById(normalizedId);
    if (!existing) {
      return null;
    }

    assertValidExportStatusTransition(existing.status, status);

    let completedAt: IsoDateString | null = null;
    if (TERMINAL_EXPORT_STATUSES.has(status)) {
      if (details?.completedAt !== undefined && details.completedAt !== null) {
        completedAt = parseIsoTimestamp(details.completedAt, 'completedAt').normalized;
      } else {
        completedAt = this.getCurrentTimestamp();
      }
    }

    const failureReason =
      status === 'failed'
        ? (normalizeOptionalString(details?.failureReason ?? undefined) ?? null)
        : null;

    const updated = await this.repository.updateExportJobStatus(normalizedId, status, {
      completedAt,
      failureReason,
    });
    if (!updated) {
      return null;
    }

    const auditRecord = buildExportAuditRecord(
      updated,
      normalizedRequester,
      this.getCurrentTimestamp(),
    );
    await this.repository.recordExportAudit(auditRecord);

    return updated;
  }

  async listExportAuditRecords(exportId?: string): Promise<AnalyticsExportAuditRecord[]> {
    if (exportId === undefined) {
      return this.repository.listExportAuditRecords();
    }
    const normalizedId = requireNonEmptyId(exportId, 'exportId');
    return this.repository.listExportAuditRecords(normalizedId);
  }
}
