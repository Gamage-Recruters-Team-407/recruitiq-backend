// DEV-23 | analytics | mongoose repository

import { randomUUID } from 'node:crypto';
import type { PipelineStage } from 'mongoose';
import {
  AIOperationalMetricModel,
  AnalyticsExportAuditModel,
  AnalyticsExportJobModel,
  DimJobModel,
  FactAICalibrationModel,
  FactApplicationMetricsModel,
  FactSkillGapOccurrenceModel,
  type AnalyticsExportAuditDocument,
  type AnalyticsExportJobDocument,
} from './analytics.models';
import type { AnalyticsRepository } from './analytics.repository';
import type {
  AiOperationalMonitoringAnalytics,
  AiPerformanceAnalytics,
  AnalyticsDateRangeFilter,
  AnalyticsExportAuditRecord,
  AnalyticsExportJob,
  AnalyticsExportRequest,
  AnalyticsExportStatus,
  AnalyticsFilters,
  ExportRequester,
  FunnelStageMetric,
  IsoDateString,
  LatencyMetrics,
  RecruiterPerformanceAnalytics,
  RecruiterPerformanceMetric,
  RecruitmentFunnelAnalytics,
  RecruitmentOverviewMetrics,
  RequisitionAgingAnalytics,
  RequisitionAgingItem,
  RoleReadinessBandMetric,
  RoleReadinessDistributionAnalytics,
  SkillGapAnalytics,
  SkillGapItem,
  SourcingChannelAnalytics,
  SourcingChannelMetric,
  StageDurationMetric,
  TimeToHireAnalytics,
  TimeToScreenAnalytics,
} from './analytics.types';

const MS_PER_DAY = 86_400_000;
const ISO_DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Optional configuration for {@link MongooseAnalyticsRepository}. */
export interface MongooseAnalyticsRepositoryOptions {
  /** Whether paused requisition duration is excluded from Time-to-Hire. Defaults to true. */
  excludePausedDuration?: boolean;
  /**
   * Canonical ordered pipeline stage names used to compute step-to-step funnel
   * conversion rates. When omitted, stage conversionRate values are returned as null
   * because no canonical upstream stage order exists yet.
   */
  stageOrder?: readonly string[];
  /**
   * Requisition status values counted as "open" for Recruiter Productivity
   * (`assignedJobsCount`). Required by `getRecruiterPerformance` until canonical
   * DEV-11 job status contracts exist.
   */
  openRequisitionStatuses?: readonly string[];
  /**
   * Fit-tier labels treated as Strong or Good Fit for AI Alignment Accuracy.
   * Required by `getAiOperationalMonitoring` until canonical DEV-15/16 contracts exist.
   */
  strongOrGoodFitTiers?: readonly string[];
  /**
   * Values of FactAICalibration.hiredOutcome counted as hired for AI Alignment Accuracy.
   * Required by `getAiOperationalMonitoring` until canonical upstream outcome contracts exist.
   */
  hiredOutcomeValues?: readonly string[];
  /**
   * Values of FactSkillGapOccurrence.gapStatus counted as a skill gap.
   * Required by `getSkillGaps` until canonical DEV-17 contracts exist.
   */
  gapStatusValues?: readonly string[];
  /** Clock function for generating persistence timestamps. */
  now?: () => Date;
  /** Generator for unique export job identifiers. */
  generateExportId?: () => string;
}

// ============================================================================
// Aggregation Result Shapes (Internal)
// ============================================================================

interface OverviewAggResult {
  totalCandidates: number;
  totalApplications: number;
  totalHires: number;
  maxFreshness: Date | null;
}

interface FunnelSummaryAggResult {
  totalApplications: number;
  totalHires: number;
  shortlistedCount: number;
  applicationsReachingOfferExtendedCount: number;
  applicationsMarkedHiredCount: number;
  maxFreshness: Date | null;
}

interface FunnelStageAggResult {
  _id: string;
  applicationCount: number;
}

interface RecruiterAssignedJobAggResult {
  _id: string;
  assignedJobsCount: number;
  maxFreshness: Date | null;
}

interface RecruiterFilledJobAggResult {
  _id: string;
  positionsFilledCount: number;
  maxFreshness: Date | null;
}

interface RecruiterNameAggResult {
  _id: string;
  recruiterName: string;
}

interface RecruiterAppAggResult {
  _id: string;
  applicationsHandledCount: number;
  applicationsReviewedCount: number;
  interviewsCount: number;
  interviewsCoordinatedCount: number;
  hiresCount: number;
  averageStageResponseTimeHours: number | null;
  slaTrackedCount: number;
  slaMetCount: number;
  maxFreshness: Date | null;
}

interface TimeToHireSummaryAggResult {
  averageHiringDurationDays: number | null;
  totalHiresMeasured: number;
  maxFreshness: Date | null;
}

interface TimeToScreenSummaryAggResult {
  averageTimeToScreenDays: number | null;
  screenedApplicationsCount: number;
  maxFreshness: Date | null;
}

interface RequisitionAgingRowAggResult {
  jobId: string;
  title?: string;
  departmentId?: string;
  requisitionStatus: string;
  publishedAt: Date;
  lastSyncedAtUtc: Date | null;
  ageDays: number;
}

interface SourcingChannelAggResult {
  _id: string;
  applicationCount: number;
  shortlistedCount: number;
  hiresCount: number;
  scoredApplicationsCount: number;
  averageAiMatchScore: number | null;
  maxAppFreshness: Date | null;
  maxEvaluatedAt: Date | null;
}

interface StageDurationAggResult {
  _id: string;
  averageDurationDays: number | null;
  sampleSize: number;
}

interface SkillGapFacetResult {
  overall: Array<{
    evaluatedApplicationsCount: number;
    maxEvaluatedAt: Date | null;
  }>;
  bySkill: Array<{
    skillId: string;
    skillName: string;
    evaluatedApplicantsCount: number;
    occurrenceCount: number;
  }>;
}

interface RoleReadinessAggResult {
  _id: string;
  applicationCount: number;
  maxFreshness: Date | null;
}

interface AiScoreAggResult {
  averageScore: number | null;
  minScore: number | null;
  maxScore: number | null;
  scoredCount: number;
  maxEvaluatedAt: Date | null;
}

interface AiTelemetryFacetResult {
  stats: Array<{
    totalRequests: number;
    successCount: number;
    failureCount: number;
    averageMs: number | null;
    minMs: number | null;
    maxMs: number | null;
    maxOccurredAt: Date | null;
  }>;
  errorsByCode: Array<{
    _id: string;
    count: number;
  }>;
  modelUsage: Array<{
    modelName: string;
    modelVersion: string | null;
    requestCount: number;
    tokenCount: number;
  }>;
}

interface AiCalibrationAggResult {
  totalEvaluationsReviewed: number;
  totalOverrides: number;
  sampleSize: number;
  meanAbsoluteScoreDelta: number | null;
  averageSignedScoreDelta: number | null;
  totalHiredCount: number;
  hiredFromStrongOrGoodFitCount: number;
  maxEvaluatedAt: Date | null;
}

interface LatencyPercentileRow {
  latencyMs: number;
}

// ============================================================================
// Pure Helper Functions
// ============================================================================

function requireNonEmptyString(value: string, fieldName: string): string {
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

function normalizeUpperList(
  values: readonly string[] | undefined,
  optionName: string,
): string[] | null {
  if (values === undefined) {
    return null;
  }
  const normalized = Array.from(
    new Set(values.map((v) => v.trim().toUpperCase()).filter((v) => v.length > 0)),
  );
  if (normalized.length === 0) {
    throw new Error(`Invalid ${optionName}: must contain at least one non-empty value.`);
  }
  return normalized;
}

function normalizeStageOrder(stageOrder: readonly string[] | undefined): string[] | null {
  if (stageOrder === undefined) {
    return null;
  }
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const stage of stageOrder) {
    const trimmed = stage.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  if (normalized.length === 0) {
    throw new Error('Invalid stageOrder: must contain at least one non-empty stage name.');
  }
  return normalized;
}

function requireConfiguredValues(
  values: string[] | null,
  optionName: string,
  methodName: string,
): string[] {
  if (values === null) {
    throw new Error(
      `Missing required repository configuration "${optionName}" for ${methodName}(). ` +
        'Canonical upstream classification values are not yet defined.',
    );
  }
  return values;
}

function safeRate(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) {
    return null;
  }
  if (numerator < 0) {
    return null;
  }
  const rate = numerator / denominator;
  return Number.isFinite(rate) ? rate : null;
}

function parseDateBound(raw: string, bound: 'from' | 'to'): Date {
  const trimmed = raw.trim();
  const isoValue = ISO_DATE_ONLY_PATTERN.test(trimmed)
    ? bound === 'from'
      ? `${trimmed}T00:00:00.000Z`
      : `${trimmed}T23:59:59.999Z`
    : trimmed;

  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid dateRange.${bound}: "${trimmed}" is not a valid date.`);
  }
  return parsed;
}

function buildDateQuery(
  dateRange: AnalyticsDateRangeFilter | undefined,
): { $gte?: Date; $lte?: Date } | null {
  if (!dateRange) {
    return null;
  }

  const fromRaw = normalizeOptionalString(dateRange.from);
  const toRaw = normalizeOptionalString(dateRange.to);

  if (fromRaw === undefined && toRaw === undefined) {
    return null;
  }

  const query: { $gte?: Date; $lte?: Date } = {};
  if (fromRaw !== undefined) {
    query.$gte = parseDateBound(fromRaw, 'from');
  }
  if (toRaw !== undefined) {
    query.$lte = parseDateBound(toRaw, 'to');
  }

  if (query.$gte && query.$lte && query.$gte.getTime() > query.$lte.getTime()) {
    throw new Error('Invalid dateRange: "from" must be earlier than or equal to "to".');
  }

  return query;
}

function parseRequiredDate(value: string, fieldName: string): Date {
  const parsed = new Date(value.trim());
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${fieldName}: "${value}" is not a valid ISO timestamp.`);
  }
  return parsed;
}

function maxDate(dates: Array<Date | null | undefined>): Date | null {
  let latest: Date | null = null;
  for (const candidate of dates) {
    if (!candidate) {
      continue;
    }
    if (!latest || candidate.getTime() > latest.getTime()) {
      latest = candidate;
    }
  }
  return latest;
}

function normalizeAppliedFilters(
  filters: Omit<AnalyticsFilters, 'dateRange'> | undefined,
): AnalyticsFilters | undefined {
  if (!filters) {
    return undefined;
  }

  const normalized: AnalyticsFilters = {};
  const companyId = normalizeOptionalString(filters.companyId);
  const jobId = normalizeOptionalString(filters.jobId);
  const departmentId = normalizeOptionalString(filters.departmentId);
  const recruiterId = normalizeOptionalString(filters.recruiterId);
  const sourcingChannel = normalizeOptionalString(filters.sourcingChannel);
  const workMode = normalizeOptionalString(filters.workMode);
  const requisitionStatus = normalizeOptionalString(filters.requisitionStatus);

  if (companyId !== undefined) normalized.companyId = companyId;
  if (jobId !== undefined) normalized.jobId = jobId;
  if (departmentId !== undefined) normalized.departmentId = departmentId;
  if (recruiterId !== undefined) normalized.recruiterId = recruiterId;
  if (sourcingChannel !== undefined) normalized.sourcingChannel = sourcingChannel;
  if (workMode !== undefined) normalized.workMode = workMode;
  if (requisitionStatus !== undefined) normalized.requisitionStatus = requisitionStatus;

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

function mapExportJobToDto(doc: AnalyticsExportJobDocument): AnalyticsExportJob {
  return {
    exportId: doc.exportId,
    format: doc.format,
    requestedDateRange: {
      from: doc.requestedDateRange.from,
      to: doc.requestedDateRange.to,
    },
    status: doc.status,
    requestedAt: doc.requestedAt.toISOString(),
    completedAt: doc.completedAt ? doc.completedAt.toISOString() : null,
    failureReason: doc.failureReason ?? null,
  };
}

function mapExportAuditToDto(doc: AnalyticsExportAuditDocument): AnalyticsExportAuditRecord {
  const requester: ExportRequester = { userId: doc.requester.userId };
  if (doc.requester.name !== undefined) {
    requester.name = doc.requester.name;
  }
  if (doc.requester.email !== undefined) {
    requester.email = doc.requester.email;
  }

  const record: AnalyticsExportAuditRecord = {
    exportId: doc.exportId,
    requester,
    timestamp: doc.timestamp.toISOString(),
    format: doc.format,
    status: doc.status,
  };

  if (doc.requestedDateRange) {
    record.requestedDateRange = {
      from: doc.requestedDateRange.from,
      to: doc.requestedDateRange.to,
    };
  }

  if (doc.failureReason !== undefined && doc.failureReason !== null) {
    record.failureReason = doc.failureReason;
  }

  return record;
}

// ============================================================================
// Repository Implementation
// ============================================================================

/**
 * Tenant-scoped MongoDB/Mongoose implementation of {@link AnalyticsRepository}.
 * Every read, aggregation, insert, and update is unconditionally constrained to
 * the authenticated `tenantId` passed to the constructor. `filters.companyId`
 * strictly narrows results within that tenant and never replaces `tenantId`.
 */
export class MongooseAnalyticsRepository implements AnalyticsRepository {
  private readonly tenantId: string;
  private readonly excludePausedDuration: boolean;
  private readonly stageOrder: string[] | null;
  private readonly openRequisitionStatuses: string[] | null;
  private readonly strongOrGoodFitTiers: string[] | null;
  private readonly hiredOutcomeValues: string[] | null;
  private readonly gapStatusValues: string[] | null;
  private readonly now: () => Date;
  private readonly generateExportId: () => string;

  constructor(tenantId: string, options?: MongooseAnalyticsRepositoryOptions) {
    this.tenantId = requireNonEmptyString(tenantId, 'tenantId');
    this.excludePausedDuration = options?.excludePausedDuration ?? true;
    this.stageOrder = normalizeStageOrder(options?.stageOrder);
    this.openRequisitionStatuses = normalizeUpperList(
      options?.openRequisitionStatuses,
      'openRequisitionStatuses',
    );
    this.strongOrGoodFitTiers = normalizeUpperList(
      options?.strongOrGoodFitTiers,
      'strongOrGoodFitTiers',
    );
    this.hiredOutcomeValues = normalizeUpperList(
      options?.hiredOutcomeValues,
      'hiredOutcomeValues',
    );
    this.gapStatusValues = normalizeUpperList(options?.gapStatusValues, 'gapStatusValues');
    this.now = options?.now ?? (() => new Date());
    this.generateExportId = options?.generateExportId ?? (() => randomUUID());
  }

  /**
   * Builds a base MongoDB filter anchored on `this.tenantId`.
   * Optional scope filters (including `companyId`) only narrow within the tenant.
   */
  private buildScopeMatch(filters?: AnalyticsFilters): Record<string, unknown> {
    const match: Record<string, unknown> = { tenantId: this.tenantId };
    if (!filters) {
      return match;
    }

    const companyId = normalizeOptionalString(filters.companyId);
    const jobId = normalizeOptionalString(filters.jobId);
    const departmentId = normalizeOptionalString(filters.departmentId);
    const recruiterId = normalizeOptionalString(filters.recruiterId);
    const sourcingChannel = normalizeOptionalString(filters.sourcingChannel);
    const workMode = normalizeOptionalString(filters.workMode);
    const requisitionStatus = normalizeOptionalString(filters.requisitionStatus);

    if (companyId !== undefined) match.companyId = companyId;
    if (jobId !== undefined) match.jobId = jobId;
    if (departmentId !== undefined) match.departmentId = departmentId;
    if (recruiterId !== undefined) match.recruiterId = recruiterId;
    if (sourcingChannel !== undefined) match.sourcingChannel = sourcingChannel;
    if (workMode !== undefined) match.workMode = workMode;
    if (requisitionStatus !== undefined) match.requisitionStatus = requisitionStatus;

    return match;
  }

  private buildDatedMatch(dateField: string, filters?: AnalyticsFilters): Record<string, unknown> {
    const match = this.buildScopeMatch(filters);
    const dateQuery = buildDateQuery(filters?.dateRange);
    if (dateQuery) {
      match[dateField] = dateQuery;
    }
    return match;
  }

  private async computeLatencyP95Ms(
    match: Record<string, unknown>,
    totalRequests: number,
  ): Promise<number | null> {
    if (totalRequests <= 0) {
      return null;
    }

    const skipCount = Math.max(0, Math.ceil(0.95 * totalRequests) - 1);
    const rows = await AIOperationalMetricModel.aggregate<LatencyPercentileRow>([
      { $match: match },
      { $sort: { latencyMs: 1 } },
      { $skip: skipCount },
      { $limit: 1 },
      { $project: { _id: 0, latencyMs: 1 } },
    ]).exec();

    return rows[0]?.latencyMs ?? null;
  }

  private async queryTelemetryFacet(
    match: Record<string, unknown>,
  ): Promise<AiTelemetryFacetResult> {
    const pipeline: PipelineStage[] = [
      { $match: match },
      {
        $facet: {
          stats: [
            {
              $group: {
                _id: null,
                totalRequests: { $sum: 1 },
                successCount: { $sum: { $cond: [{ $eq: ['$succeeded', true] }, 1, 0] } },
                failureCount: { $sum: { $cond: [{ $eq: ['$succeeded', false] }, 1, 0] } },
                averageMs: { $avg: '$latencyMs' },
                minMs: { $min: '$latencyMs' },
                maxMs: { $max: '$latencyMs' },
                maxOccurredAt: { $max: '$occurredAt' },
              },
            },
          ],
          errorsByCode: [
            {
              $match: {
                succeeded: false,
                errorCode: { $type: 'string' },
              },
            },
            {
              $group: {
                _id: '$errorCode',
                count: { $sum: 1 },
              },
            },
          ],
          modelUsage: [
            {
              $group: {
                _id: {
                  modelName: '$modelName',
                  modelVersion: { $ifNull: ['$modelVersion', null] },
                },
                requestCount: { $sum: 1 },
                tokenCount: { $sum: '$tokenCount' },
              },
            },
            {
              $project: {
                _id: 0,
                modelName: '$_id.modelName',
                modelVersion: '$_id.modelVersion',
                requestCount: 1,
                tokenCount: 1,
              },
            },
            { $sort: { requestCount: -1, modelName: 1 } },
          ],
        },
      },
    ];

    const [facet] = await AIOperationalMetricModel.aggregate<AiTelemetryFacetResult>(
      pipeline,
    ).exec();

    return (
      facet ?? {
        stats: [],
        errorsByCode: [],
        modelUsage: [],
      }
    );
  }

  private async buildLatencyMetrics(
    match: Record<string, unknown>,
    stats: AiTelemetryFacetResult['stats'][number] | undefined,
  ): Promise<LatencyMetrics> {
    if (!stats || stats.totalRequests <= 0) {
      return {
        averageMs: null,
        minMs: null,
        maxMs: null,
        p95Ms: null,
      };
    }

    const p95Ms = await this.computeLatencyP95Ms(match, stats.totalRequests);
    return {
      averageMs: stats.averageMs,
      minMs: stats.minMs,
      maxMs: stats.maxMs,
      p95Ms,
    };
  }

  // --------------------------------------------------------------------------
  // Analytics query methods
  // --------------------------------------------------------------------------

  async getRecruitmentOverview(filters?: AnalyticsFilters): Promise<RecruitmentOverviewMetrics> {
    const jobMatch = this.buildDatedMatch('publishedAt', filters);
    // DimJob does not carry sourcingChannel; strip it only for job count if present.
    delete jobMatch.sourcingChannel;

    const appMatch = this.buildDatedMatch('applicationSubmittedAt', filters);

    const [totalJobs, jobFreshnessDoc, appRows] = await Promise.all([
      DimJobModel.countDocuments(jobMatch).exec(),
      DimJobModel.findOne(jobMatch, { lastSyncedAtUtc: 1 })
        .sort({ lastSyncedAtUtc: -1 })
        .exec(),
      FactApplicationMetricsModel.aggregate<OverviewAggResult>([
        { $match: appMatch },
        {
          $group: {
            _id: null,
            candidateIds: { $addToSet: '$candidateId' },
            totalApplications: { $sum: 1 },
            totalHires: {
              $sum: {
                $cond: [{ $eq: [{ $type: '$hiredAt' }, 'date'] }, 1, 0],
              },
            },
            maxFreshness: { $max: '$dataFreshnessAtUtc' },
          },
        },
        {
          $project: {
            _id: 0,
            totalCandidates: { $size: '$candidateIds' },
            totalApplications: 1,
            totalHires: 1,
            maxFreshness: 1,
          },
        },
      ]).exec(),
    ]);

    const appSummary = appRows[0];
    const totalApplications = appSummary?.totalApplications ?? 0;
    const freshness = maxDate([jobFreshnessDoc?.lastSyncedAtUtc, appSummary?.maxFreshness]);

    const result: RecruitmentOverviewMetrics = {
      totalJobs,
      totalCandidates: appSummary?.totalCandidates ?? 0,
      totalApplications,
      totalHires: appSummary?.totalHires ?? 0,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        uniqueApplicationCount: totalApplications,
      },
    };

    if (freshness) {
      result.dataFreshnessAtUtc = freshness.toISOString();
    }

    return result;
  }

  async getRecruitmentFunnel(filters?: AnalyticsFilters): Promise<RecruitmentFunnelAnalytics> {
    const appMatch = this.buildDatedMatch('applicationSubmittedAt', filters);

    const [summaryRows, stageRows] = await Promise.all([
      FactApplicationMetricsModel.aggregate<FunnelSummaryAggResult>([
        { $match: appMatch },
        {
          $group: {
            _id: null,
            totalApplications: { $sum: 1 },
            totalHires: {
              $sum: { $cond: [{ $eq: [{ $type: '$hiredAt' }, 'date'] }, 1, 0] },
            },
            shortlistedCount: {
              $sum: { $cond: [{ $eq: [{ $type: '$shortlistedAt' }, 'date'] }, 1, 0] },
            },
            applicationsReachingOfferExtendedCount: {
              $sum: { $cond: [{ $eq: [{ $type: '$offerExtendedAt' }, 'date'] }, 1, 0] },
            },
            applicationsMarkedHiredCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: [{ $type: '$offerExtendedAt' }, 'date'] },
                      { $eq: [{ $type: '$hiredAt' }, 'date'] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            maxFreshness: { $max: '$dataFreshnessAtUtc' },
          },
        },
      ]).exec(),
      FactApplicationMetricsModel.aggregate<FunnelStageAggResult>([
        { $match: appMatch },
        {
          $project: {
            applicationId: 1,
            stages: {
              $cond: [
                { $gt: [{ $size: '$stageHistory' }, 0] },
                '$stageHistory.stageName',
                ['$currentStage'],
              ],
            },
          },
        },
        { $unwind: '$stages' },
        {
          $group: {
            _id: { stageName: '$stages', applicationId: '$applicationId' },
          },
        },
        {
          $group: {
            _id: '$_id.stageName',
            applicationCount: { $sum: 1 },
          },
        },
      ]).exec(),
    ]);

    const summary = summaryRows[0];
    const totalApplications = summary?.totalApplications ?? 0;
    const totalHires = summary?.totalHires ?? 0;
    const shortlistedCount = summary?.shortlistedCount ?? 0;
    const offerExtendedCount = summary?.applicationsReachingOfferExtendedCount ?? 0;
    const offerHiredCount = summary?.applicationsMarkedHiredCount ?? 0;

    // Do not invent a pipeline sequence from counts or alphabetical ordering.
    // Only compute step-to-step conversion rates when an explicit canonical stageOrder is provided.
    let stages: FunnelStageMetric[];
    if (this.stageOrder) {
      const countsByStage = new Map<string, number>();
      for (const row of stageRows) {
        countsByStage.set(row._id, row.applicationCount);
      }

      stages = this.stageOrder.map((stageName, index) => {
        const applicationCount = countsByStage.get(stageName) ?? 0;
        const previousStageName = index > 0 ? this.stageOrder?.[index - 1] : undefined;
        const previousCount =
          previousStageName !== undefined ? (countsByStage.get(previousStageName) ?? 0) : null;
        return {
          stageName,
          applicationCount,
          conversionRate:
            previousCount !== null ? safeRate(applicationCount, previousCount) : null,
        };
      });
    } else {
      stages = stageRows.map((row) => ({
        stageName: row._id,
        applicationCount: row.applicationCount,
        conversionRate: null,
      }));
    }

    const result: RecruitmentFunnelAnalytics = {
      stages,
      totalApplications,
      // Overall conversion uses total hires / total applications independently of stageHistory.
      overallConversionRate: safeRate(totalHires, totalApplications),
      shortlistConversionRate: safeRate(shortlistedCount, totalApplications),
      offerAcceptance: {
        applicationsReachingOfferExtendedCount: offerExtendedCount,
        applicationsMarkedHiredCount: offerHiredCount,
        acceptanceRate: safeRate(offerHiredCount, offerExtendedCount),
      },
      deduplicationBasis: {
        uniqueApplicationIds: true,
        uniqueApplicationCount: totalApplications,
      },
    };

    if (summary?.maxFreshness) {
      result.dataFreshnessAtUtc = summary.maxFreshness.toISOString();
    }

    return result;
  }

  async getRecruiterPerformance(
    filters?: AnalyticsFilters,
  ): Promise<RecruiterPerformanceAnalytics> {
    const openStatuses = requireConfiguredValues(
      this.openRequisitionStatuses,
      'openRequisitionStatuses',
      'getRecruiterPerformance',
    );

    // Preserve existing sourcingChannel semantics: DimJob does not store sourcingChannel.
    const jobScopeMatch = this.buildScopeMatch(filters);
    delete jobScopeMatch.sourcingChannel;
    if (jobScopeMatch.recruiterId === undefined) {
      jobScopeMatch.recruiterId = { $type: 'string' };
    }

    const dateQuery = buildDateQuery(filters?.dateRange);

    // Separate date semantics for open/published requisitions vs. filled positions so a job
    // published before the range but filled within the range still counts in positionsFilledCount.
    const assignedJobMatch: Record<string, unknown> = {
      ...jobScopeMatch,
      ...(dateQuery ? { publishedAt: dateQuery } : {}),
    };

    const filledJobMatch: Record<string, unknown> = {
      ...jobScopeMatch,
      filledAt: dateQuery ?? { $type: 'date' },
    };

    const appMatch = this.buildDatedMatch('applicationSubmittedAt', filters);
    if (appMatch.recruiterId === undefined) {
      appMatch.recruiterId = { $type: 'string' };
    }

    const [assignedJobRows, filledJobRows, appRows] = await Promise.all([
      DimJobModel.aggregate<RecruiterAssignedJobAggResult>([
        { $match: assignedJobMatch },
        {
          $group: {
            _id: '$recruiterId',
            // Open Requisitions Owned: count only requisitions in confirmed open statuses.
            // Use nested $cond so non-string/missing requisitionStatus values never reach $toUpper.
            assignedJobsCount: {
              $sum: {
                $cond: [
                  {
                    $cond: [
                      { $eq: [{ $type: '$requisitionStatus' }, 'string'] },
                      { $in: [{ $toUpper: '$requisitionStatus' }, openStatuses] },
                      false,
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            maxFreshness: { $max: '$lastSyncedAtUtc' },
          },
        },
      ]).exec(),
      DimJobModel.aggregate<RecruiterFilledJobAggResult>([
        { $match: filledJobMatch },
        {
          $group: {
            _id: '$recruiterId',
            // Sum requisition headcount only when the job document is marked filled (filledAt set).
            // Limitation: DimJob has no partial-fill field, so partially filled open jobs are excluded.
            positionsFilledCount: {
              $sum: { $ifNull: ['$headcount', 1] },
            },
            maxFreshness: { $max: '$lastSyncedAtUtc' },
          },
        },
      ]).exec(),
      FactApplicationMetricsModel.aggregate<RecruiterAppAggResult>([
        { $match: appMatch },
        {
          $group: {
            _id: '$recruiterId',
            applicationsHandledCount: { $sum: 1 },
            applicationsReviewedCount: {
              $sum: { $cond: [{ $eq: ['$wasReviewedByRecruiter', true] }, 1, 0] },
            },
            interviewsCount: { $sum: '$interviewsCount' },
            interviewsCoordinatedCount: { $sum: '$interviewsCoordinatedCount' },
            hiresCount: {
              $sum: { $cond: [{ $eq: [{ $type: '$hiredAt' }, 'date'] }, 1, 0] },
            },
            averageStageResponseTimeHours: { $avg: '$stageResponseTimeHours' },
            slaTrackedCount: {
              $sum: { $cond: [{ $eq: [{ $type: '$slaMet' }, 'bool'] }, 1, 0] },
            },
            slaMetCount: {
              $sum: { $cond: [{ $eq: ['$slaMet', true] }, 1, 0] },
            },
            maxFreshness: { $max: '$dataFreshnessAtUtc' },
          },
        },
      ]).exec(),
    ]);

    const assignedByRecruiter = new Map<string, RecruiterAssignedJobAggResult>();
    for (const row of assignedJobRows) {
      assignedByRecruiter.set(row._id, row);
    }

    const filledByRecruiter = new Map<string, RecruiterFilledJobAggResult>();
    for (const row of filledJobRows) {
      filledByRecruiter.set(row._id, row);
    }

    const appsByRecruiter = new Map<string, RecruiterAppAggResult>();
    for (const row of appRows) {
      appsByRecruiter.set(row._id, row);
    }

    const recruiterIds = Array.from(
      new Set([
        ...assignedByRecruiter.keys(),
        ...filledByRecruiter.keys(),
        ...appsByRecruiter.keys(),
      ]),
    ).sort();

    // Resolve recruiter names across historical/filled jobs without date filtering,
    // strictly scoped to tenantId (and companyId when supplied).
    const namesByRecruiter = new Map<string, string>();
    if (recruiterIds.length > 0) {
      const nameMatch: Record<string, unknown> = {
        tenantId: this.tenantId,
        recruiterId: { $in: recruiterIds },
        recruiterName: { $type: 'string' },
      };
      const companyId = normalizeOptionalString(filters?.companyId);
      if (companyId !== undefined) {
        nameMatch.companyId = companyId;
      }

      const nameRows = await DimJobModel.aggregate<RecruiterNameAggResult>([
        { $match: nameMatch },
        { $sort: { lastSyncedAtUtc: -1 } },
        {
          $group: {
            _id: '$recruiterId',
            recruiterName: { $first: '$recruiterName' },
          },
        },
      ]).exec();

      for (const row of nameRows) {
        namesByRecruiter.set(row._id, row.recruiterName);
      }
    }

    const freshnessDates: Array<Date | null | undefined> = [];
    const recruiters: RecruiterPerformanceMetric[] = recruiterIds.map((recruiterId) => {
      const assigned = assignedByRecruiter.get(recruiterId);
      const filled = filledByRecruiter.get(recruiterId);
      const app = appsByRecruiter.get(recruiterId);
      freshnessDates.push(assigned?.maxFreshness, filled?.maxFreshness, app?.maxFreshness);

      const slaTracked = app?.slaTrackedCount ?? 0;
      const slaMet = app?.slaMetCount ?? 0;

      return {
        recruiterId,
        recruiterName: namesByRecruiter.get(recruiterId) ?? recruiterId,
        assignedJobsCount: assigned?.assignedJobsCount ?? 0,
        applicationsHandledCount: app?.applicationsHandledCount ?? 0,
        interviewsCount: app?.interviewsCount ?? 0,
        hiresCount: app?.hiresCount ?? 0,
        applicationsReviewedCount: app?.applicationsReviewedCount ?? 0,
        interviewsCoordinatedCount: app?.interviewsCoordinatedCount ?? 0,
        positionsFilledCount: filled?.positionsFilledCount ?? 0,
        averageStageResponseTimeHours: app?.averageStageResponseTimeHours ?? null,
        slaComplianceRate: safeRate(slaMet, slaTracked),
      };
    });

    const latestFreshness = maxDate(freshnessDates);
    const result: RecruiterPerformanceAnalytics = {
      recruiters,
      deduplicationBasis: {
        uniqueApplicationIds: true,
      },
    };

    if (latestFreshness) {
      result.dataFreshnessAtUtc = latestFreshness.toISOString();
    }

    return result;
  }

  async getTimeToHire(filters?: AnalyticsFilters): Promise<TimeToHireAnalytics> {
    const hiredMatch = this.buildDatedMatch('hiredAt', filters);
    if (hiredMatch.hiredAt === undefined) {
      hiredMatch.hiredAt = { $type: 'date' };
    }
    hiredMatch.jobPublishedAt = { $type: 'date' };

    const stageMatch = this.buildDatedMatch('applicationSubmittedAt', filters);

    const [hireRows, stageRows] = await Promise.all([
      FactApplicationMetricsModel.aggregate<TimeToHireSummaryAggResult>([
        { $match: hiredMatch },
        {
          $project: {
            dataFreshnessAtUtc: 1,
            rawDurationMs: { $subtract: ['$hiredAt', '$jobPublishedAt'] },
            pausedMs: this.excludePausedDuration ? { $ifNull: ['$jobPausedDurationMs', 0] } : 0,
          },
        },
        {
          $project: {
            dataFreshnessAtUtc: 1,
            rawDurationMs: 1,
            pausedMs: 1,
            netDurationMs: { $subtract: ['$rawDurationMs', '$pausedMs'] },
          },
        },
        // Exclude invalid negative sequences (hiredAt < jobPublishedAt, negative pausedMs,
        // or pausedMs > rawDurationMs) instead of coercing them to 0.
        {
          $match: {
            rawDurationMs: { $gte: 0 },
            pausedMs: { $gte: 0 },
            netDurationMs: { $gte: 0 },
          },
        },
        {
          $group: {
            _id: null,
            averageHiringDurationDays: { $avg: { $divide: ['$netDurationMs', MS_PER_DAY] } },
            totalHiresMeasured: { $sum: 1 },
            maxFreshness: { $max: '$dataFreshnessAtUtc' },
          },
        },
      ]).exec(),
      FactApplicationMetricsModel.aggregate<StageDurationAggResult>([
        { $match: stageMatch },
        { $unwind: '$stageHistory' },
        {
          $match: {
            'stageHistory.enteredAt': { $type: 'date' },
            'stageHistory.exitedAt': { $type: 'date' },
          },
        },
        {
          $project: {
            stageName: '$stageHistory.stageName',
            durationMs: { $subtract: ['$stageHistory.exitedAt', '$stageHistory.enteredAt'] },
          },
        },
        // Exclude invalid negative stage transitions (exitedAt < enteredAt).
        {
          $match: {
            durationMs: { $gte: 0 },
          },
        },
        {
          $group: {
            _id: '$stageName',
            averageDurationDays: { $avg: { $divide: ['$durationMs', MS_PER_DAY] } },
            sampleSize: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).exec(),
    ]);

    const hireSummary = hireRows[0];
    const totalHiresMeasured = hireSummary?.totalHiresMeasured ?? 0;

    const stageDurations: StageDurationMetric[] = stageRows.map((row) => ({
      stageName: row._id,
      averageDurationDays: row.averageDurationDays,
      sampleSize: row.sampleSize,
    }));

    const result: TimeToHireAnalytics = {
      averageHiringDurationDays: hireSummary?.averageHiringDurationDays ?? null,
      totalHiresMeasured,
      stageDurations,
      excludesPausedDuration: this.excludePausedDuration,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        uniqueApplicationCount: totalHiresMeasured,
      },
    };

    if (hireSummary?.maxFreshness) {
      result.dataFreshnessAtUtc = hireSummary.maxFreshness.toISOString();
    }

    return result;
  }

  async getTimeToScreen(filters?: AnalyticsFilters): Promise<TimeToScreenAnalytics> {
    const match = this.buildDatedMatch('applicationSubmittedAt', filters);
    // Only include canonical screened applications with both valid BSON Date timestamps.
    match.firstHumanReviewAt = { $type: 'date' };
    if (match.applicationSubmittedAt === undefined) {
      match.applicationSubmittedAt = { $type: 'date' };
    }

    const rows = await FactApplicationMetricsModel.aggregate<TimeToScreenSummaryAggResult>([
      { $match: match },
      {
        $project: {
          dataFreshnessAtUtc: 1,
          durationMs: { $subtract: ['$firstHumanReviewAt', '$applicationSubmittedAt'] },
        },
      },
      // Exclude invalid negative durations (firstHumanReviewAt < applicationSubmittedAt).
      {
        $match: {
          durationMs: { $gte: 0 },
        },
      },
      {
        $group: {
          _id: null,
          averageTimeToScreenDays: { $avg: { $divide: ['$durationMs', MS_PER_DAY] } },
          screenedApplicationsCount: { $sum: 1 },
          maxFreshness: { $max: '$dataFreshnessAtUtc' },
        },
      },
    ]).exec();

    const summary = rows[0];
    const screenedApplicationsCount = summary?.screenedApplicationsCount ?? 0;

    const result: TimeToScreenAnalytics = {
      averageTimeToScreenDays: summary?.averageTimeToScreenDays ?? null,
      screenedApplicationsCount,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        uniqueApplicationCount: screenedApplicationsCount,
      },
    };

    if (summary?.maxFreshness) {
      result.dataFreshnessAtUtc = summary.maxFreshness.toISOString();
    }

    return result;
  }

  async getRequisitionAging(filters?: AnalyticsFilters): Promise<RequisitionAgingAnalytics> {
    const openStatuses = requireConfiguredValues(
      this.openRequisitionStatuses,
      'openRequisitionStatuses',
      'getRequisitionAging',
    );

    const asOfUtc = this.now();
    if (!(asOfUtc instanceof Date) || Number.isNaN(asOfUtc.getTime())) {
      throw new Error('Invalid repository clock timestamp: expected a valid Date.');
    }

    // Preserve existing sourcingChannel semantics: DimJob does not store sourcingChannel.
    const match = this.buildDatedMatch('publishedAt', filters);
    delete match.sourcingChannel;
    if (match.publishedAt === undefined) {
      match.publishedAt = { $type: 'date' };
    }
    // Exclude filled or closed requisitions even if their status is configured as open.
    match.filledAt = { $eq: null };
    match.closedAt = { $eq: null };

    const rows = await DimJobModel.aggregate<RequisitionAgingRowAggResult>([
      { $match: match },
      {
        $match: {
          $expr: {
            $cond: [
              { $eq: [{ $type: '$requisitionStatus' }, 'string'] },
              { $in: [{ $toUpper: '$requisitionStatus' }, openStatuses] },
              false,
            ],
          },
        },
      },
      {
        $project: {
          jobId: 1,
          title: 1,
          departmentId: 1,
          requisitionStatus: 1,
          publishedAt: 1,
          lastSyncedAtUtc: 1,
          rawDurationMs: { $subtract: [asOfUtc, '$publishedAt'] },
          hasValidPausedDuration: this.excludePausedDuration
            ? {
                $or: [
                  { $eq: [{ $ifNull: ['$pausedDurationMs', null] }, null] },
                  { $isNumber: '$pausedDurationMs' },
                ],
              }
            : true,
          pausedMs: this.excludePausedDuration ? { $ifNull: ['$pausedDurationMs', 0] } : 0,
        },
      },
      {
        $match: {
          hasValidPausedDuration: true,
        },
      },
      {
        $project: {
          jobId: 1,
          title: 1,
          departmentId: 1,
          requisitionStatus: 1,
          publishedAt: 1,
          lastSyncedAtUtc: 1,
          rawDurationMs: 1,
          pausedMs: 1,
          netDurationMs: { $subtract: ['$rawDurationMs', '$pausedMs'] },
        },
      },
      // Exclude negative/NaN durations instead of clamping to 0. Do not read pauseIntervals.
      {
        $match: {
          rawDurationMs: { $gte: 0 },
          pausedMs: { $gte: 0 },
          netDurationMs: { $gte: 0 },
        },
      },
      {
        $project: {
          _id: 0,
          jobId: 1,
          title: 1,
          departmentId: 1,
          requisitionStatus: 1,
          publishedAt: 1,
          lastSyncedAtUtc: 1,
          ageDays: { $divide: ['$netDurationMs', MS_PER_DAY] },
        },
      },
      { $sort: { ageDays: -1, jobId: 1 } },
    ]).exec();

    const requisitions: RequisitionAgingItem[] = rows.map((row) => {
      const item: RequisitionAgingItem = {
        jobId: row.jobId,
        status: row.requisitionStatus,
        publishedAt: row.publishedAt.toISOString(),
        ageDays: row.ageDays,
        excludesPausedDuration: this.excludePausedDuration,
      };
      if (row.title !== undefined) {
        item.jobTitle = row.title;
      }
      if (row.departmentId !== undefined) {
        item.departmentId = row.departmentId;
      }
      return item;
    });

    const totalOpenRequisitions = requisitions.length;
    const averageAgeDays =
      totalOpenRequisitions > 0
        ? requisitions.reduce((sum, item) => sum + item.ageDays, 0) / totalOpenRequisitions
        : null;
    const latestFreshness = maxDate(rows.map((row) => row.lastSyncedAtUtc));

    const result: RequisitionAgingAnalytics = {
      averageAgeDays,
      totalOpenRequisitions,
      requisitions,
    };

    if (latestFreshness) {
      result.dataFreshnessAtUtc = latestFreshness.toISOString();
    }

    return result;
  }

  async getSourcingChannelEffectiveness(
    filters?: AnalyticsFilters,
  ): Promise<SourcingChannelAnalytics> {
    const match = this.buildDatedMatch('applicationSubmittedAt', filters);

    const rows = await FactApplicationMetricsModel.aggregate<SourcingChannelAggResult>([
      { $match: match },
      // Deterministically retain the freshest record if duplicate applicationId rows ever exist.
      { $sort: { dataFreshnessAtUtc: -1, _id: 1 } },
      // Defensively collapse to one row per canonical applicationId before running $lookup.
      {
        $group: {
          _id: '$applicationId',
          tenantId: { $first: '$tenantId' },
          companyId: { $first: '$companyId' },
          applicationId: { $first: '$applicationId' },
          sourcingChannel: { $first: '$sourcingChannel' },
          shortlistedAt: { $first: '$shortlistedAt' },
          hiredAt: { $first: '$hiredAt' },
          dataFreshnessAtUtc: { $first: '$dataFreshnessAtUtc' },
        },
      },
      {
        $lookup: {
          from: FactAICalibrationModel.collection.name,
          let: {
            tenantId: '$tenantId',
            companyId: '$companyId',
            applicationId: '$applicationId',
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$tenantId', '$$tenantId'] },
                    { $eq: ['$companyId', '$$companyId'] },
                    { $eq: ['$applicationId', '$$applicationId'] },
                    { $eq: ['$isLatestActive', true] },
                  ],
                },
              },
            },
            { $sort: { evaluatedAt: -1 } },
            { $limit: 1 },
            { $project: { _id: 0, compositeScore: 1, evaluatedAt: 1 } },
          ],
          as: 'activeEvaluations',
        },
      },
      {
        $project: {
          channel: {
            $let: {
              vars: {
                trimmed: {
                  $cond: [
                    { $eq: [{ $type: '$sourcingChannel' }, 'string'] },
                    { $trim: { input: '$sourcingChannel' } },
                    '',
                  ],
                },
              },
              in: {
                $cond: [{ $gt: [{ $strLenCP: '$$trimmed' }, 0] }, '$$trimmed', 'UNSPECIFIED'],
              },
            },
          },
          isShortlisted: { $cond: [{ $eq: [{ $type: '$shortlistedAt' }, 'date'] }, 1, 0] },
          isHired: { $cond: [{ $eq: [{ $type: '$hiredAt' }, 'date'] }, 1, 0] },
          validCompositeScore: {
            $let: {
              vars: { activeEval: { $arrayElemAt: ['$activeEvaluations', 0] } },
              in: {
                $cond: [
                  {
                    $and: [
                      { $isNumber: '$$activeEval.compositeScore' },
                      { $gt: ['$$activeEval.compositeScore', Number.NEGATIVE_INFINITY] },
                      { $lt: ['$$activeEval.compositeScore', Number.POSITIVE_INFINITY] },
                    ],
                  },
                  '$$activeEval.compositeScore',
                  null,
                ],
              },
            },
          },
          dataFreshnessAtUtc: 1,
          evaluatedAt: {
            $let: {
              vars: { activeEval: { $arrayElemAt: ['$activeEvaluations', 0] } },
              in: '$$activeEval.evaluatedAt',
            },
          },
        },
      },
      {
        $group: {
          _id: '$channel',
          applicationCount: { $sum: 1 },
          shortlistedCount: { $sum: '$isShortlisted' },
          hiresCount: { $sum: '$isHired' },
          scoredApplicationsCount: {
            $sum: { $cond: [{ $ne: ['$validCompositeScore', null] }, 1, 0] },
          },
          averageAiMatchScore: { $avg: '$validCompositeScore' },
          maxAppFreshness: { $max: '$dataFreshnessAtUtc' },
          maxEvaluatedAt: { $max: '$evaluatedAt' },
        },
      },
      { $sort: { applicationCount: -1, _id: 1 } },
    ]).exec();

    const channels: SourcingChannelMetric[] = rows.map((row) => ({
      channel: row._id,
      applicationCount: row.applicationCount,
      shortlistedCount: row.shortlistedCount,
      hiresCount: row.hiresCount,
      conversionRate: safeRate(row.hiresCount, row.applicationCount),
      scoredApplicationsCount: row.scoredApplicationsCount,
      averageAiMatchScore:
        row.scoredApplicationsCount > 0 ? row.averageAiMatchScore : null,
    }));

    const totalApplications = channels.reduce((sum, item) => sum + item.applicationCount, 0);
    const freshness = maxDate(rows.flatMap((row) => [row.maxAppFreshness, row.maxEvaluatedAt]));

    const result: SourcingChannelAnalytics = {
      channels,
      totalApplications,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        latestActiveEvaluationsOnly: true,
        uniqueApplicationCount: totalApplications,
      },
    };

    if (freshness) {
      result.dataFreshnessAtUtc = freshness.toISOString();
    }

    return result;
  }

  async getSkillGaps(filters?: AnalyticsFilters): Promise<SkillGapAnalytics> {
    const gapStatuses = requireConfiguredValues(
      this.gapStatusValues,
      'gapStatusValues',
      'getSkillGaps',
    );

    const match = this.buildDatedMatch('evaluatedAt', filters);
    match.isLatestActiveEvaluation = true;

    const [facet] = await FactSkillGapOccurrenceModel.aggregate<SkillGapFacetResult>([
      { $match: match },
      // Use aggregation $type inside $expr (not query-level $type, which matches arrays containing
      // strings) so only documents whose entire gapStatus field is a non-empty string remain.
      {
        $match: {
          $expr: {
            $cond: [
              { $eq: [{ $type: '$gapStatus' }, 'string'] },
              { $gt: [{ $strLenCP: { $trim: { input: '$gapStatus' } } }, 0] },
              false,
            ],
          },
        },
      },
      {
        $facet: {
          overall: [
            {
              $group: {
                _id: null,
                applicationIds: { $addToSet: '$applicationId' },
                maxEvaluatedAt: { $max: '$evaluatedAt' },
              },
            },
            {
              $project: {
                _id: 0,
                evaluatedApplicationsCount: { $size: '$applicationIds' },
                maxEvaluatedAt: 1,
              },
            },
          ],
          bySkill: [
            { $sort: { evaluatedAt: -1, _id: 1 } },
            // Collapse to one row per distinct (skillId, candidateId) across all active evaluations,
            // including met/no-gap outcomes. A candidate with multiple applications/evaluations
            // is counted once in the denominator and at most once in the numerator.
            {
              $group: {
                _id: { skillId: '$skillId', candidateId: '$candidateId' },
                skillName: { $first: '$skillName' },
                evaluatedAt: { $first: '$evaluatedAt' },
                hasGap: {
                  $max: {
                    $cond: [
                      { $eq: [{ $type: '$gapStatus' }, 'string'] },
                      {
                        $cond: [
                          {
                            $in: [
                              { $toUpper: { $trim: { input: '$gapStatus' } } },
                              gapStatuses,
                            ],
                          },
                          1,
                          0,
                        ],
                      },
                      0,
                    ],
                  },
                },
              },
            },
            { $sort: { evaluatedAt: -1, _id: 1 } },
            {
              $group: {
                _id: '$_id.skillId',
                skillName: { $first: '$skillName' },
                evaluatedApplicantsCount: { $sum: 1 },
                occurrenceCount: { $sum: '$hasGap' },
              },
            },
            {
              $project: {
                _id: 0,
                skillId: '$_id',
                skillName: 1,
                evaluatedApplicantsCount: 1,
                occurrenceCount: 1,
              },
            },
            { $sort: { occurrenceCount: -1, skillName: 1 } },
          ],
        },
      },
    ]).exec();

    const overall = facet?.overall[0];
    const missingSkills: SkillGapItem[] = (facet?.bySkill ?? []).map((row) => ({
      skillId: row.skillId,
      skillName: row.skillName,
      occurrenceCount: row.occurrenceCount,
      evaluatedApplicantsCount: row.evaluatedApplicantsCount,
      prevalenceRate: safeRate(row.occurrenceCount, row.evaluatedApplicantsCount),
    }));

    const totalOccurrences = missingSkills.reduce((sum, item) => sum + item.occurrenceCount, 0);

    const result: SkillGapAnalytics = {
      missingSkills,
      totalOccurrences,
      evaluatedApplicationsCount: overall?.evaluatedApplicationsCount ?? 0,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        latestActiveEvaluationsOnly: true,
        uniqueApplicationCount: overall?.evaluatedApplicationsCount ?? 0,
      },
    };

    if (overall?.maxEvaluatedAt) {
      result.dataFreshnessAtUtc = overall.maxEvaluatedAt.toISOString();
    }

    return result;
  }

  /**
   * Application-level role readiness distribution over stored non-empty string labels.
   * Canonical readiness tiers and thresholds still require confirmation from DEV-17;
   * stored labels and casing are preserved without enum mapping or score inference.
   * Note: filters on non-empty `latestEvaluationId` on FactApplicationMetrics without
   * joining FactAICalibration.isLatestActive.
   */
  async getRoleReadinessDistribution(
    filters?: AnalyticsFilters,
  ): Promise<RoleReadinessDistributionAnalytics> {
    const match = this.buildDatedMatch('applicationSubmittedAt', filters);

    const rows = await FactApplicationMetricsModel.aggregate<RoleReadinessAggResult>([
      { $match: match },
      // Deterministically retain the freshest record if duplicate applicationId rows ever exist.
      { $sort: { dataFreshnessAtUtc: -1, _id: 1 } },
      // Defensively collapse to one row per canonical applicationId before filtering fields
      // so stale duplicate rows cannot resurrect cleared or invalidated values.
      {
        $group: {
          _id: '$applicationId',
          roleReadinessLevel: { $first: '$roleReadinessLevel' },
          latestEvaluationId: { $first: '$latestEvaluationId' },
          dataFreshnessAtUtc: { $first: '$dataFreshnessAtUtc' },
        },
      },
      // Use aggregation $type inside $expr (not query-level $type, which matches arrays
      // containing strings) so only documents whose entire roleReadinessLevel and
      // latestEvaluationId fields are non-empty strings remain.
      {
        $match: {
          $expr: {
            $and: [
              {
                $cond: [
                  { $eq: [{ $type: '$roleReadinessLevel' }, 'string'] },
                  { $gt: [{ $strLenCP: { $trim: { input: '$roleReadinessLevel' } } }, 0] },
                  false,
                ],
              },
              {
                $cond: [
                  { $eq: [{ $type: '$latestEvaluationId' }, 'string'] },
                  { $gt: [{ $strLenCP: { $trim: { input: '$latestEvaluationId' } } }, 0] },
                  false,
                ],
              },
            ],
          },
        },
      },
      {
        $group: {
          _id: { $trim: { input: '$roleReadinessLevel' } },
          applicationCount: { $sum: 1 },
          maxFreshness: { $max: '$dataFreshnessAtUtc' },
        },
      },
      { $sort: { applicationCount: -1, _id: 1 } },
    ]).exec();

    const totalEvaluatedCount = rows.reduce((sum, row) => sum + row.applicationCount, 0);
    const distribution: RoleReadinessBandMetric[] = rows.map((row) => ({
      readinessLevel: row._id,
      applicationCount: row.applicationCount,
      share: safeRate(row.applicationCount, totalEvaluatedCount),
    }));
    const freshness = maxDate(rows.map((row) => row.maxFreshness));

    const result: RoleReadinessDistributionAnalytics = {
      distribution,
      totalEvaluatedCount,
      deduplicationBasis: {
        uniqueApplicationIds: true,
        uniqueApplicationCount: totalEvaluatedCount,
      },
    };

    if (freshness) {
      result.dataFreshnessAtUtc = freshness.toISOString();
    }

    return result;
  }

  async getAiPerformance(filters?: AnalyticsFilters): Promise<AiPerformanceAnalytics> {
    const calibrationMatch = this.buildDatedMatch('evaluatedAt', filters);
    calibrationMatch.isLatestActive = true;

    const telemetryMatch = this.buildDatedMatch('occurredAt', filters);

    const [scoreRows, telemetryFacet] = await Promise.all([
      FactAICalibrationModel.aggregate<AiScoreAggResult>([
        { $match: calibrationMatch },
        {
          $group: {
            _id: null,
            averageScore: { $avg: '$compositeScore' },
            minScore: { $min: '$compositeScore' },
            maxScore: { $max: '$compositeScore' },
            scoredCount: { $sum: 1 },
            maxEvaluatedAt: { $max: '$evaluatedAt' },
          },
        },
      ]).exec(),
      this.queryTelemetryFacet(telemetryMatch),
    ]);

    const scoreSummary = scoreRows[0];
    const stats = telemetryFacet.stats[0];
    const totalRequests = stats?.totalRequests ?? 0;
    const totalErrors = stats?.failureCount ?? 0;

    const errorsByCode: Record<string, number> = {};
    for (const row of telemetryFacet.errorsByCode) {
      errorsByCode[row._id] = row.count;
    }

    const responseLatency = await this.buildLatencyMetrics(telemetryMatch, stats);
    const freshness = maxDate([scoreSummary?.maxEvaluatedAt, stats?.maxOccurredAt]);

    const result: AiPerformanceAnalytics = {
      matchingScores: {
        averageScore: scoreSummary?.averageScore ?? null,
        minScore: scoreSummary?.minScore ?? null,
        maxScore: scoreSummary?.maxScore ?? null,
        scoredCount: scoreSummary?.scoredCount ?? 0,
      },
      responseLatency,
      errors: {
        totalErrors,
        errorRate: safeRate(totalErrors, totalRequests),
        errorsByCode,
      },
      modelUsage: telemetryFacet.modelUsage.map((row) => {
        const usage = {
          modelName: row.modelName,
          requestCount: row.requestCount,
          tokenCount: row.tokenCount,
        };
        if (row.modelVersion !== null) {
          return { ...usage, modelVersion: row.modelVersion };
        }
        return usage;
      }),
      deduplicationBasis: {
        uniqueApplicationIds: true,
        latestActiveEvaluationsOnly: true,
        uniqueApplicationCount: scoreSummary?.scoredCount ?? 0,
      },
    };

    if (freshness) {
      result.dataFreshnessAtUtc = freshness.toISOString();
    }

    return result;
  }

  async getAiOperationalMonitoring(
    filters?: AnalyticsFilters,
  ): Promise<AiOperationalMonitoringAnalytics> {
    const hiredOutcomeValues = requireConfiguredValues(
      this.hiredOutcomeValues,
      'hiredOutcomeValues',
      'getAiOperationalMonitoring',
    );
    const strongOrGoodFitTiers = requireConfiguredValues(
      this.strongOrGoodFitTiers,
      'strongOrGoodFitTiers',
      'getAiOperationalMonitoring',
    );

    const telemetryMatch = this.buildDatedMatch('occurredAt', filters);
    const calibrationMatch = this.buildDatedMatch('evaluatedAt', filters);
    calibrationMatch.isLatestActive = true;

    const [telemetryFacet, calibrationRows] = await Promise.all([
      this.queryTelemetryFacet(telemetryMatch),
      FactAICalibrationModel.aggregate<AiCalibrationAggResult>([
        { $match: calibrationMatch },
        {
          $project: {
            evaluatedAt: 1,
            wasReviewedByRecruiter: 1,
            overrideFlag: 1,
            hasRecruiterScore: { $isNumber: '$recruiterScore' },
            absDelta: {
              $cond: [
                { $isNumber: '$recruiterScore' },
                { $abs: { $subtract: ['$recruiterScore', '$compositeScore'] } },
                null,
              ],
            },
            signedDelta: {
              $cond: [
                { $isNumber: '$recruiterScore' },
                { $subtract: ['$recruiterScore', '$compositeScore'] },
                null,
              ],
            },
            isHired: {
              $in: [{ $toUpper: '$hiredOutcome' }, hiredOutcomeValues],
            },
            isStrongOrGoodFit: {
              $in: [{ $toUpper: '$fitTier' }, strongOrGoodFitTiers],
            },
          },
        },
        {
          $group: {
            _id: null,
            totalEvaluationsReviewed: {
              $sum: { $cond: [{ $eq: ['$wasReviewedByRecruiter', true] }, 1, 0] },
            },
            totalOverrides: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$wasReviewedByRecruiter', true] },
                      { $eq: ['$overrideFlag', true] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            sampleSize: {
              $sum: { $cond: [{ $eq: ['$hasRecruiterScore', true] }, 1, 0] },
            },
            meanAbsoluteScoreDelta: { $avg: '$absDelta' },
            averageSignedScoreDelta: { $avg: '$signedDelta' },
            totalHiredCount: {
              $sum: { $cond: [{ $eq: ['$isHired', true] }, 1, 0] },
            },
            hiredFromStrongOrGoodFitCount: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$isHired', true] },
                      { $eq: ['$isStrongOrGoodFit', true] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            maxEvaluatedAt: { $max: '$evaluatedAt' },
          },
        },
      ]).exec(),
    ]);

    const stats = telemetryFacet.stats[0];
    const totalRequests = stats?.totalRequests ?? 0;
    const successCount = stats?.successCount ?? 0;
    const failureCount = stats?.failureCount ?? 0;

    const latency = await this.buildLatencyMetrics(telemetryMatch, stats);
    const calibration = calibrationRows[0];

    const totalOverrides = calibration?.totalOverrides ?? 0;
    const totalEvaluationsReviewed = calibration?.totalEvaluationsReviewed ?? 0;
    const totalHiredCount = calibration?.totalHiredCount ?? 0;
    const hiredFromStrongOrGoodFitCount = calibration?.hiredFromStrongOrGoodFitCount ?? 0;
    const freshness = maxDate([stats?.maxOccurredAt, calibration?.maxEvaluatedAt]);

    const result: AiOperationalMonitoringAnalytics = {
      requests: {
        totalRequests,
        successCount,
        failureCount,
        successRate: safeRate(successCount, totalRequests),
        failureRate: safeRate(failureCount, totalRequests),
      },
      latency,
      overrides: {
        totalOverrides,
        totalEvaluationsReviewed,
        overrideRate: safeRate(totalOverrides, totalEvaluationsReviewed),
      },
      calibration: {
        meanAbsoluteScoreDelta: calibration?.meanAbsoluteScoreDelta ?? null,
        averageSignedScoreDelta: calibration?.averageSignedScoreDelta ?? null,
        sampleSize: calibration?.sampleSize ?? 0,
        alignmentAccuracyRate: safeRate(hiredFromStrongOrGoodFitCount, totalHiredCount),
        hiredFromStrongOrGoodFitCount,
        totalHiredCount,
      },
      deduplicationBasis: {
        uniqueApplicationIds: true,
        latestActiveEvaluationsOnly: true,
      },
    };

    if (freshness) {
      result.dataFreshnessAtUtc = freshness.toISOString();
    }

    return result;
  }

  // --------------------------------------------------------------------------
  // Export job methods
  // --------------------------------------------------------------------------

  async createExportJob(
    request: AnalyticsExportRequest,
    requester: ExportRequester,
  ): Promise<AnalyticsExportJob> {
    const normalizedRequester: ExportRequester = {
      userId: requireNonEmptyString(requester.userId, 'requester.userId'),
    };
    const name = normalizeOptionalString(requester.name);
    const email = normalizeOptionalString(requester.email);
    if (name !== undefined) normalizedRequester.name = name;
    if (email !== undefined) normalizedRequester.email = email;

    const appliedFilters = normalizeAppliedFilters(request.filters);
    const requestedDateRange = {
      from: requireNonEmptyString(request.dateRange.from, 'dateRange.from'),
      to: requireNonEmptyString(request.dateRange.to, 'dateRange.to'),
    };

    const payload: Record<string, unknown> = {
      tenantId: this.tenantId,
      exportId: this.generateExportId(),
      format: request.format,
      requestedDateRange,
      status: 'pending' satisfies AnalyticsExportStatus,
      requestedAt: this.now(),
      completedAt: null,
      failureReason: null,
      requester: normalizedRequester,
    };

    if (appliedFilters) {
      payload.appliedFilters = appliedFilters;
    }

    const created = await AnalyticsExportJobModel.create(payload);
    return mapExportJobToDto(created);
  }

  async getExportJobById(exportId: string): Promise<AnalyticsExportJob | null> {
    const normalizedId = requireNonEmptyString(exportId, 'exportId');
    const doc = await AnalyticsExportJobModel.findOne({
      tenantId: this.tenantId,
      exportId: normalizedId,
    }).exec();
    return doc ? mapExportJobToDto(doc) : null;
  }

  async listExportJobs(filters?: AnalyticsFilters): Promise<AnalyticsExportJob[]> {
    const match: Record<string, unknown> = { tenantId: this.tenantId };
    const dateQuery = buildDateQuery(filters?.dateRange);
    if (dateQuery) {
      match.requestedAt = dateQuery;
    }

    if (filters) {
      const companyId = normalizeOptionalString(filters.companyId);
      const jobId = normalizeOptionalString(filters.jobId);
      const departmentId = normalizeOptionalString(filters.departmentId);
      const recruiterId = normalizeOptionalString(filters.recruiterId);
      const sourcingChannel = normalizeOptionalString(filters.sourcingChannel);
      const workMode = normalizeOptionalString(filters.workMode);
      const requisitionStatus = normalizeOptionalString(filters.requisitionStatus);

      if (companyId !== undefined) match['appliedFilters.companyId'] = companyId;
      if (jobId !== undefined) match['appliedFilters.jobId'] = jobId;
      if (departmentId !== undefined) match['appliedFilters.departmentId'] = departmentId;
      if (recruiterId !== undefined) match['appliedFilters.recruiterId'] = recruiterId;
      if (sourcingChannel !== undefined) match['appliedFilters.sourcingChannel'] = sourcingChannel;
      if (workMode !== undefined) match['appliedFilters.workMode'] = workMode;
      if (requisitionStatus !== undefined) {
        match['appliedFilters.requisitionStatus'] = requisitionStatus;
      }
    }

    const docs = await AnalyticsExportJobModel.find(match).sort({ requestedAt: -1 }).exec();
    return docs.map(mapExportJobToDto);
  }

  async updateExportJobStatus(
    exportId: string,
    status: AnalyticsExportStatus,
    details?: { completedAt?: IsoDateString | null; failureReason?: string | null },
  ): Promise<AnalyticsExportJob | null> {
    const normalizedId = requireNonEmptyString(exportId, 'exportId');
    const update: Record<string, unknown> = { status };

    if (details?.completedAt !== undefined) {
      update.completedAt =
        details.completedAt === null
          ? null
          : parseRequiredDate(details.completedAt, 'completedAt');
    }

    if (details?.failureReason !== undefined) {
      update.failureReason =
        details.failureReason === null
          ? null
          : (normalizeOptionalString(details.failureReason) ?? null);
    }

    const updated = await AnalyticsExportJobModel.findOneAndUpdate(
      { tenantId: this.tenantId, exportId: normalizedId },
      { $set: update },
      { new: true },
    ).exec();

    return updated ? mapExportJobToDto(updated) : null;
  }

  // --------------------------------------------------------------------------
  // Export audit methods (append-only)
  // --------------------------------------------------------------------------

  async recordExportAudit(
    record: AnalyticsExportAuditRecord,
  ): Promise<AnalyticsExportAuditRecord> {
    const exportId = requireNonEmptyString(record.exportId, 'record.exportId');
    const requester: ExportRequester = {
      userId: requireNonEmptyString(record.requester.userId, 'record.requester.userId'),
    };
    const name = normalizeOptionalString(record.requester.name);
    const email = normalizeOptionalString(record.requester.email);
    if (name !== undefined) requester.name = name;
    if (email !== undefined) requester.email = email;

    const matchingJob = await AnalyticsExportJobModel.findOne({
      tenantId: this.tenantId,
      exportId,
    })
      .select({ reportType: 1, appliedFilters: 1 })
      .exec();

    const payload: Record<string, unknown> = {
      tenantId: this.tenantId,
      exportId,
      requester,
      timestamp: parseRequiredDate(record.timestamp, 'record.timestamp'),
      format: record.format,
      status: record.status,
      failureReason:
        record.failureReason === undefined || record.failureReason === null
          ? null
          : (normalizeOptionalString(record.failureReason) ?? null),
    };

    if (record.requestedDateRange) {
      payload.requestedDateRange = {
        from: requireNonEmptyString(record.requestedDateRange.from, 'requestedDateRange.from'),
        to: requireNonEmptyString(record.requestedDateRange.to, 'requestedDateRange.to'),
      };
    }

    if (matchingJob?.reportType !== undefined) {
      payload.reportType = matchingJob.reportType;
    }

    if (matchingJob?.appliedFilters) {
      payload.appliedFilters = matchingJob.appliedFilters;
    }

    const created = await AnalyticsExportAuditModel.create(payload);
    return mapExportAuditToDto(created);
  }

  async listExportAuditRecords(exportId?: string): Promise<AnalyticsExportAuditRecord[]> {
    const match: Record<string, unknown> = { tenantId: this.tenantId };
    if (exportId !== undefined) {
      match.exportId = requireNonEmptyString(exportId, 'exportId');
    }

    const docs = await AnalyticsExportAuditModel.find(match).sort({ timestamp: -1 }).exec();
    return docs.map(mapExportAuditToDto);
  }
}
