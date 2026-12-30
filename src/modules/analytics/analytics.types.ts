// DEV-23 | analytics | types

// ============================================================================
// Shared Primitives & Filters
// ============================================================================

/** ISO 8601 date or date-time string (database-independent). */
export type IsoDateString = string;

/** Closed date range with both start and end bounds. */
export interface AnalyticsDateRange {
    from: IsoDateString;
    to: IsoDateString;
}

/** Open-ended date range filter where either bound may be omitted. */
export interface AnalyticsDateRangeFilter {
    from?: IsoDateString;
    to?: IsoDateString;
}

/** Common scoping filters applied across analytics queries. */
export interface AnalyticsFilters {
    dateRange?: AnalyticsDateRangeFilter;
    companyId?: string;
    jobId?: string;
    departmentId?: string;
    /** Filter by assigned recruiter identifier. */
    recruiterId?: string;
    /** Filter by sourcing channel (canonical values pending upstream alignment). */
    sourcingChannel?: string;
    /** Filter by work mode (canonical enum pending DEV-11 alignment). */
    workMode?: string;
    /** Filter by requisition status (canonical enum pending DEV-11 alignment). */
    requisitionStatus?: string;
}

/**
 * Documents the canonical deduplication basis used to compute an analytics aggregate
 * to prevent double-counting across applications or re-evaluations.
 */
export interface AnalyticsDeduplicationBasis {
    /** True when counts are deduplicated by canonical unique Application ID. */
    uniqueApplicationIds?: boolean;
    /** True when only the latest active evaluation per application is included. */
    latestActiveEvaluationsOnly?: boolean;
    /** Count of canonical unique applications covered by the aggregate. */
    uniqueApplicationCount?: number;
}

/** Optional metadata carrying UTC data freshness and counting basis. */
export interface AnalyticsMetadata {
    /** UTC ISO 8601 timestamp indicating when the analytics data was last refreshed. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

/** Optional response envelope attaching UTC data freshness metadata to any payload. */
export interface AnalyticsResponseEnvelope<T> {
    data: T;
    /** UTC ISO 8601 timestamp indicating when the analytics data was last refreshed. */
    dataFreshnessAtUtc: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 1. Recruitment Overview
// ============================================================================

/** High-level recruitment counts across the selected filter scope. */
export interface RecruitmentOverviewMetrics {
    totalJobs: number;
    totalCandidates: number;
    totalApplications: number;
    totalHires: number;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 2. Recruitment Funnel
// ============================================================================

/** Application volume and step conversion rate for a single pipeline stage. */
export interface FunnelStageMetric {
    stageName: string;
    applicationCount: number;
    /**
     * Conversion rate from the preceding stage as a ratio between 0 and 1.
     * Null when not computable (e.g., first stage or zero baseline count).
     */
    conversionRate: number | null;
}

/**
 * Offer acceptance metrics using canonical unique Application IDs.
 * SRS formula: Applications Marked Hired / Total Applications Reaching Offer Extended.
 */
export interface OfferAcceptanceMetrics {
    applicationsReachingOfferExtendedCount: number;
    applicationsMarkedHiredCount: number;
    /**
     * Offer acceptance rate as a ratio between 0 and 1:
     * applicationsMarkedHiredCount / applicationsReachingOfferExtendedCount.
     * Null when applicationsReachingOfferExtendedCount is 0.
     */
    acceptanceRate: number | null;
}

/** Ordered recruitment funnel breakdown and overall conversion summary. */
export interface RecruitmentFunnelAnalytics {
    stages: FunnelStageMetric[];
    totalApplications: number;
    /**
     * Overall conversion rate from entry stage to hire as a ratio between 0 and 1.
     * Null when totalApplications is 0.
     */
    overallConversionRate: number | null;
    /**
     * Shortlist conversion rate as a ratio between 0 and 1.
     * Null when the baseline denominator is 0 (exact denominator pending SRS confirmation).
     */
    shortlistConversionRate?: number | null;
    /** Optional offer acceptance breakdown. */
    offerAcceptance?: OfferAcceptanceMetrics;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 3. Recruiter Performance
// ============================================================================

/** Workload and outcome metrics for an individual recruiter. */
export interface RecruiterPerformanceMetric {
    recruiterId: string;
    recruiterName: string;
    assignedJobsCount: number;
    applicationsHandledCount: number;
    interviewsCount: number;
    hiresCount: number;
    /** Number of applications reviewed by the recruiter (mapping vs. handled pending SRS confirmation). */
    applicationsReviewedCount?: number;
    /** Number of interviews coordinated by the recruiter (mapping vs. interviewsCount pending SRS confirmation). */
    interviewsCoordinatedCount?: number;
    /** Number of positions filled by the recruiter (mapping vs. hiresCount pending SRS confirmation). */
    positionsFilledCount?: number;
    /**
     * Average stage response time in hours (unit/start-end events pending SRS confirmation).
     * Null when no stage response events exist.
     */
    averageStageResponseTimeHours?: number | null;
    /**
     * SLA compliance rate as a ratio between 0 and 1 (SLA thresholds pending SRS confirmation).
     * Null when no SLA-tracked actions exist.
     */
    slaComplianceRate?: number | null;
    /** Optional configured SLA target in hours for reference. */
    slaTargetHours?: number;
}

/** Recruiter performance metrics across the selected filter scope. */
export interface RecruiterPerformanceAnalytics {
    recruiters: RecruiterPerformanceMetric[];
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 4. Time-to-Hire
// ============================================================================

/** Average time spent by applications within a specific recruitment stage. */
export interface StageDurationMetric {
    stageName: string;
    /** Average stage duration in days. Null when no transitions are recorded. */
    averageDurationDays: number | null;
    sampleSize: number;
}

/** Overall time-to-hire and per-stage duration breakdown. */
export interface TimeToHireAnalytics {
    /**
     * Average time-to-hire in days using the SRS formula:
     * Mean(Hired_At - Job_Published_At) across filled positions,
     * excluding paused duration if configured.
     * Null when no filled positions are present in the filter scope.
     */
    averageHiringDurationDays: number | null;
    totalHiresMeasured: number;
    stageDurations: StageDurationMetric[];
    /** Whether paused requisition duration was excluded from averageHiringDurationDays. */
    excludesPausedDuration?: boolean;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

/** Average time-to-screen summary across canonical unique applications. */
export interface TimeToScreenAnalytics {
    /**
     * Average time-to-screen in days using the SRS formula:
     * Mean(First_Human_Review_At − Application_Submitted_At) across screened applications.
     * Null when no screened applications exist in the filter scope.
     */
    averageTimeToScreenDays: number | null;
    /** Number of canonical unique applications included in averageTimeToScreenDays. */
    screenedApplicationsCount: number;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 5. Skill Gap Analytics
// ============================================================================

/** Occurrence count and optional per-skill prevalence ratio for a single missing skill. */
export interface SkillGapItem {
    skillId?: string;
    skillName: string;
    occurrenceCount: number;
    /**
     * Number of unique evaluated applicants forming the per-skill prevalence denominator
     * (e.g., evaluated applicants for jobs requiring this skill).
     */
    evaluatedApplicantsCount?: number;
    /**
     * Per-skill prevalence ratio between 0 and 1:
     * occurrenceCount / evaluatedApplicantsCount.
     * Null when evaluatedApplicantsCount is 0 or unavailable.
     */
    prevalenceRate?: number | null;
}

/** Aggregated missing skills across evaluated candidates and jobs. */
export interface SkillGapAnalytics {
    missingSkills: SkillGapItem[];
    totalOccurrences: number;
    /** Number of unique evaluated applications/candidates forming the prevalence denominator. */
    evaluatedApplicationsCount?: number;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 6. AI Performance
// ============================================================================

/** Shared latency statistics measured in milliseconds. */
export interface LatencyMetrics {
    averageMs: number | null;
    minMs: number | null;
    maxMs: number | null;
    p95Ms?: number | null;
}

/** Request volume (and optional token usage) for a specific AI model. */
export interface AiModelUsageMetric {
    modelName: string;
    modelVersion?: string;
    requestCount: number;
    tokenCount?: number;
}

/** Distribution entry for a single AI match score band. */
export interface AiScoreBandMetric {
    bandLabel: string;
    minScore: number;
    maxScore: number;
    applicationCount: number;
    /**
     * Share of scored canonical unique applications in this band as a ratio between 0 and 1.
     * Null when total scored count is 0.
     */
    share: number | null;
}

/** Summary statistics for AI candidate-to-job matching scores. */
export interface AiMatchingScoreSummary {
    averageScore: number | null;
    minScore: number | null;
    maxScore: number | null;
    scoredCount: number;
    /** Optional match score band distribution (scale and band boundaries pending SRS confirmation). */
    scoreBands?: AiScoreBandMetric[];
}

/** Aggregated AI error counts, error rate, and breakdown by error code. */
export interface AiErrorSummary {
    totalErrors: number;
    /** Error rate as a ratio between 0 and 1. Null when total requests is 0. */
    errorRate: number | null;
    errorsByCode: Record<string, number>;
}

/** AI matching quality, latency, reliability, and model utilization metrics. */
export interface AiPerformanceAnalytics {
    matchingScores: AiMatchingScoreSummary;
    responseLatency: LatencyMetrics;
    errors: AiErrorSummary;
    modelUsage: AiModelUsageMetric[];
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 7. AI Operational Monitoring
// ============================================================================

/** Operational AI request counts and success/failure ratios. */
export interface AiRequestMetrics {
    totalRequests: number;
    successCount: number;
    failureCount: number;
    /** Success rate as a ratio between 0 and 1. Null when totalRequests is 0. */
    successRate: number | null;
    /** Failure rate as a ratio between 0 and 1. Null when totalRequests is 0. */
    failureRate: number | null;
}

/** Recruiter override frequency against AI-generated evaluations. */
export interface RecruiterOverrideMetrics {
    totalOverrides: number;
    totalEvaluationsReviewed: number;
    /**
     * Ratio of reviewed evaluations overridden by recruiters (0 to 1).
     * Null when totalEvaluationsReviewed is 0.
     */
    overrideRate: number | null;
}

/** Alignment metrics comparing AI scores and fit tiers with hiring outcomes. */
export interface AiCalibrationMetrics {
    /**
     * Average absolute difference between AI and recruiter scores.
     * Null when no calibrated samples are available.
     */
    meanAbsoluteScoreDelta: number | null;
    /**
     * Average signed difference (recruiter score minus AI score).
     * Null when no calibrated samples are available.
     */
    averageSignedScoreDelta: number | null;
    sampleSize: number;
    /**
     * AI alignment accuracy as a ratio between 0 and 1 using the SRS formula:
     * Hired Candidates Originating in Strong or Good Fit Tiers / Total Hired.
     * Null when totalHiredCount is 0.
     */
    alignmentAccuracyRate?: number | null;
    /** Number of hired candidates originating in Strong or Good Fit tiers. */
    hiredFromStrongOrGoodFitCount?: number;
    /** Total number of hired candidates forming the alignment accuracy denominator. */
    totalHiredCount?: number;
}

/** Operational health, reliability, latency, and human calibration metrics for AI. */
export interface AiOperationalMonitoringAnalytics {
    requests: AiRequestMetrics;
    latency: LatencyMetrics;
    overrides: RecruiterOverrideMetrics;
    calibration: AiCalibrationMetrics;
    /** Optional UTC freshness timestamp and deduplication basis metadata. */
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

// ============================================================================
// 8. Analytics Exports
// ============================================================================

/** Supported analytics export file formats. */
export type AnalyticsExportFormat = 'csv' | 'excel' | 'pdf';

/** Lifecycle status of an analytics export request/job. */
export type AnalyticsExportStatus =
    | 'pending'
    | 'processing'
    | 'completed'
    | 'failed'
    | 'cancelled';

/** Input contract for requesting a new analytics export. */
export interface AnalyticsExportRequest {
    format: AnalyticsExportFormat;
    dateRange: AnalyticsDateRange;
    filters?: Omit<AnalyticsFilters, 'dateRange'>;
}

/** Representation of an analytics export job and its current status. */
export interface AnalyticsExportJob {
    exportId: string;
    format: AnalyticsExportFormat;
    requestedDateRange: AnalyticsDateRange;
    status: AnalyticsExportStatus;
    requestedAt: IsoDateString;
    completedAt: IsoDateString | null;
    failureReason: string | null;
}

// ============================================================================
// 9. Export Audit Records
// ============================================================================

/** Identity metadata for the user who initiated an export. */
export interface ExportRequester {
    userId: string;
    name?: string;
    email?: string;
}

/** Immutable audit entry capturing an analytics export event. */
export interface AnalyticsExportAuditRecord {
    exportId: string;
    requester: ExportRequester;
    timestamp: IsoDateString;
    format: AnalyticsExportFormat;
    status: AnalyticsExportStatus;
    requestedDateRange?: AnalyticsDateRange;
    failureReason?: string | null;
}

// ============================================================================
// 10. Additional SRS Analytics Contracts (Additive)
// ============================================================================

/** Volume and conversion metrics for a single sourcing channel. */
export interface SourcingChannelMetric {
    /** Channel identifier/label (canonical channel list pending SRS confirmation). */
    channel: string;
    applicationCount: number;
    shortlistedCount?: number;
    hiresCount: number;
    /**
     * Channel conversion rate as a ratio between 0 and 1 (formula pending SRS confirmation).
     * Null when denominator is 0.
     */
    conversionRate: number | null;
    /** Average score from the latest active AI evaluations. Null when no scored applications exist. */
    averageAiMatchScore?: number | null;
    /** Number of applications with a valid active AI score included in the average. */
    scoredApplicationsCount?: number;
}

/** Aggregated sourcing channel effectiveness across canonical unique applications. */
export interface SourcingChannelAnalytics {
    channels: SourcingChannelMetric[];
    totalApplications: number;
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}

/** Count of open requisitions falling within an aging bucket (in days). */
export interface RequisitionAgingBucket {
    label: string;
    minDays: number;
    /** Null represents an open-ended upper bound (e.g., 90+ days). */
    maxDays: number | null;
    requisitionCount: number;
}

/** Aging detail entry for a single open requisition. */
export interface RequisitionAgingItem {
    jobId: string;
    jobTitle?: string;
    departmentId?: string;
    status?: string;
    publishedAt: IsoDateString;
    /** Active open duration in days, excluding paused duration if configured. */
    ageDays: number;
    excludesPausedDuration?: boolean;
}

/** Requisition aging summary and optional bucket/item breakdowns. */
export interface RequisitionAgingAnalytics {
    /** Average age across open requisitions in days. Null when none are open. */
    averageAgeDays: number | null;
    totalOpenRequisitions: number;
    buckets?: RequisitionAgingBucket[];
    requisitions?: RequisitionAgingItem[];
    dataFreshnessAtUtc?: IsoDateString;
}

/** Distribution entry for a single role readiness level. */
export interface RoleReadinessBandMetric {
    /** Readiness category label (canonical levels and thresholds pending SRS confirmation). */
    readinessLevel: string;
    applicationCount: number;
    /**
     * Share of evaluated canonical unique applications in this level (0 to 1).
     * Null when totalEvaluatedCount is 0.
     */
    share: number | null;
}

/** Role readiness distribution across latest active evaluations. */
export interface RoleReadinessDistributionAnalytics {
    distribution: RoleReadinessBandMetric[];
    totalEvaluatedCount: number;
    dataFreshnessAtUtc?: IsoDateString;
    deduplicationBasis?: AnalyticsDeduplicationBasis;
}
