// DEV-23 | analytics | repository

import type {
  AiOperationalMonitoringAnalytics,
  AiPerformanceAnalytics,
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

/**
 * Database-independent repository contract for DEV-23 analytics queries,
 * export jobs, and export audit records.
 */
export interface AnalyticsRepository {
  // Analytics query methods
  getRecruitmentOverview(filters?: AnalyticsFilters): Promise<RecruitmentOverviewMetrics>;
  getRecruitmentFunnel(filters?: AnalyticsFilters): Promise<RecruitmentFunnelAnalytics>;
  getRecruiterPerformance(filters?: AnalyticsFilters): Promise<RecruiterPerformanceAnalytics>;
  getTimeToHire(filters?: AnalyticsFilters): Promise<TimeToHireAnalytics>;
  getTimeToScreen(filters?: AnalyticsFilters): Promise<TimeToScreenAnalytics>;
  getRequisitionAging(filters?: AnalyticsFilters): Promise<RequisitionAgingAnalytics>;
  getSourcingChannelEffectiveness(filters?: AnalyticsFilters): Promise<SourcingChannelAnalytics>;
  getSkillGaps(filters?: AnalyticsFilters): Promise<SkillGapAnalytics>;
  getRoleReadinessDistribution(
    filters?: AnalyticsFilters,
  ): Promise<RoleReadinessDistributionAnalytics>;
  getAiPerformance(filters?: AnalyticsFilters): Promise<AiPerformanceAnalytics>;
  getAiOperationalMonitoring(filters?: AnalyticsFilters): Promise<AiOperationalMonitoringAnalytics>;

  // Export job methods
  createExportJob(
    request: AnalyticsExportRequest,
    requester: ExportRequester,
  ): Promise<AnalyticsExportJob>;
  getExportJobById(exportId: string): Promise<AnalyticsExportJob | null>;
  listExportJobs(filters?: AnalyticsFilters): Promise<AnalyticsExportJob[]>;
  updateExportJobStatus(
    exportId: string,
    status: AnalyticsExportStatus,
    details?: { completedAt?: IsoDateString | null; failureReason?: string | null },
  ): Promise<AnalyticsExportJob | null>;

  // Export audit methods
  recordExportAudit(record: AnalyticsExportAuditRecord): Promise<AnalyticsExportAuditRecord>;
  listExportAuditRecords(exportId?: string): Promise<AnalyticsExportAuditRecord[]>;
}
