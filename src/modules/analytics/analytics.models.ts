// DEV-23 | analytics | models

import mongoose, { Document, Model, Schema } from 'mongoose';
import type {
  AnalyticsDateRange,
  AnalyticsDateRangeFilter,
  AnalyticsExportFormat,
  AnalyticsExportStatus,
  AnalyticsFilters,
  ExportRequester,
} from './analytics.types';

const EXPORT_FORMATS: readonly AnalyticsExportFormat[] = ['csv', 'excel', 'pdf'];
const EXPORT_STATUSES: readonly AnalyticsExportStatus[] = [
  'pending',
  'processing',
  'completed',
  'failed',
  'cancelled',
];

// ============================================================================
// Shared Subdocument Types & Schemas
// ============================================================================

export interface CompanyDepartmentSnapshot {
  departmentId: string;
  name: string;
}

export interface JobPauseInterval {
  pausedAt: Date;
  resumedAt?: Date | null;
}

export interface ApplicationStageHistoryEntry {
  stageName: string;
  enteredAt: Date;
  exitedAt?: Date | null;
}

const CompanyDepartmentSnapshotSchema = new Schema<CompanyDepartmentSnapshot>(
  {
    departmentId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const JobPauseIntervalSchema = new Schema<JobPauseInterval>(
  {
    pausedAt: { type: Date, required: true },
    resumedAt: { type: Date, default: null },
  },
  { _id: false },
);

const ApplicationStageHistoryEntrySchema = new Schema<ApplicationStageHistoryEntry>(
  {
    stageName: { type: String, required: true, trim: true },
    enteredAt: { type: Date, required: true },
    exitedAt: { type: Date, default: null },
  },
  { _id: false },
);

const ExportRequesterSchema = new Schema<ExportRequester>(
  {
    userId: { type: String, required: true, trim: true },
    name: { type: String, trim: true },
    email: { type: String, trim: true },
  },
  { _id: false },
);

const AnalyticsDateRangeSchema = new Schema<AnalyticsDateRange>(
  {
    from: { type: String, required: true, trim: true },
    to: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const AnalyticsDateRangeFilterSchema = new Schema<AnalyticsDateRangeFilter>(
  {
    from: { type: String, trim: true },
    to: { type: String, trim: true },
  },
  { _id: false },
);

const AnalyticsFiltersSchema = new Schema<AnalyticsFilters>(
  {
    dateRange: { type: AnalyticsDateRangeFilterSchema },
    companyId: { type: String, trim: true },
    jobId: { type: String, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    sourcingChannel: { type: String, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, trim: true },
  },
  { _id: false },
);

// ============================================================================
// 1. DimCompany — collection: dim_companies
// ============================================================================

export interface DimCompanyDocument extends Document {
  tenantId: string;
  companyId: string;
  companyName: string;
  departments: CompanyDepartmentSnapshot[];
  isActive: boolean;
  lastSyncedAtUtc: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DimCompanySchema = new Schema<DimCompanyDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    companyName: { type: String, required: true, trim: true },
    departments: { type: [CompanyDepartmentSnapshotSchema], default: [] },
    isActive: { type: Boolean, required: true, default: true },
    lastSyncedAtUtc: { type: Date, required: true },
  },
  { collection: 'dim_companies', timestamps: true },
);

DimCompanySchema.index({ tenantId: 1, companyId: 1 }, { unique: true });
DimCompanySchema.index({ tenantId: 1, isActive: 1 });

export const DimCompanyModel: Model<DimCompanyDocument> =
  mongoose.models.DimCompany ||
  mongoose.model<DimCompanyDocument>('DimCompany', DimCompanySchema);

// ============================================================================
// 2. DimJob — collection: dim_jobs
// ============================================================================

export interface DimJobDocument extends Document {
  tenantId: string;
  companyId: string;
  jobId: string;
  departmentId?: string;
  recruiterId?: string;
  recruiterName?: string;
  title: string;
  workMode?: string;
  requisitionStatus: string;
  headcount: number;
  publishedAt?: Date;
  filledAt?: Date;
  closedAt?: Date;
  pausedDurationMs: number;
  pauseIntervals: JobPauseInterval[];
  requiredSkillIds: string[];
  lastSyncedAtUtc: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DimJobSchema = new Schema<DimJobDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    jobId: { type: String, required: true, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    recruiterName: { type: String, trim: true },
    title: { type: String, required: true, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, required: true, trim: true },
    headcount: { type: Number, required: true, min: 1, default: 1 },
    publishedAt: { type: Date },
    filledAt: { type: Date },
    closedAt: { type: Date },
    pausedDurationMs: { type: Number, required: true, min: 0, default: 0 },
    pauseIntervals: { type: [JobPauseIntervalSchema], default: [] },
    requiredSkillIds: { type: [String], default: [] },
    lastSyncedAtUtc: { type: Date, required: true },
  },
  { collection: 'dim_jobs', timestamps: true },
);

DimJobSchema.index({ tenantId: 1, jobId: 1 }, { unique: true });
DimJobSchema.index(
  { tenantId: 1, companyId: 1, requisitionStatus: 1, publishedAt: -1 },
  { partialFilterExpression: { publishedAt: { $type: 'date' } } },
);
DimJobSchema.index(
  { tenantId: 1, recruiterId: 1, requisitionStatus: 1 },
  { partialFilterExpression: { recruiterId: { $type: 'string' } } },
);
DimJobSchema.index({ tenantId: 1, departmentId: 1, workMode: 1 });

export const DimJobModel: Model<DimJobDocument> =
  mongoose.models.DimJob || mongoose.model<DimJobDocument>('DimJob', DimJobSchema);

// ============================================================================
// 3. DimSkillTaxonomy — collection: dim_skill_taxonomy
// ============================================================================

export interface DimSkillTaxonomyDocument extends Document {
  tenantId: string;
  skillId: string;
  skillName: string;
  normalizedName: string;
  category?: string;
  isActive: boolean;
  lastSyncedAtUtc: Date;
  createdAt: Date;
  updatedAt: Date;
}

const DimSkillTaxonomySchema = new Schema<DimSkillTaxonomyDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    skillId: { type: String, required: true, trim: true },
    skillName: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, lowercase: true, trim: true },
    category: { type: String, trim: true },
    isActive: { type: Boolean, required: true, default: true },
    lastSyncedAtUtc: { type: Date, required: true },
  },
  { collection: 'dim_skill_taxonomy', timestamps: true },
);

DimSkillTaxonomySchema.index({ tenantId: 1, skillId: 1 }, { unique: true });
DimSkillTaxonomySchema.index(
  { tenantId: 1, normalizedName: 1 },
  { unique: true, partialFilterExpression: { isActive: true } },
);

export const DimSkillTaxonomyModel: Model<DimSkillTaxonomyDocument> =
  mongoose.models.DimSkillTaxonomy ||
  mongoose.model<DimSkillTaxonomyDocument>('DimSkillTaxonomy', DimSkillTaxonomySchema);

// ============================================================================
// 4. FactApplicationMetrics — collection: fact_application_metrics
// ============================================================================

export interface FactApplicationMetricsDocument extends Document {
  tenantId: string;
  companyId: string;
  applicationId: string;
  candidateId: string;
  jobId: string;
  departmentId?: string;
  recruiterId?: string;
  sourcingChannel?: string;
  workMode?: string;
  requisitionStatus?: string;
  currentStage: string;
  stageHistory: ApplicationStageHistoryEntry[];
  applicationSubmittedAt: Date;
  jobPublishedAt?: Date;
  /** SRS-defined first human review timestamp used for Time-to-Screen. */
  firstHumanReviewAt?: Date;
  shortlistedAt?: Date;
  offerExtendedAt?: Date;
  hiredAt?: Date;
  jobPausedDurationMs: number;
  interviewsCount: number;
  interviewsCoordinatedCount: number;
  wasReviewedByRecruiter: boolean;
  stageResponseTimeHours?: number;
  slaMet?: boolean;
  roleReadinessLevel?: string;
  latestFitTier?: string;
  latestEvaluationId?: string;
  latestCompositeScore?: number;
  dataFreshnessAtUtc: Date;
  createdAt: Date;
  updatedAt: Date;
}

const FactApplicationMetricsSchema = new Schema<FactApplicationMetricsDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    applicationId: { type: String, required: true, trim: true },
    candidateId: { type: String, required: true, trim: true },
    jobId: { type: String, required: true, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    sourcingChannel: { type: String, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, trim: true },
    currentStage: { type: String, required: true, trim: true },
    stageHistory: { type: [ApplicationStageHistoryEntrySchema], default: [] },
    applicationSubmittedAt: { type: Date, required: true },
    jobPublishedAt: { type: Date },
    firstHumanReviewAt: { type: Date },
    shortlistedAt: { type: Date },
    offerExtendedAt: { type: Date },
    hiredAt: { type: Date },
    jobPausedDurationMs: { type: Number, required: true, min: 0, default: 0 },
    interviewsCount: { type: Number, required: true, min: 0, default: 0 },
    interviewsCoordinatedCount: { type: Number, required: true, min: 0, default: 0 },
    wasReviewedByRecruiter: { type: Boolean, required: true, default: false },
    stageResponseTimeHours: { type: Number, min: 0 },
    slaMet: { type: Boolean },
    roleReadinessLevel: { type: String, trim: true },
    latestFitTier: { type: String, trim: true },
    latestEvaluationId: { type: String, trim: true },
    latestCompositeScore: { type: Number },
    dataFreshnessAtUtc: { type: Date, required: true },
  },
  { collection: 'fact_application_metrics', timestamps: true },
);

FactApplicationMetricsSchema.index({ tenantId: 1, applicationId: 1 }, { unique: true });
FactApplicationMetricsSchema.index({ tenantId: 1, companyId: 1, applicationSubmittedAt: -1 });
FactApplicationMetricsSchema.index({ tenantId: 1, jobId: 1, currentStage: 1 });
FactApplicationMetricsSchema.index(
  { tenantId: 1, recruiterId: 1, applicationSubmittedAt: -1 },
  { partialFilterExpression: { recruiterId: { $type: 'string' } } },
);
FactApplicationMetricsSchema.index({
  tenantId: 1,
  departmentId: 1,
  workMode: 1,
  sourcingChannel: 1,
  applicationSubmittedAt: -1,
});
FactApplicationMetricsSchema.index(
  { tenantId: 1, firstHumanReviewAt: -1 },
  { partialFilterExpression: { firstHumanReviewAt: { $type: 'date' } } },
);
FactApplicationMetricsSchema.index(
  { tenantId: 1, hiredAt: -1 },
  { partialFilterExpression: { hiredAt: { $type: 'date' } } },
);
FactApplicationMetricsSchema.index(
  { tenantId: 1, offerExtendedAt: -1 },
  { partialFilterExpression: { offerExtendedAt: { $type: 'date' } } },
);

export const FactApplicationMetricsModel: Model<FactApplicationMetricsDocument> =
  mongoose.models.FactApplicationMetrics ||
  mongoose.model<FactApplicationMetricsDocument>(
    'FactApplicationMetrics',
    FactApplicationMetricsSchema,
  );

// ============================================================================
// 5. FactSkillGapOccurrence — collection: fact_skill_gap_occurrences
// ============================================================================

/**
 * Stores every evaluated skill outcome for an application evaluation — including
 * skills the applicant meets and skills with no gap — so prevalence uses distinct
 * evaluated candidateId counts as an unbiased denominator while filtering by
 * isLatestActiveEvaluation: true.
 */
export interface FactSkillGapOccurrenceDocument extends Document {
  tenantId: string;
  companyId: string;
  jobId: string;
  departmentId?: string;
  recruiterId?: string;
  sourcingChannel?: string;
  workMode?: string;
  requisitionStatus?: string;
  applicationId: string;
  candidateId: string;
  evaluationId: string;
  isLatestActiveEvaluation: boolean;
  skillId: string;
  skillName: string;
  /** Required string pending upstream DEV-17 enum confirmation. */
  gapStatus: string;
  /** Required string pending upstream DEV-17 enum confirmation. */
  severityTier: string;
  evaluatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const FactSkillGapOccurrenceSchema = new Schema<FactSkillGapOccurrenceDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    jobId: { type: String, required: true, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    sourcingChannel: { type: String, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, trim: true },
    applicationId: { type: String, required: true, trim: true },
    candidateId: { type: String, required: true, trim: true },
    evaluationId: { type: String, required: true, trim: true },
    isLatestActiveEvaluation: { type: Boolean, required: true, default: true },
    skillId: { type: String, required: true, trim: true },
    skillName: { type: String, required: true, trim: true },
    gapStatus: { type: String, required: true, trim: true },
    severityTier: { type: String, required: true, trim: true },
    evaluatedAt: { type: Date, required: true },
  },
  { collection: 'fact_skill_gap_occurrences', timestamps: true },
);

FactSkillGapOccurrenceSchema.index(
  { tenantId: 1, applicationId: 1, evaluationId: 1, skillId: 1 },
  { unique: true },
);
FactSkillGapOccurrenceSchema.index(
  { tenantId: 1, applicationId: 1, skillId: 1 },
  { unique: true, partialFilterExpression: { isLatestActiveEvaluation: true } },
);
FactSkillGapOccurrenceSchema.index({
  tenantId: 1,
  isLatestActiveEvaluation: 1,
  skillId: 1,
  gapStatus: 1,
  evaluatedAt: -1,
});
FactSkillGapOccurrenceSchema.index({
  tenantId: 1,
  isLatestActiveEvaluation: 1,
  companyId: 1,
  jobId: 1,
  evaluatedAt: -1,
});

export const FactSkillGapOccurrenceModel: Model<FactSkillGapOccurrenceDocument> =
  mongoose.models.FactSkillGapOccurrence ||
  mongoose.model<FactSkillGapOccurrenceDocument>(
    'FactSkillGapOccurrence',
    FactSkillGapOccurrenceSchema,
  );

// ============================================================================
// 6. FactAICalibration — collection: fact_ai_calibration
// ============================================================================

export interface FactAICalibrationDocument extends Document {
  tenantId: string;
  companyId: string;
  jobId: string;
  departmentId?: string;
  recruiterId?: string;
  sourcingChannel?: string;
  workMode?: string;
  requisitionStatus?: string;
  applicationId: string;
  evaluationId: string;
  /** Optional idempotency key; omit when absent (never default to null or ""). */
  idempotencyKey?: string;
  modelName: string;
  modelVersion: string;
  compositeScore: number;
  /** String pending upstream DEV-15/DEV-16 fit-tier enum confirmation. */
  fitTier: string;
  recruiterScore?: number;
  wasReviewedByRecruiter: boolean;
  overrideFlag: boolean;
  overrideReason?: string;
  /** String pending upstream outcome contract confirmation. */
  hiredOutcome: string;
  isLatestActive: boolean;
  supersededByEvaluationId?: string;
  evaluatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const FactAICalibrationSchema = new Schema<FactAICalibrationDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    jobId: { type: String, required: true, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    sourcingChannel: { type: String, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, trim: true },
    applicationId: { type: String, required: true, trim: true },
    evaluationId: { type: String, required: true, trim: true },
    idempotencyKey: { type: String, trim: true, minlength: 1 },
    modelName: { type: String, required: true, trim: true },
    modelVersion: { type: String, required: true, trim: true },
    compositeScore: { type: Number, required: true },
    fitTier: { type: String, required: true, trim: true },
    recruiterScore: { type: Number },
    wasReviewedByRecruiter: { type: Boolean, required: true, default: false },
    overrideFlag: { type: Boolean, required: true, default: false },
    overrideReason: { type: String, trim: true },
    hiredOutcome: { type: String, required: true, trim: true },
    isLatestActive: { type: Boolean, required: true, default: true },
    supersededByEvaluationId: { type: String, trim: true },
    evaluatedAt: { type: Date, required: true },
  },
  { collection: 'fact_ai_calibration', timestamps: true },
);

FactAICalibrationSchema.index({ tenantId: 1, evaluationId: 1 }, { unique: true });
FactAICalibrationSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
FactAICalibrationSchema.index(
  { tenantId: 1, applicationId: 1 },
  { unique: true, partialFilterExpression: { isLatestActive: true } },
);
FactAICalibrationSchema.index({ tenantId: 1, isLatestActive: 1, evaluatedAt: -1 });
FactAICalibrationSchema.index({ tenantId: 1, isLatestActive: 1, hiredOutcome: 1, fitTier: 1 });
FactAICalibrationSchema.index({
  tenantId: 1,
  isLatestActive: 1,
  wasReviewedByRecruiter: 1,
  overrideFlag: 1,
});

export const FactAICalibrationModel: Model<FactAICalibrationDocument> =
  mongoose.models.FactAICalibration ||
  mongoose.model<FactAICalibrationDocument>('FactAICalibration', FactAICalibrationSchema);

// ============================================================================
// 7. AnalyticsExportAudit — collection: analytics_export_audits (append-only)
// ============================================================================

export interface AnalyticsExportAuditDocument extends Document {
  tenantId: string;
  exportId: string;
  requester: ExportRequester;
  timestamp: Date;
  format: AnalyticsExportFormat;
  status: AnalyticsExportStatus;
  requestedDateRange?: AnalyticsDateRange;
  failureReason?: string | null;
  reportType?: string;
  appliedFilters?: AnalyticsFilters;
  createdAt: Date;
}

const AnalyticsExportAuditSchema = new Schema<AnalyticsExportAuditDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    exportId: { type: String, required: true, trim: true },
    requester: { type: ExportRequesterSchema, required: true },
    timestamp: { type: Date, required: true },
    format: { type: String, required: true, enum: EXPORT_FORMATS },
    status: { type: String, required: true, enum: EXPORT_STATUSES },
    requestedDateRange: { type: AnalyticsDateRangeSchema },
    failureReason: { type: String, trim: true, default: null },
    reportType: { type: String, trim: true },
    appliedFilters: { type: AnalyticsFiltersSchema },
  },
  {
    collection: 'analytics_export_audits',
    timestamps: { createdAt: true, updatedAt: false },
  },
);

AnalyticsExportAuditSchema.index({ tenantId: 1, exportId: 1, timestamp: -1 });
AnalyticsExportAuditSchema.index({ tenantId: 1, 'requester.userId': 1, timestamp: -1 });
AnalyticsExportAuditSchema.index({ tenantId: 1, status: 1, timestamp: -1 });
AnalyticsExportAuditSchema.index(
  { tenantId: 1, reportType: 1, timestamp: -1 },
  { partialFilterExpression: { reportType: { $type: 'string' } } },
);

export const AnalyticsExportAuditModel: Model<AnalyticsExportAuditDocument> =
  mongoose.models.AnalyticsExportAudit ||
  mongoose.model<AnalyticsExportAuditDocument>(
    'AnalyticsExportAudit',
    AnalyticsExportAuditSchema,
  );

// ============================================================================
// 8. AIOperationalMetric — collection: ai_operational_metrics
// ============================================================================

export interface AIOperationalMetricDocument extends Document {
  tenantId: string;
  companyId: string;
  jobId?: string;
  departmentId?: string;
  recruiterId?: string;
  sourcingChannel?: string;
  workMode?: string;
  requisitionStatus?: string;
  requestId: string;
  operationType: string;
  modelName: string;
  modelVersion?: string;
  succeeded: boolean;
  latencyMs: number;
  errorCode?: string;
  tokenCount: number;
  occurredAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AIOperationalMetricSchema = new Schema<AIOperationalMetricDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    companyId: { type: String, required: true, trim: true },
    jobId: { type: String, trim: true },
    departmentId: { type: String, trim: true },
    recruiterId: { type: String, trim: true },
    sourcingChannel: { type: String, trim: true },
    workMode: { type: String, trim: true },
    requisitionStatus: { type: String, trim: true },
    requestId: { type: String, required: true, trim: true },
    operationType: { type: String, required: true, trim: true },
    modelName: { type: String, required: true, trim: true },
    modelVersion: { type: String, trim: true },
    succeeded: { type: Boolean, required: true },
    latencyMs: { type: Number, required: true, min: 0 },
    errorCode: { type: String, trim: true },
    tokenCount: { type: Number, required: true, min: 0, default: 0 },
    occurredAt: { type: Date, required: true },
  },
  { collection: 'ai_operational_metrics', timestamps: true },
);

AIOperationalMetricSchema.index({ tenantId: 1, requestId: 1 }, { unique: true });
AIOperationalMetricSchema.index({ tenantId: 1, occurredAt: -1, succeeded: 1 });
AIOperationalMetricSchema.index({ tenantId: 1, modelName: 1, modelVersion: 1, occurredAt: -1 });
AIOperationalMetricSchema.index(
  { tenantId: 1, errorCode: 1, occurredAt: -1 },
  { partialFilterExpression: { succeeded: false, errorCode: { $type: 'string' } } },
);

export const AIOperationalMetricModel: Model<AIOperationalMetricDocument> =
  mongoose.models.AIOperationalMetric ||
  mongoose.model<AIOperationalMetricDocument>('AIOperationalMetric', AIOperationalMetricSchema);

// ============================================================================
// 9. AnalyticsExportJob — collection: analytics_export_jobs
// ============================================================================

export interface AnalyticsExportJobDocument extends Document {
  tenantId: string;
  exportId: string;
  format: AnalyticsExportFormat;
  requestedDateRange: AnalyticsDateRange;
  status: AnalyticsExportStatus;
  requestedAt: Date;
  completedAt: Date | null;
  failureReason: string | null;
  requester: ExportRequester;
  appliedFilters?: AnalyticsFilters;
  reportType?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AnalyticsExportJobSchema = new Schema<AnalyticsExportJobDocument>(
  {
    tenantId: { type: String, required: true, trim: true, index: true },
    exportId: { type: String, required: true, trim: true },
    format: { type: String, required: true, enum: EXPORT_FORMATS },
    requestedDateRange: { type: AnalyticsDateRangeSchema, required: true },
    status: { type: String, required: true, enum: EXPORT_STATUSES },
    requestedAt: { type: Date, required: true },
    completedAt: { type: Date, default: null },
    failureReason: { type: String, trim: true, default: null },
    requester: { type: ExportRequesterSchema, required: true },
    appliedFilters: { type: AnalyticsFiltersSchema },
    reportType: { type: String, trim: true },
  },
  { collection: 'analytics_export_jobs', timestamps: true },
);

AnalyticsExportJobSchema.index({ tenantId: 1, exportId: 1 }, { unique: true });
AnalyticsExportJobSchema.index({ tenantId: 1, status: 1, requestedAt: -1 });
AnalyticsExportJobSchema.index({ tenantId: 1, 'requester.userId': 1, requestedAt: -1 });

export const AnalyticsExportJobModel: Model<AnalyticsExportJobDocument> =
  mongoose.models.AnalyticsExportJob ||
  mongoose.model<AnalyticsExportJobDocument>('AnalyticsExportJob', AnalyticsExportJobSchema);
