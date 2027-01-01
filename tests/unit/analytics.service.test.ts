import { describe, expect, it, vi } from 'vitest';
import {
  DimJobModel,
  FactApplicationMetricsModel,
  FactSkillGapOccurrenceModel,
} from '../../src/modules/analytics/analytics.models';
import { MongooseAnalyticsRepository } from '../../src/modules/analytics/analytics.mongoose.repository';
import type { AnalyticsRepository } from '../../src/modules/analytics/analytics.repository';
import { AnalyticsService } from '../../src/modules/analytics/analytics.service';
import type {
  AiOperationalMonitoringAnalytics,
  AnalyticsExportAuditRecord,
  AnalyticsExportJob,
  AnalyticsExportStatus,
  ExportRequester,
  RecruiterPerformanceAnalytics,
  RecruitmentFunnelAnalytics,
  RecruitmentOverviewMetrics,
  RequisitionAgingAnalytics,
  RoleReadinessDistributionAnalytics,
  SkillGapAnalytics,
  SourcingChannelAnalytics,
  TimeToScreenAnalytics,
} from '../../src/modules/analytics/analytics.types';

const FIXED_TIMESTAMP = '2026-06-15T10:30:00.000Z';

function createMockRepository() {
  const repository = {
    getRecruitmentOverview: vi.fn<AnalyticsRepository['getRecruitmentOverview']>(),
    getRecruitmentFunnel: vi.fn<AnalyticsRepository['getRecruitmentFunnel']>(),
    getRecruiterPerformance: vi.fn<AnalyticsRepository['getRecruiterPerformance']>(),
    getTimeToHire: vi.fn<AnalyticsRepository['getTimeToHire']>(),
    getTimeToScreen: vi.fn<AnalyticsRepository['getTimeToScreen']>(),
    getRequisitionAging: vi.fn<AnalyticsRepository['getRequisitionAging']>(),
    getSourcingChannelEffectiveness: vi.fn<AnalyticsRepository['getSourcingChannelEffectiveness']>(),
    getSkillGaps: vi.fn<AnalyticsRepository['getSkillGaps']>(),
    getRoleReadinessDistribution: vi.fn<AnalyticsRepository['getRoleReadinessDistribution']>(),
    getAiPerformance: vi.fn<AnalyticsRepository['getAiPerformance']>(),
    getAiOperationalMonitoring: vi.fn<AnalyticsRepository['getAiOperationalMonitoring']>(),
    createExportJob: vi.fn<AnalyticsRepository['createExportJob']>(),
    getExportJobById: vi.fn<AnalyticsRepository['getExportJobById']>(),
    listExportJobs: vi.fn<AnalyticsRepository['listExportJobs']>(),
    updateExportJobStatus: vi.fn<AnalyticsRepository['updateExportJobStatus']>(),
    recordExportAudit: vi.fn<AnalyticsRepository['recordExportAudit']>(),
    listExportAuditRecords: vi.fn<AnalyticsRepository['listExportAuditRecords']>(),
  } satisfies AnalyticsRepository;

  return repository;
}

function createExportJob(overrides: Partial<AnalyticsExportJob> = {}): AnalyticsExportJob {
  return {
    exportId: 'exp-001',
    format: 'csv',
    requestedDateRange: { from: '2026-01-01', to: '2026-01-31' },
    status: 'pending',
    requestedAt: '2026-06-15T10:00:00.000Z',
    completedAt: null,
    failureReason: null,
    ...overrides,
  };
}

function createMonitoring(
  overrides: {
    requests?: Partial<AiOperationalMonitoringAnalytics['requests']>;
    overrides?: Partial<AiOperationalMonitoringAnalytics['overrides']>;
  } = {},
): AiOperationalMonitoringAnalytics {
  return {
    requests: {
      totalRequests: 100,
      successCount: 80,
      failureCount: 20,
      successRate: 0,
      failureRate: 0,
      ...overrides.requests,
    },
    latency: {
      averageMs: 250,
      minMs: 100,
      maxMs: 900,
      p95Ms: 650,
    },
    overrides: {
      totalOverrides: 5,
      totalEvaluationsReviewed: 25,
      overrideRate: 0,
      ...overrides.overrides,
    },
    calibration: {
      meanAbsoluteScoreDelta: 0.08,
      averageSignedScoreDelta: -0.02,
      sampleSize: 25,
    },
  };
}

describe('AnalyticsService', () => {
  describe('getRecruitmentOverview & filter normalization', () => {
    it('delegates to the repository and returns overview metrics', async () => {
      const repository = createMockRepository();
      const expected: RecruitmentOverviewMetrics = {
        totalJobs: 12,
        totalCandidates: 150,
        totalApplications: 240,
        totalHires: 9,
      };
      repository.getRecruitmentOverview.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      const result = await service.getRecruitmentOverview();

      expect(repository.getRecruitmentOverview).toHaveBeenCalledTimes(1);
      expect(repository.getRecruitmentOverview).toHaveBeenCalledWith();
      expect(result).toEqual(expected);
    });

    it('trims valid filters and omits blank filter fields', async () => {
      const repository = createMockRepository();
      repository.getRecruitmentOverview.mockResolvedValue({
        totalJobs: 3,
        totalCandidates: 20,
        totalApplications: 30,
        totalHires: 2,
      });

      const service = new AnalyticsService(repository);

      await service.getRecruitmentOverview({
        dateRange: { from: ' 2026-01-01 ', to: '   ' },
        companyId: '  comp-1  ',
        jobId: '   ',
        departmentId: ' dept-9 ',
      });

      expect(repository.getRecruitmentOverview).toHaveBeenNthCalledWith(1, {
        dateRange: { from: '2026-01-01' },
        companyId: 'comp-1',
        departmentId: 'dept-9',
      });

      await service.getRecruitmentOverview({
        dateRange: { from: '   ', to: '' },
        companyId: '  ',
        jobId: '',
        departmentId: '   ',
      });

      expect(repository.getRecruitmentOverview).toHaveBeenNthCalledWith(2);
    });

    it('trims recruiterId, sourcingChannel, workMode, and requisitionStatus and omits whitespace-only values', async () => {
      const repository = createMockRepository();
      repository.getRecruitmentOverview.mockResolvedValue({
        totalJobs: 5,
        totalCandidates: 40,
        totalApplications: 60,
        totalHires: 4,
      });

      const service = new AnalyticsService(repository);

      await service.getRecruitmentOverview({
        recruiterId: '  rec-7  ',
        sourcingChannel: '  linkedin  ',
        workMode: '  remote  ',
        requisitionStatus: '  open  ',
      });

      expect(repository.getRecruitmentOverview).toHaveBeenNthCalledWith(1, {
        recruiterId: 'rec-7',
        sourcingChannel: 'linkedin',
        workMode: 'remote',
        requisitionStatus: 'open',
      });

      await service.getRecruitmentOverview({
        recruiterId: '  rec-7  ',
        sourcingChannel: '   ',
        workMode: '\t\n',
        requisitionStatus: '',
      });

      expect(repository.getRecruitmentOverview).toHaveBeenNthCalledWith(2, {
        recruiterId: 'rec-7',
      });

      await service.getRecruitmentOverview({
        recruiterId: '   ',
        sourcingChannel: '  ',
        workMode: '',
        requisitionStatus: '   ',
      });

      expect(repository.getRecruitmentOverview).toHaveBeenNthCalledWith(3);
    });

    it.each([
      ['reversed range', { from: '2026-05-10', to: '2026-05-01' }],
      ['non-ISO format', { from: '05/01/2026', to: '2026-05-10' }],
      ['calendar rollover date', { from: '2026-02-30', to: '2026-03-05' }],
      ['invalid date-time rollover', { from: '2026-02-29T12:00:00Z' }],
    ])('rejects invalid date filters (%s) without calling repository', async (_label, dateRange) => {
      const repository = createMockRepository();
      const service = new AnalyticsService(repository);

      await expect(service.getRecruitmentOverview({ dateRange })).rejects.toThrow(/Invalid/);
      expect(repository.getRecruitmentOverview).not.toHaveBeenCalled();
    });
  });

  describe('getRecruitmentFunnel', () => {
    it('preserves repository-provided stage conversion rates without recalculating them', async () => {
      const repository = createMockRepository();
      const funnel: RecruitmentFunnelAnalytics = {
        stages: [
          { stageName: 'Applied', applicationCount: 100, conversionRate: 1 },
          { stageName: 'Screened', applicationCount: 40, conversionRate: 0.4 },
          { stageName: 'Interview', applicationCount: 10, conversionRate: 0.25 },
          { stageName: 'Hired', applicationCount: 2, conversionRate: 0.2 },
        ],
        totalApplications: 100,
        overallConversionRate: 0.02,
      };
      repository.getRecruitmentFunnel.mockResolvedValueOnce(funnel);

      const service = new AnalyticsService(repository);
      const result = await service.getRecruitmentFunnel();

      expect(result.stages).toEqual(funnel.stages);
      expect(result.overallConversionRate).toBe(0.02);
    });

    it('preserves null stage conversion rates returned by the repository', async () => {
      const repository = createMockRepository();
      repository.getRecruitmentFunnel.mockResolvedValueOnce({
        stages: [
          { stageName: 'Applied', applicationCount: 50, conversionRate: null },
          { stageName: 'Screened', applicationCount: 0, conversionRate: null },
          { stageName: 'Interview', applicationCount: 0, conversionRate: null },
        ],
        totalApplications: 50,
        overallConversionRate: null,
      });

      const service = new AnalyticsService(repository);
      const result = await service.getRecruitmentFunnel();

      expect(result.stages.map((s) => s.conversionRate)).toEqual([null, null, null]);
      expect(result.overallConversionRate).toBeNull();
    });

    it('does not assume stage ordering by volume or reject increasing stage counts', async () => {
      const repository = createMockRepository();
      const stages = [
        { stageName: 'Screened', applicationCount: 0, conversionRate: null },
        { stageName: 'Offer', applicationCount: 12, conversionRate: null },
        { stageName: 'Applied', applicationCount: 10, conversionRate: null },
      ];
      repository.getRecruitmentFunnel.mockResolvedValueOnce({
        stages,
        totalApplications: 22,
        overallConversionRate: 0.1,
      });

      const service = new AnalyticsService(repository);
      const result = await service.getRecruitmentFunnel();

      expect(result.stages).toEqual(stages);
      expect(result.overallConversionRate).toBe(0.1);
    });

    it('preserves overallConversionRate when stages are empty and returns null when totalApplications is zero', async () => {
      const repository = createMockRepository();
      repository.getRecruitmentFunnel
        .mockResolvedValueOnce({
          stages: [{ stageName: 'Applied', applicationCount: 0, conversionRate: null }],
          totalApplications: 0,
          overallConversionRate: 0.5,
        })
        .mockResolvedValueOnce({
          stages: [],
          totalApplications: 10,
          overallConversionRate: 0.2,
        });

      const service = new AnalyticsService(repository);

      expect((await service.getRecruitmentFunnel()).overallConversionRate).toBeNull();
      expect((await service.getRecruitmentFunnel()).overallConversionRate).toBe(0.2);
    });

    it.each([
      [
        'negative count',
        [{ stageName: 'Applied', applicationCount: -1, conversionRate: null }],
      ],
      [
        'NaN count',
        [{ stageName: 'Applied', applicationCount: Number.NaN, conversionRate: null }],
      ],
      [
        'Infinity count',
        [{ stageName: 'Applied', applicationCount: Number.POSITIVE_INFINITY, conversionRate: null }],
      ],
    ])('rejects funnel with %s', async (_label, stages) => {
      const repository = createMockRepository();
      repository.getRecruitmentFunnel.mockResolvedValueOnce({
        stages,
        totalApplications: 10,
        overallConversionRate: null,
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRecruitmentFunnel()).rejects.toThrow(/Invalid/);
    });

    it.each([
      ['negative stage conversionRate', -0.1],
      ['NaN stage conversionRate', Number.NaN],
      ['Infinity stage conversionRate', Number.POSITIVE_INFINITY],
    ])('rejects invalid non-null %s', async (_label, conversionRate) => {
      const repository = createMockRepository();
      repository.getRecruitmentFunnel.mockResolvedValueOnce({
        stages: [{ stageName: 'Screened', applicationCount: 10, conversionRate }],
        totalApplications: 10,
        overallConversionRate: null,
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRecruitmentFunnel()).rejects.toThrow(/conversionRate/);
    });

    it.each([
      ['negative rate', -0.05],
      ['NaN rate', Number.NaN],
      ['Infinity rate', Number.POSITIVE_INFINITY],
    ])('rejects invalid overallConversionRate (%s)', async (_label, overallConversionRate) => {
      const repository = createMockRepository();
      repository.getRecruitmentFunnel.mockResolvedValueOnce({
        stages: [{ stageName: 'Applied', applicationCount: 10, conversionRate: null }],
        totalApplications: 10,
        overallConversionRate,
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRecruitmentFunnel()).rejects.toThrow(/overallConversionRate/);
    });
  });

  describe('getRecruiterPerformance', () => {
    it('delegates to repository, trims filters, and preserves valid recruiter metrics including zero-denominator nulls', async () => {
      const repository = createMockRepository();
      const expected: RecruiterPerformanceAnalytics = {
        recruiters: [
          {
            recruiterId: 'rec-maya',
            recruiterName: 'Maya Patel',
            assignedJobsCount: 1,
            applicationsHandledCount: 3,
            interviewsCount: 5,
            hiresCount: 1,
            applicationsReviewedCount: 3,
            interviewsCoordinatedCount: 4,
            positionsFilledCount: 0,
            averageStageResponseTimeHours: 48,
            slaComplianceRate: 1 / 3,
            slaTargetHours: 48,
          },
          {
            recruiterId: 'rec-noah',
            recruiterName: 'Noah Brooks',
            assignedJobsCount: 1,
            applicationsHandledCount: 1,
            interviewsCount: 0,
            hiresCount: 0,
            applicationsReviewedCount: 0,
            interviewsCoordinatedCount: 0,
            positionsFilledCount: 0,
            averageStageResponseTimeHours: null,
            slaComplianceRate: null,
          },
        ],
        dataFreshnessAtUtc: FIXED_TIMESTAMP,
      };
      repository.getRecruiterPerformance.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      const result = await service.getRecruiterPerformance({
        companyId: '  company-acme  ',
        recruiterId: '   ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getRecruiterPerformance).toHaveBeenCalledWith({
        companyId: 'company-acme',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });
      expect(result).toEqual(expected);
    });

    it.each([
      ['negative assignedJobsCount', { assignedJobsCount: -1 }],
      ['NaN applicationsHandledCount', { applicationsHandledCount: Number.NaN }],
      ['Infinity interviewsCount', { interviewsCount: Number.POSITIVE_INFINITY }],
      ['negative hiresCount', { hiresCount: -1 }],
      ['negative applicationsReviewedCount', { applicationsReviewedCount: -1 }],
      ['NaN interviewsCoordinatedCount', { interviewsCoordinatedCount: Number.NaN }],
      ['Infinity positionsFilledCount', { positionsFilledCount: Number.POSITIVE_INFINITY }],
      ['negative slaTargetHours', { slaTargetHours: -4 }],
    ])('rejects invalid recruiter count (%s)', async (_label, overrides) => {
      const repository = createMockRepository();
      repository.getRecruiterPerformance.mockResolvedValueOnce({
        recruiters: [
          {
            recruiterId: 'rec-1',
            recruiterName: 'Maya Patel',
            assignedJobsCount: 1,
            applicationsHandledCount: 2,
            interviewsCount: 1,
            hiresCount: 0,
            ...overrides,
          },
        ],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRecruiterPerformance()).rejects.toThrow(/Invalid/);
    });

    it.each([
      ['negative response time', -0.5],
      ['NaN response time', Number.NaN],
      ['Infinity response time', Number.POSITIVE_INFINITY],
    ])(
      'rejects invalid averageStageResponseTimeHours (%s)',
      async (_label, averageStageResponseTimeHours) => {
        const repository = createMockRepository();
        repository.getRecruiterPerformance.mockResolvedValueOnce({
          recruiters: [
            {
              recruiterId: 'rec-1',
              recruiterName: 'Maya Patel',
              assignedJobsCount: 1,
              applicationsHandledCount: 1,
              interviewsCount: 0,
              hiresCount: 0,
              averageStageResponseTimeHours,
            },
          ],
        });

        const service = new AnalyticsService(repository);
        await expect(service.getRecruiterPerformance()).rejects.toThrow(
          /averageStageResponseTimeHours/,
        );
      },
    );

    it.each([
      ['negative SLA rate', -0.01],
      ['SLA rate above 1', 1.01],
      ['NaN SLA rate', Number.NaN],
      ['Infinity SLA rate', Number.POSITIVE_INFINITY],
    ])('rejects invalid slaComplianceRate (%s)', async (_label, slaComplianceRate) => {
      const repository = createMockRepository();
      repository.getRecruiterPerformance.mockResolvedValueOnce({
        recruiters: [
          {
            recruiterId: 'rec-1',
            recruiterName: 'Maya Patel',
            assignedJobsCount: 1,
            applicationsHandledCount: 1,
            interviewsCount: 0,
            hiresCount: 0,
            slaComplianceRate,
          },
        ],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRecruiterPerformance()).rejects.toThrow(/slaComplianceRate/);
    });

    it('MongooseAnalyticsRepository throws when openRequisitionStatuses is not configured', async () => {
      const repo = new MongooseAnalyticsRepository('tenant-alpha');
      await expect(repo.getRecruiterPerformance()).rejects.toThrow(/openRequisitionStatuses/);
    });

    it('MongooseAnalyticsRepository separates open vs filled date filters, guards $toUpper, scopes tenant/company, resolves historical names, and handles zero SLA denominator', async () => {
      const syncedAt = new Date('2026-07-16T09:00:00.000Z');
      const dimJobSpy = vi
        .spyOn(DimJobModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof DimJobModel.aggregate>)
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'rec-liam',
              positionsFilledCount: 1,
              maxFreshness: syncedAt,
            },
          ]),
        } as unknown as ReturnType<typeof DimJobModel.aggregate>)
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'rec-liam',
              recruiterName: 'Liam Chen',
            },
          ]),
        } as unknown as ReturnType<typeof DimJobModel.aggregate>);

      const appSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'rec-liam',
              applicationsHandledCount: 2,
              applicationsReviewedCount: 1,
              interviewsCount: 0,
              interviewsCoordinatedCount: 0,
              hiresCount: 0,
              averageStageResponseTimeHours: null,
              slaTrackedCount: 0,
              slaMetCount: 0,
              maxFreshness: syncedAt,
            },
            {
              _id: 'rec-unknown',
              applicationsHandledCount: 1,
              applicationsReviewedCount: 0,
              interviewsCount: 0,
              interviewsCoordinatedCount: 0,
              hiresCount: 0,
              averageStageResponseTimeHours: null,
              slaTrackedCount: 0,
              slaMetCount: 0,
              maxFreshness: syncedAt,
            },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha', {
          openRequisitionStatuses: ['open'],
        });
        const result = await repo.getRecruiterPerformance({
          companyId: '  company-acme  ',
          sourcingChannel: 'LINKEDIN',
          dateRange: { from: '2026-06-05', to: '2026-06-30' },
        });

        expect(result).toEqual({
          recruiters: [
            {
              recruiterId: 'rec-liam',
              recruiterName: 'Liam Chen',
              assignedJobsCount: 0,
              applicationsHandledCount: 2,
              interviewsCount: 0,
              hiresCount: 0,
              applicationsReviewedCount: 1,
              interviewsCoordinatedCount: 0,
              positionsFilledCount: 1,
              averageStageResponseTimeHours: null,
              slaComplianceRate: null,
            },
            {
              recruiterId: 'rec-unknown',
              recruiterName: 'rec-unknown',
              assignedJobsCount: 0,
              applicationsHandledCount: 1,
              interviewsCount: 0,
              hiresCount: 0,
              applicationsReviewedCount: 0,
              interviewsCoordinatedCount: 0,
              positionsFilledCount: 0,
              averageStageResponseTimeHours: null,
              slaComplianceRate: null,
            },
          ],
          dataFreshnessAtUtc: '2026-07-16T09:00:00.000Z',
          deduplicationBasis: {
            uniqueApplicationIds: true,
          },
        });

        const expectedDateQuery = {
          $gte: new Date('2026-06-05T00:00:00.000Z'),
          $lte: new Date('2026-06-30T23:59:59.999Z'),
        };

        const assignedPipeline = dimJobSpy.mock.calls[0]?.[0];
        expect(assignedPipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            recruiterId: { $type: 'string' },
            publishedAt: expectedDateQuery,
          },
        });
        expect(assignedPipeline?.[1]).toEqual({
          $group: {
            _id: '$recruiterId',
            assignedJobsCount: {
              $sum: {
                $cond: [
                  {
                    $cond: [
                      { $eq: [{ $type: '$requisitionStatus' }, 'string'] },
                      { $in: [{ $toUpper: '$requisitionStatus' }, ['OPEN']] },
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
        });

        const filledPipeline = dimJobSpy.mock.calls[1]?.[0];
        expect(filledPipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            recruiterId: { $type: 'string' },
            filledAt: expectedDateQuery,
          },
        });

        const namePipeline = dimJobSpy.mock.calls[2]?.[0];
        expect(namePipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            recruiterId: { $in: ['rec-liam', 'rec-unknown'] },
            recruiterName: { $type: 'string' },
          },
        });

        const appPipeline = appSpy.mock.calls[0]?.[0];
        expect(appPipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            sourcingChannel: 'LINKEDIN',
            recruiterId: { $type: 'string' },
            applicationSubmittedAt: expectedDateQuery,
          },
        });
      } finally {
        dimJobSpy.mockRestore();
        appSpy.mockRestore();
      }
    });
  });

  describe('getTimeToScreen', () => {
    it('delegates to repository and preserves valid average across screened applications', async () => {
      const repository = createMockRepository();
      const expected: TimeToScreenAnalytics = {
        averageTimeToScreenDays: 2,
        screenedApplicationsCount: 5,
        dataFreshnessAtUtc: FIXED_TIMESTAMP,
        deduplicationBasis: {
          uniqueApplicationIds: true,
          uniqueApplicationCount: 5,
        },
      };
      repository.getTimeToScreen.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      const result = await service.getTimeToScreen();

      expect(repository.getTimeToScreen).toHaveBeenCalledTimes(1);
      expect(repository.getTimeToScreen).toHaveBeenCalledWith();
      expect(result).toEqual(expected);
    });

    it('returns null average when no screened applications exist', async () => {
      const repository = createMockRepository();
      repository.getTimeToScreen.mockResolvedValueOnce({
        averageTimeToScreenDays: 3.5,
        screenedApplicationsCount: 0,
      });

      const service = new AnalyticsService(repository);
      const result = await service.getTimeToScreen();

      expect(result).toEqual({
        averageTimeToScreenDays: null,
        screenedApplicationsCount: 0,
      });
    });

    it('trims and forwards company and date-range filters and rejects invalid date filters', async () => {
      const repository = createMockRepository();
      repository.getTimeToScreen.mockResolvedValueOnce({
        averageTimeToScreenDays: 1.5,
        screenedApplicationsCount: 2,
      });

      const service = new AnalyticsService(repository);
      await service.getTimeToScreen({
        companyId: '  company-acme  ',
        departmentId: '   ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getTimeToScreen).toHaveBeenCalledWith({
        companyId: 'company-acme',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });

      await expect(
        service.getTimeToScreen({
          dateRange: { from: '2026-06-30', to: '2026-06-01' },
        }),
      ).rejects.toThrow(/Invalid dateRange/);
      expect(repository.getTimeToScreen).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['negative average', -0.5, 2],
      ['NaN average', Number.NaN, 2],
      ['Infinity average', Number.POSITIVE_INFINITY, 2],
      ['negative count', 1, -1],
      ['NaN count', 1, Number.NaN],
    ])(
      'rejects invalid Time-to-Screen repository values (%s)',
      async (_label, averageTimeToScreenDays, screenedApplicationsCount) => {
        const repository = createMockRepository();
        repository.getTimeToScreen.mockResolvedValueOnce({
          averageTimeToScreenDays,
          screenedApplicationsCount,
        });

        const service = new AnalyticsService(repository);
        await expect(service.getTimeToScreen()).rejects.toThrow(/Invalid/);
      },
    );

    it('MongooseAnalyticsRepository builds a tenant-scoped SRS aggregation pipeline excluding unscreened, invalid, and negative durations', async () => {
      const syncedAt = new Date('2026-07-16T09:00:00.000Z');
      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              averageTimeToScreenDays: 2,
              screenedApplicationsCount: 5,
              maxFreshness: syncedAt,
            },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha');
        const result = await repo.getTimeToScreen({
          companyId: '  company-acme  ',
          dateRange: { from: '2026-06-01', to: '2026-06-30' },
        });

        expect(result).toEqual({
          averageTimeToScreenDays: 2,
          screenedApplicationsCount: 5,
          dataFreshnessAtUtc: '2026-07-16T09:00:00.000Z',
          deduplicationBasis: {
            uniqueApplicationIds: true,
            uniqueApplicationCount: 5,
          },
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        expect(pipeline).toEqual([
          {
            $match: {
              tenantId: 'tenant-alpha',
              companyId: 'company-acme',
              applicationSubmittedAt: {
                $gte: new Date('2026-06-01T00:00:00.000Z'),
                $lte: new Date('2026-06-30T23:59:59.999Z'),
              },
              firstHumanReviewAt: { $type: 'date' },
            },
          },
          {
            $project: {
              dataFreshnessAtUtc: 1,
              durationMs: { $subtract: ['$firstHumanReviewAt', '$applicationSubmittedAt'] },
            },
          },
          {
            $match: {
              durationMs: { $gte: 0 },
            },
          },
          {
            $group: {
              _id: null,
              averageTimeToScreenDays: { $avg: { $divide: ['$durationMs', 86_400_000] } },
              screenedApplicationsCount: { $sum: 1 },
              maxFreshness: { $max: '$dataFreshnessAtUtc' },
            },
          },
        ]);
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository requires valid BSON Date timestamps when unfiltered and returns null when no rows match', async () => {
      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-beta');
        const result = await repo.getTimeToScreen();

        expect(result).toEqual({
          averageTimeToScreenDays: null,
          screenedApplicationsCount: 0,
          deduplicationBasis: {
            uniqueApplicationIds: true,
            uniqueApplicationCount: 0,
          },
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        expect(pipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-beta',
            firstHumanReviewAt: { $type: 'date' },
            applicationSubmittedAt: { $type: 'date' },
          },
        });
      } finally {
        aggregateSpy.mockRestore();
      }
    });
  });

  describe('getRequisitionAging', () => {
    it('delegates to repository and preserves average and requisition aging items', async () => {
      const repository = createMockRepository();
      const expected: RequisitionAgingAnalytics = {
        averageAgeDays: 12.5,
        totalOpenRequisitions: 2,
        requisitions: [
          {
            jobId: 'job-1',
            jobTitle: 'Senior Engineer',
            departmentId: 'dept-eng',
            status: 'OPEN',
            publishedAt: '2026-06-01T09:00:00.000Z',
            ageDays: 15.5,
            excludesPausedDuration: true,
          },
          {
            jobId: 'job-2',
            jobTitle: 'Data Analyst',
            status: 'OPEN',
            publishedAt: '2026-06-07T09:00:00.000Z',
            ageDays: 9.5,
            excludesPausedDuration: true,
          },
        ],
        dataFreshnessAtUtc: FIXED_TIMESTAMP,
      };
      repository.getRequisitionAging.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      const result = await service.getRequisitionAging();

      expect(repository.getRequisitionAging).toHaveBeenCalledTimes(1);
      expect(repository.getRequisitionAging).toHaveBeenCalledWith();
      expect(result).toEqual(expected);
      expect(result.buckets).toBeUndefined();
    });

    it('accepts zero count with null averageAgeDays and empty requisitions', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: null,
        totalOpenRequisitions: 0,
        requisitions: [],
      });

      const service = new AnalyticsService(repository);
      const result = await service.getRequisitionAging();

      expect(result).toEqual({
        averageAgeDays: null,
        totalOpenRequisitions: 0,
        requisitions: [],
      });
    });

    it('rejects zero count when averageAgeDays is non-null', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: 10,
        totalOpenRequisitions: 0,
        requisitions: [],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRequisitionAging()).rejects.toThrow(
        /averageAgeDays must be null when totalOpenRequisitions is 0/,
      );
    });

    it('rejects zero count when requisitions array is non-empty', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: null,
        totalOpenRequisitions: 0,
        requisitions: [
          {
            jobId: 'job-1',
            publishedAt: '2026-06-01T09:00:00.000Z',
            ageDays: 5,
          },
        ],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRequisitionAging()).rejects.toThrow(
        /requisitions length \(1\) must equal totalOpenRequisitions \(0\)/,
      );
    });

    it('rejects positive count when requisitions length does not match', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: 5,
        totalOpenRequisitions: 2,
        requisitions: [
          {
            jobId: 'job-1',
            publishedAt: '2026-06-01T09:00:00.000Z',
            ageDays: 5,
          },
        ],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRequisitionAging()).rejects.toThrow(
        /requisitions length \(1\) must equal totalOpenRequisitions \(2\)/,
      );
    });

    it('rejects positive count when averageAgeDays is null', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: null,
        totalOpenRequisitions: 1,
        requisitions: [
          {
            jobId: 'job-1',
            publishedAt: '2026-06-01T09:00:00.000Z',
            ageDays: 5,
          },
        ],
      });

      const service = new AnalyticsService(repository);
      await expect(service.getRequisitionAging()).rejects.toThrow(
        /averageAgeDays cannot be null when totalOpenRequisitions is greater than 0/,
      );
    });

    it('trims and forwards filters and rejects invalid dates or negative/non-finite ages', async () => {
      const repository = createMockRepository();
      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: 4.25,
        totalOpenRequisitions: 1,
      });

      const service = new AnalyticsService(repository);
      await service.getRequisitionAging({
        companyId: '  company-acme  ',
        departmentId: '   ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getRequisitionAging).toHaveBeenCalledWith({
        companyId: 'company-acme',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });

      await expect(
        service.getRequisitionAging({
          dateRange: { from: '2026-06-30', to: '2026-06-01' },
        }),
      ).rejects.toThrow(/Invalid dateRange/);

      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: -1,
        totalOpenRequisitions: 1,
      });
      await expect(service.getRequisitionAging()).rejects.toThrow(/averageAgeDays/);

      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: 5,
        totalOpenRequisitions: 1,
        requisitions: [
          {
            jobId: 'job-bad',
            publishedAt: 'not-a-date',
            ageDays: 5,
          },
        ],
      });
      await expect(service.getRequisitionAging()).rejects.toThrow(/publishedAt/);

      repository.getRequisitionAging.mockResolvedValueOnce({
        averageAgeDays: 5,
        totalOpenRequisitions: 1,
        requisitions: [
          {
            jobId: 'job-neg',
            publishedAt: '2026-06-01T09:00:00.000Z',
            ageDays: -0.25,
          },
        ],
      });
      await expect(service.getRequisitionAging()).rejects.toThrow(/ageDays/);
    });

    it('MongooseAnalyticsRepository throws when openRequisitionStatuses is not configured', async () => {
      const repo = new MongooseAnalyticsRepository('tenant-alpha');
      await expect(repo.getRequisitionAging()).rejects.toThrow(/openRequisitionStatuses/);
    });

    it('MongooseAnalyticsRepository computes fractional ages excluding pausedDurationMs and maps items oldest first', async () => {
      const asOfUtc = new Date('2026-06-16T21:00:00.000Z');
      const pub1 = new Date('2026-06-01T09:00:00.000Z');
      const pub2 = new Date('2026-06-06T09:00:00.000Z');
      const synced1 = new Date('2026-07-10T00:00:00.000Z');
      const synced2 = new Date('2026-07-16T09:00:00.000Z');

      const aggregateSpy = vi
        .spyOn(DimJobModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              jobId: 'job-a1',
              title: 'Senior Backend Engineer',
              departmentId: 'dept-eng',
              requisitionStatus: 'OPEN',
              publishedAt: pub1,
              lastSyncedAtUtc: synced1,
              ageDays: 15.5,
            },
            {
              jobId: 'job-a3',
              title: 'Platform SRE',
              requisitionStatus: 'PAUSED',
              publishedAt: pub2,
              lastSyncedAtUtc: synced2,
              ageDays: 8.5,
            },
          ]),
        } as unknown as ReturnType<typeof DimJobModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha', {
          openRequisitionStatuses: ['open', 'paused'],
          excludePausedDuration: true,
          now: () => asOfUtc,
        });

        const result = await repo.getRequisitionAging({
          companyId: '  company-acme  ',
          sourcingChannel: 'LINKEDIN',
          dateRange: { from: '2026-06-01', to: '2026-06-30' },
        });

        expect(result).toEqual({
          averageAgeDays: 12,
          totalOpenRequisitions: 2,
          requisitions: [
            {
              jobId: 'job-a1',
              jobTitle: 'Senior Backend Engineer',
              departmentId: 'dept-eng',
              status: 'OPEN',
              publishedAt: '2026-06-01T09:00:00.000Z',
              ageDays: 15.5,
              excludesPausedDuration: true,
            },
            {
              jobId: 'job-a3',
              jobTitle: 'Platform SRE',
              status: 'PAUSED',
              publishedAt: '2026-06-06T09:00:00.000Z',
              ageDays: 8.5,
              excludesPausedDuration: true,
            },
          ],
          dataFreshnessAtUtc: '2026-07-16T09:00:00.000Z',
        });
        expect(result.buckets).toBeUndefined();

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        expect(pipeline).toEqual([
          {
            $match: {
              tenantId: 'tenant-alpha',
              companyId: 'company-acme',
              publishedAt: {
                $gte: new Date('2026-06-01T00:00:00.000Z'),
                $lte: new Date('2026-06-30T23:59:59.999Z'),
              },
              filledAt: { $eq: null },
              closedAt: { $eq: null },
            },
          },
          {
            $match: {
              $expr: {
                $cond: [
                  { $eq: [{ $type: '$requisitionStatus' }, 'string'] },
                  { $in: [{ $toUpper: '$requisitionStatus' }, ['OPEN', 'PAUSED']] },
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
              hasValidPausedDuration: {
                $or: [
                  { $eq: [{ $ifNull: ['$pausedDurationMs', null] }, null] },
                  { $isNumber: '$pausedDurationMs' },
                ],
              },
              pausedMs: { $ifNull: ['$pausedDurationMs', 0] },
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
              ageDays: { $divide: ['$netDurationMs', 86_400_000] },
            },
          },
          { $sort: { ageDays: -1, jobId: 1 } },
        ]);
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository disables paused-duration subtraction when excludePausedDuration is false and rejects invalid clock dates', async () => {
      const asOfUtc = new Date('2026-06-16T09:00:00.000Z');
      const aggregateSpy = vi
        .spyOn(DimJobModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof DimJobModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-beta', {
          openRequisitionStatuses: ['OPEN'],
          excludePausedDuration: false,
          now: () => asOfUtc,
        });

        const empty = await repo.getRequisitionAging();
        expect(empty).toEqual({
          averageAgeDays: null,
          totalOpenRequisitions: 0,
          requisitions: [],
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        expect(pipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-beta',
            publishedAt: { $type: 'date' },
            filledAt: { $eq: null },
            closedAt: { $eq: null },
          },
        });
        expect(pipeline?.[2]).toMatchObject({
          $project: {
            pausedMs: 0,
            hasValidPausedDuration: true,
          },
        });

        const badClockRepo = new MongooseAnalyticsRepository('tenant-beta', {
          openRequisitionStatuses: ['OPEN'],
          now: () => new Date('invalid'),
        });
        await expect(badClockRepo.getRequisitionAging()).rejects.toThrow(
          /Invalid repository clock timestamp/,
        );
      } finally {
        aggregateSpy.mockRestore();
      }
    });
  });

  describe('getSourcingChannelEffectiveness', () => {
    it('delegates to repository, trims filters, and preserves valid multi-channel metrics including zero-score and boundary conversion rates', async () => {
      const repository = createMockRepository();
      const expected: SourcingChannelAnalytics = {
        channels: [
          {
            channel: 'LINKEDIN',
            applicationCount: 2,
            shortlistedCount: 2,
            hiresCount: 1,
            conversionRate: 0.5,
            scoredApplicationsCount: 1,
            averageAiMatchScore: 0.91,
          },
          {
            channel: 'REFERRAL',
            applicationCount: 2,
            shortlistedCount: 1,
            hiresCount: 2,
            conversionRate: 1,
            scoredApplicationsCount: 2,
            averageAiMatchScore: 0.695,
          },
          {
            channel: 'CAREER_SITE',
            applicationCount: 1,
            shortlistedCount: 0,
            hiresCount: 0,
            conversionRate: 0,
            scoredApplicationsCount: 0,
            averageAiMatchScore: null,
          },
          {
            channel: 'UNSPECIFIED',
            applicationCount: 0,
            shortlistedCount: 0,
            hiresCount: 0,
            conversionRate: null,
            scoredApplicationsCount: 0,
            averageAiMatchScore: null,
          },
        ],
        totalApplications: 5,
        dataFreshnessAtUtc: FIXED_TIMESTAMP,
        deduplicationBasis: {
          uniqueApplicationIds: true,
          latestActiveEvaluationsOnly: true,
          uniqueApplicationCount: 5,
        },
      };
      repository.getSourcingChannelEffectiveness.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      const result = await service.getSourcingChannelEffectiveness({
        companyId: '  company-acme  ',
        sourcingChannel: '   ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getSourcingChannelEffectiveness).toHaveBeenCalledWith({
        companyId: 'company-acme',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });
      expect(result).toEqual(expected);
    });

    it('accepts empty channels with zero totalApplications', async () => {
      const repository = createMockRepository();
      const expected: SourcingChannelAnalytics = {
        channels: [],
        totalApplications: 0,
      };
      repository.getSourcingChannelEffectiveness.mockResolvedValueOnce(expected);

      const service = new AnalyticsService(repository);
      await expect(service.getSourcingChannelEffectiveness()).resolves.toEqual(expected);
    });

    it.each([
      [
        'totalApplications mismatch',
        {
          totalApplications: 3,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              shortlistedCount: 1,
              hiresCount: 1,
              conversionRate: 0.5,
              scoredApplicationsCount: 2,
              averageAiMatchScore: 0.8,
            },
          ],
        },
      ],
      [
        'negative applicationCount',
        {
          totalApplications: -1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: -1,
              hiresCount: 0,
              conversionRate: null,
            },
          ],
        },
      ],
      [
        'hiresCount exceeding applicationCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 2,
              conversionRate: 1,
            },
          ],
        },
      ],
      [
        'shortlistedCount exceeding applicationCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              shortlistedCount: 2,
              hiresCount: 0,
              conversionRate: 0,
            },
          ],
        },
      ],
      [
        'scoredApplicationsCount exceeding applicationCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 2,
              averageAiMatchScore: 0.7,
            },
          ],
        },
      ],
      [
        'non-null conversionRate when applicationCount is 0',
        {
          totalApplications: 0,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 0,
              hiresCount: 0,
              conversionRate: 0,
            },
          ],
        },
      ],
      [
        'null conversionRate when applicationCount is positive',
        {
          totalApplications: 2,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              hiresCount: 1,
              conversionRate: null,
            },
          ],
        },
      ],
      [
        'conversionRate below 0',
        {
          totalApplications: 2,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              hiresCount: 0,
              conversionRate: -0.1,
            },
          ],
        },
      ],
      [
        'conversionRate above 1',
        {
          totalApplications: 2,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              hiresCount: 2,
              conversionRate: 1.01,
            },
          ],
        },
      ],
      [
        'non-null averageAiMatchScore when scoredApplicationsCount is 0',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 0,
              averageAiMatchScore: 0.5,
            },
          ],
        },
      ],
      [
        'null averageAiMatchScore when scoredApplicationsCount is positive',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 1,
              averageAiMatchScore: null,
            },
          ],
        },
      ],
      [
        'non-finite averageAiMatchScore when scoredApplicationsCount is positive',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 1,
              averageAiMatchScore: Number.POSITIVE_INFINITY,
            },
          ],
        },
      ],
      [
        'NaN conversionRate',
        {
          totalApplications: 2,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              hiresCount: 1,
              conversionRate: Number.NaN,
            },
          ],
        },
      ],
      [
        'NaN averageAiMatchScore',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 1,
              averageAiMatchScore: Number.NaN,
            },
          ],
        },
      ],
      [
        'negative hiresCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: -1,
              conversionRate: 0,
            },
          ],
        },
      ],
      [
        'negative shortlistedCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              shortlistedCount: -1,
              hiresCount: 0,
              conversionRate: 0,
            },
          ],
        },
      ],
      [
        'negative scoredApplicationsCount',
        {
          totalApplications: 1,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: -1,
              averageAiMatchScore: null,
            },
          ],
        },
      ],
      [
        'duplicate channel names',
        {
          totalApplications: 2,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
            },
            {
              channel: 'LINKEDIN',
              applicationCount: 1,
              hiresCount: 1,
              conversionRate: 1,
            },
          ],
        },
      ],
      [
        'blank channel name',
        {
          totalApplications: 1,
          channels: [
            {
              channel: '   ',
              applicationCount: 1,
              hiresCount: 0,
              conversionRate: 0,
            },
          ],
        },
      ],
      [
        'incorrect conversionRate calculation',
        {
          totalApplications: 4,
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 4,
              hiresCount: 1,
              conversionRate: 0.5,
            },
          ],
        },
      ],
    ])('rejects invalid sourcing channel response (%s)', async (_label, payload) => {
      const repository = createMockRepository();
      repository.getSourcingChannelEffectiveness.mockResolvedValueOnce(payload);

      const service = new AnalyticsService(repository);
      await expect(service.getSourcingChannelEffectiveness()).rejects.toThrow(/Invalid/);
    });

    it('MongooseAnalyticsRepository builds tenant/company-scoped pipeline with active FactAICalibration lookup, deduplication, and UNSPECIFIED fallback', async () => {
      const appFreshness = new Date('2026-07-16T09:00:00.000Z');
      const evalFreshness = new Date('2026-07-20T12:00:00.000Z');

      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'LINKEDIN',
              applicationCount: 2,
              shortlistedCount: 2,
              hiresCount: 1,
              scoredApplicationsCount: 1,
              averageAiMatchScore: 0.91,
              maxAppFreshness: appFreshness,
              maxEvaluatedAt: evalFreshness,
            },
            {
              _id: 'UNSPECIFIED',
              applicationCount: 1,
              shortlistedCount: 0,
              hiresCount: 0,
              scoredApplicationsCount: 0,
              averageAiMatchScore: null,
              maxAppFreshness: appFreshness,
              maxEvaluatedAt: null,
            },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha');
        const result = await repo.getSourcingChannelEffectiveness({
          companyId: '  company-acme  ',
          departmentId: 'dept-eng',
          dateRange: { from: '2026-06-01', to: '2026-06-30' },
        });

        expect(result).toEqual({
          channels: [
            {
              channel: 'LINKEDIN',
              applicationCount: 2,
              shortlistedCount: 2,
              hiresCount: 1,
              conversionRate: 0.5,
              scoredApplicationsCount: 1,
              averageAiMatchScore: 0.91,
            },
            {
              channel: 'UNSPECIFIED',
              applicationCount: 1,
              shortlistedCount: 0,
              hiresCount: 0,
              conversionRate: 0,
              scoredApplicationsCount: 0,
              averageAiMatchScore: null,
            },
          ],
          totalApplications: 3,
          dataFreshnessAtUtc: '2026-07-20T12:00:00.000Z',
          deduplicationBasis: {
            uniqueApplicationIds: true,
            latestActiveEvaluationsOnly: true,
            uniqueApplicationCount: 3,
          },
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        expect(pipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            departmentId: 'dept-eng',
            applicationSubmittedAt: {
              $gte: new Date('2026-06-01T00:00:00.000Z'),
              $lte: new Date('2026-06-30T23:59:59.999Z'),
            },
          },
        });
        // Deterministic sort + defensive deduplication by canonical applicationId BEFORE $lookup.
        expect(pipeline?.[1]).toEqual({
          $sort: { dataFreshnessAtUtc: -1, _id: 1 },
        });
        expect(pipeline?.[2]).toEqual({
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
        });
        expect(pipeline?.[3]).toEqual({
          $lookup: {
            from: 'fact_ai_calibration',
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
        });
        // Safe string trim + UNSPECIFIED fallback + finite numeric compositeScore check (no scale limits).
        expect(pipeline?.[4]).toEqual({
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
        });
        expect(pipeline?.[5]).toMatchObject({
          $group: {
            _id: '$channel',
            applicationCount: { $sum: 1 },
            shortlistedCount: { $sum: '$isShortlisted' },
            hiresCount: { $sum: '$isHired' },
            averageAiMatchScore: { $avg: '$validCompositeScore' },
          },
        });
        expect(pipeline?.[6]).toEqual({ $sort: { applicationCount: -1, _id: 1 } });
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository uses whichever freshness timestamp is present when the other source is null', async () => {
      const appFreshness = new Date('2026-07-16T09:00:00.000Z');
      const evalFreshness = new Date('2026-07-22T15:30:00.000Z');

      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'LINKEDIN',
              applicationCount: 1,
              shortlistedCount: 0,
              hiresCount: 0,
              scoredApplicationsCount: 1,
              averageAiMatchScore: 0.8,
              maxAppFreshness: null,
              maxEvaluatedAt: evalFreshness,
            },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>)
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              _id: 'REFERRAL',
              applicationCount: 1,
              shortlistedCount: 0,
              hiresCount: 0,
              scoredApplicationsCount: 0,
              averageAiMatchScore: null,
              maxAppFreshness: appFreshness,
              maxEvaluatedAt: null,
            },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha');

        const evalOnly = await repo.getSourcingChannelEffectiveness();
        expect(evalOnly.dataFreshnessAtUtc).toBe('2026-07-22T15:30:00.000Z');

        const appOnly = await repo.getSourcingChannelEffectiveness();
        expect(appOnly.dataFreshnessAtUtc).toBe('2026-07-16T09:00:00.000Z');
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository returns empty channels and omits freshness when no applications match', async () => {
      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-empty');
        const result = await repo.getSourcingChannelEffectiveness();

        expect(result).toEqual({
          channels: [],
          totalApplications: 0,
          deduplicationBasis: {
            uniqueApplicationIds: true,
            latestActiveEvaluationsOnly: true,
            uniqueApplicationCount: 0,
          },
        });
        expect(result.dataFreshnessAtUtc).toBeUndefined();
      } finally {
        aggregateSpy.mockRestore();
      }
    });
  });

  describe('getSkillGaps', () => {
    it('reconciles totalOccurrences from missingSkills entries', async () => {
      const repository = createMockRepository();
      const repoResponse: SkillGapAnalytics = {
        missingSkills: [
          { skillId: 'sk-1', skillName: 'TypeScript', occurrenceCount: 7 },
          { skillName: 'Kubernetes', occurrenceCount: 3 },
          { skillName: 'GraphQL', occurrenceCount: 5 },
        ],
        totalOccurrences: 999,
      };
      repository.getSkillGaps.mockResolvedValueOnce(repoResponse);

      const service = new AnalyticsService(repository);
      const result = await service.getSkillGaps();

      expect(result.totalOccurrences).toBe(15);
      expect(result.missingSkills).toEqual(repoResponse.missingSkills);
    });

    it('accepts zero denominator with null prevalenceRate and trims/forwards filters', async () => {
      const repository = createMockRepository();
      repository.getSkillGaps.mockResolvedValueOnce({
        missingSkills: [
          {
            skillId: 'sk-zero',
            skillName: 'Rust',
            occurrenceCount: 0,
            evaluatedApplicantsCount: 0,
            prevalenceRate: null,
          },
        ],
        totalOccurrences: 0,
        evaluatedApplicationsCount: 0,
      });

      const service = new AnalyticsService(repository);
      const result = await service.getSkillGaps({
        companyId: '  company-acme  ',
        jobId: '   ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getSkillGaps).toHaveBeenCalledWith({
        companyId: 'company-acme',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });
      expect(result.totalOccurrences).toBe(0);
      expect(result.missingSkills[0]?.prevalenceRate).toBeNull();

      await expect(
        service.getSkillGaps({
          dateRange: { from: '2026-06-30', to: '2026-06-01' },
        }),
      ).rejects.toThrow(/Invalid dateRange/);
    });

    it.each([
      [
        'negative occurrenceCount',
        {
          totalOccurrences: 0,
          missingSkills: [{ skillName: 'TypeScript', occurrenceCount: -1 }],
        },
      ],
      [
        'NaN occurrenceCount',
        {
          totalOccurrences: 0,
          missingSkills: [{ skillName: 'TypeScript', occurrenceCount: Number.NaN }],
        },
      ],
      [
        'Infinity occurrenceCount',
        {
          totalOccurrences: 0,
          missingSkills: [{ skillName: 'TypeScript', occurrenceCount: Number.POSITIVE_INFINITY }],
        },
      ],
      [
        'negative evaluatedApplicantsCount',
        {
          totalOccurrences: 0,
          missingSkills: [
            {
              skillName: 'TypeScript',
              occurrenceCount: 0,
              evaluatedApplicantsCount: -1,
              prevalenceRate: null,
            },
          ],
        },
      ],
      [
        'NaN evaluatedApplicantsCount',
        {
          totalOccurrences: 0,
          missingSkills: [
            {
              skillName: 'TypeScript',
              occurrenceCount: 0,
              evaluatedApplicantsCount: Number.NaN,
              prevalenceRate: null,
            },
          ],
        },
      ],
      [
        'Infinity evaluatedApplicantsCount',
        {
          totalOccurrences: 0,
          missingSkills: [
            {
              skillName: 'TypeScript',
              occurrenceCount: 0,
              evaluatedApplicantsCount: Number.POSITIVE_INFINITY,
              prevalenceRate: null,
            },
          ],
        },
      ],
      [
        'negative evaluatedApplicationsCount',
        {
          totalOccurrences: 0,
          evaluatedApplicationsCount: -1,
          missingSkills: [],
        },
      ],
      [
        'NaN evaluatedApplicationsCount',
        {
          totalOccurrences: 0,
          evaluatedApplicationsCount: Number.NaN,
          missingSkills: [],
        },
      ],
      [
        'Infinity evaluatedApplicationsCount',
        {
          totalOccurrences: 0,
          evaluatedApplicationsCount: Number.POSITIVE_INFINITY,
          missingSkills: [],
        },
      ],
      [
        'occurrenceCount exceeding evaluatedApplicantsCount',
        {
          totalOccurrences: 3,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 3,
              evaluatedApplicantsCount: 2,
              prevalenceRate: 1,
            },
          ],
        },
      ],
      [
        'prevalenceRate below 0',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 2,
              prevalenceRate: -0.1,
            },
          ],
        },
      ],
      [
        'prevalenceRate above 1',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 2,
              prevalenceRate: 1.1,
            },
          ],
        },
      ],
      [
        'NaN prevalenceRate',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 2,
              prevalenceRate: Number.NaN,
            },
          ],
        },
      ],
      [
        'Infinity prevalenceRate',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 2,
              prevalenceRate: Number.POSITIVE_INFINITY,
            },
          ],
        },
      ],
      [
        'non-null prevalenceRate when evaluatedApplicantsCount is 0',
        {
          totalOccurrences: 0,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 0,
              evaluatedApplicantsCount: 0,
              prevalenceRate: 0,
            },
          ],
        },
      ],
      [
        'null prevalenceRate when evaluatedApplicantsCount is positive',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'MongoDB',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 2,
              prevalenceRate: null,
            },
          ],
        },
      ],
      [
        'inconsistent prevalenceRate calculation',
        {
          totalOccurrences: 1,
          missingSkills: [
            {
              skillName: 'TypeScript',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 4,
              prevalenceRate: 0.5,
            },
          ],
        },
      ],
      [
        'blank skillName',
        {
          totalOccurrences: 0,
          missingSkills: [{ skillName: '   ', occurrenceCount: 0 }],
        },
      ],
      [
        'duplicate non-empty skillId',
        {
          totalOccurrences: 2,
          missingSkills: [
            { skillId: 'sk-1', skillName: 'TypeScript', occurrenceCount: 1 },
            { skillId: '  sk-1  ', skillName: 'TypeScript Alt', occurrenceCount: 1 },
          ],
        },
      ],
    ])('rejects invalid skill gap response (%s)', async (_label, payload) => {
      const repository = createMockRepository();
      repository.getSkillGaps.mockResolvedValueOnce(payload);

      const service = new AnalyticsService(repository);
      await expect(service.getSkillGaps()).rejects.toThrow(/Invalid/);
    });

    it('MongooseAnalyticsRepository throws when gapStatusValues is not configured', async () => {
      const repo = new MongooseAnalyticsRepository('tenant-alpha');
      await expect(repo.getSkillGaps()).rejects.toThrow(/gapStatusValues/);
    });

    it('MongooseAnalyticsRepository builds guarded tenant/company/date-scoped pipeline with deterministic sorting and two-stage candidate deduplication', async () => {
      const latestEvalAt = new Date('2026-06-11T09:00:00.000Z');
      const aggregateSpy = vi
        .spyOn(FactSkillGapOccurrenceModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            {
              overall: [
                {
                  evaluatedApplicationsCount: 5,
                  maxEvaluatedAt: latestEvalAt,
                },
              ],
              bySkill: [
                {
                  skillId: 'skill-mongo',
                  skillName: 'MongoDB',
                  evaluatedApplicantsCount: 3,
                  occurrenceCount: 3,
                },
                {
                  skillId: 'skill-ts',
                  skillName: 'TypeScript',
                  evaluatedApplicantsCount: 4,
                  occurrenceCount: 1,
                },
              ],
            },
          ]),
        } as unknown as ReturnType<typeof FactSkillGapOccurrenceModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha', {
          gapStatusValues: ['missing', 'partial'],
        });
        const result = await repo.getSkillGaps({
          companyId: '  company-acme  ',
          departmentId: 'dept-eng',
          dateRange: { from: '2026-06-01', to: '2026-06-30' },
        });

        expect(result).toEqual({
          missingSkills: [
            {
              skillId: 'skill-mongo',
              skillName: 'MongoDB',
              occurrenceCount: 3,
              evaluatedApplicantsCount: 3,
              prevalenceRate: 1,
            },
            {
              skillId: 'skill-ts',
              skillName: 'TypeScript',
              occurrenceCount: 1,
              evaluatedApplicantsCount: 4,
              prevalenceRate: 0.25,
            },
          ],
          totalOccurrences: 4,
          evaluatedApplicationsCount: 5,
          dataFreshnessAtUtc: '2026-06-11T09:00:00.000Z',
          deduplicationBasis: {
            uniqueApplicationIds: true,
            latestActiveEvaluationsOnly: true,
            uniqueApplicationCount: 5,
          },
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        // Query-level $type: 'string' matches arrays containing strings, so gapStatus must not be
        // filtered in the first $match stage; keep only tenant/company/date/latest-active filters.
        expect(pipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            departmentId: 'dept-eng',
            evaluatedAt: {
              $gte: new Date('2026-06-01T00:00:00.000Z'),
              $lte: new Date('2026-06-30T23:59:59.999Z'),
            },
            isLatestActiveEvaluation: true,
          },
        });
        expect('gapStatus' in ((pipeline?.[0] as { $match?: Record<string, unknown> })?.$match ?? {})).toBe(
          false,
        );
        // Aggregation $type inside $expr returns 'array' for arrays (excluding array values) and
        // $strLenCP($trim(...)) > 0 excludes empty and whitespace-only strings.
        expect(pipeline?.[1]).toEqual({
          $match: {
            $expr: {
              $cond: [
                { $eq: [{ $type: '$gapStatus' }, 'string'] },
                { $gt: [{ $strLenCP: { $trim: { input: '$gapStatus' } } }, 0] },
                false,
              ],
            },
          },
        });
        expect(pipeline?.[2]).toEqual({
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
                                ['MISSING', 'PARTIAL'],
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
        });
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository handles empty aggregation results cleanly', async () => {
      const aggregateSpy = vi
        .spyOn(FactSkillGapOccurrenceModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof FactSkillGapOccurrenceModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-empty', {
          gapStatusValues: ['MISSING'],
        });
        const result = await repo.getSkillGaps();

        expect(result).toEqual({
          missingSkills: [],
          totalOccurrences: 0,
          evaluatedApplicationsCount: 0,
          deduplicationBasis: {
            uniqueApplicationIds: true,
            latestActiveEvaluationsOnly: true,
            uniqueApplicationCount: 0,
          },
        });
        expect(result.dataFreshnessAtUtc).toBeUndefined();
      } finally {
        aggregateSpy.mockRestore();
      }
    });
  });

  describe('getRoleReadinessDistribution', () => {
    it('returns valid application-level distribution, preserves label casing, and forwards normalized filters', async () => {
      const repository = createMockRepository();
      const repoResponse: RoleReadinessDistributionAnalytics = {
        distribution: [
          { readinessLevel: 'READY_NOW', applicationCount: 2, share: 0.5 },
          { readinessLevel: 'Near_Ready', applicationCount: 1, share: 0.25 },
          { readinessLevel: 'DEVELOPING', applicationCount: 1, share: 0.25 + 5e-13 },
        ],
        totalEvaluatedCount: 4,
        dataFreshnessAtUtc: '2026-07-16T09:00:00.000Z',
        deduplicationBasis: {
          uniqueApplicationIds: true,
          uniqueApplicationCount: 4,
        },
      };
      repository.getRoleReadinessDistribution.mockResolvedValueOnce(repoResponse);

      const service = new AnalyticsService(repository);
      const result = await service.getRoleReadinessDistribution({
        companyId: '  company-acme  ',
        jobId: '   ',
        recruiterId: '  rec-maya  ',
        dateRange: { from: ' 2026-06-01 ', to: ' 2026-06-30 ' },
      });

      expect(repository.getRoleReadinessDistribution).toHaveBeenCalledWith({
        companyId: 'company-acme',
        recruiterId: 'rec-maya',
        dateRange: { from: '2026-06-01', to: '2026-06-30' },
      });
      expect(result).toEqual(repoResponse);
      expect(result.distribution).not.toBe(repoResponse.distribution);
      expect(result.distribution[0]).not.toBe(repoResponse.distribution[0]);

      await expect(
        service.getRoleReadinessDistribution({
          dateRange: { from: '2026-06-30', to: '2026-06-01' },
        }),
      ).rejects.toThrow(/Invalid dateRange/);
    });

    it('accepts zero evaluated applications with an empty distribution', async () => {
      const repository = createMockRepository();
      repository.getRoleReadinessDistribution.mockResolvedValueOnce({
        distribution: [],
        totalEvaluatedCount: 0,
        deduplicationBasis: {
          uniqueApplicationIds: true,
          uniqueApplicationCount: 0,
        },
      });

      const service = new AnalyticsService(repository);
      const result = await service.getRoleReadinessDistribution();

      expect(result.distribution).toEqual([]);
      expect(result.totalEvaluatedCount).toBe(0);
    });

    it.each<[string, RoleReadinessDistributionAnalytics]>([
      [
        'negative totalEvaluatedCount',
        { distribution: [], totalEvaluatedCount: -1 },
      ],
      [
        'NaN totalEvaluatedCount',
        { distribution: [], totalEvaluatedCount: Number.NaN },
      ],
      [
        'Infinity totalEvaluatedCount',
        { distribution: [], totalEvaluatedCount: Number.POSITIVE_INFINITY },
      ],
      [
        'non-empty distribution when totalEvaluatedCount is 0',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 0, share: null }],
          totalEvaluatedCount: 0,
        },
      ],
      [
        'negative applicationCount',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: -1, share: 0 }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'NaN applicationCount',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: Number.NaN, share: 0 }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'Infinity applicationCount',
        {
          distribution: [
            { readinessLevel: 'READY_NOW', applicationCount: Number.POSITIVE_INFINITY, share: 1 },
          ],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'null share when totalEvaluatedCount is positive',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 1, share: null }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'share below 0',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 1, share: -0.1 }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'share above 1',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 1, share: 1.1 }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'NaN share',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 1, share: Number.NaN }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'Infinity share',
        {
          distribution: [
            { readinessLevel: 'READY_NOW', applicationCount: 1, share: Number.POSITIVE_INFINITY },
          ],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'inconsistent share beyond tolerance',
        {
          distribution: [{ readinessLevel: 'READY_NOW', applicationCount: 1, share: 0.4 }],
          totalEvaluatedCount: 2,
        },
      ],
      [
        'blank readinessLevel',
        {
          distribution: [{ readinessLevel: '   ', applicationCount: 1, share: 1 }],
          totalEvaluatedCount: 1,
        },
      ],
      [
        'duplicate readinessLevel after trimming',
        {
          distribution: [
            { readinessLevel: 'READY_NOW', applicationCount: 1, share: 0.5 },
            { readinessLevel: '  READY_NOW  ', applicationCount: 1, share: 0.5 },
          ],
          totalEvaluatedCount: 2,
        },
      ],
      [
        'sum of applicationCount mismatching totalEvaluatedCount',
        {
          distribution: [
            { readinessLevel: 'READY_NOW', applicationCount: 2, share: 2 / 3 },
          ],
          totalEvaluatedCount: 3,
        },
      ],
      [
        'empty distribution when totalEvaluatedCount is positive',
        {
          distribution: [],
          totalEvaluatedCount: 2,
        },
      ],
    ])('rejects invalid role readiness response (%s)', async (_label, payload) => {
      const repository = createMockRepository();
      repository.getRoleReadinessDistribution.mockResolvedValueOnce(payload);

      const service = new AnalyticsService(repository);
      await expect(service.getRoleReadinessDistribution()).rejects.toThrow(/Invalid/);
    });

    it('MongooseAnalyticsRepository builds guarded tenant/company/date-scoped pipeline with deduplication, exact string checks, and latestEvaluationId link requirement', async () => {
      const freshness = new Date('2026-07-16T09:00:00.000Z');
      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            { _id: 'READY_NOW', applicationCount: 2, maxFreshness: freshness },
            { _id: 'Near_Ready', applicationCount: 1, maxFreshness: freshness },
            { _id: 'DEVELOPING', applicationCount: 1, maxFreshness: null },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-alpha');
        const result = await repo.getRoleReadinessDistribution({
          companyId: '  company-acme  ',
          departmentId: 'dept-eng',
          workMode: 'REMOTE',
          dateRange: { from: '2026-06-01', to: '2026-06-30' },
        });

        expect(result).toEqual({
          distribution: [
            { readinessLevel: 'READY_NOW', applicationCount: 2, share: 0.5 },
            { readinessLevel: 'Near_Ready', applicationCount: 1, share: 0.25 },
            { readinessLevel: 'DEVELOPING', applicationCount: 1, share: 0.25 },
          ],
          totalEvaluatedCount: 4,
          dataFreshnessAtUtc: '2026-07-16T09:00:00.000Z',
          deduplicationBasis: {
            uniqueApplicationIds: true,
            uniqueApplicationCount: 4,
          },
        });

        const pipeline = aggregateSpy.mock.calls[0]?.[0];
        // Query-level $type matches arrays containing strings, so neither roleReadinessLevel
        // nor latestEvaluationId may appear in the initial $match stage.
        expect(pipeline?.[0]).toEqual({
          $match: {
            tenantId: 'tenant-alpha',
            companyId: 'company-acme',
            departmentId: 'dept-eng',
            workMode: 'REMOTE',
            applicationSubmittedAt: {
              $gte: new Date('2026-06-01T00:00:00.000Z'),
              $lte: new Date('2026-06-30T23:59:59.999Z'),
            },
          },
        });
        const firstMatch = (pipeline?.[0] as { $match?: Record<string, unknown> })?.$match ?? {};
        expect('roleReadinessLevel' in firstMatch).toBe(false);
        expect('latestEvaluationId' in firstMatch).toBe(false);

        // Deterministic sort before canonical applicationId deduplication.
        expect(pipeline?.[1]).toEqual({ $sort: { dataFreshnessAtUtc: -1, _id: 1 } });
        expect(pipeline?.[2]).toEqual({
          $group: {
            _id: '$applicationId',
            roleReadinessLevel: { $first: '$roleReadinessLevel' },
            latestEvaluationId: { $first: '$latestEvaluationId' },
            dataFreshnessAtUtc: { $first: '$dataFreshnessAtUtc' },
          },
        });

        // Aggregation $type inside $expr rejects missing, null, non-string, and array values;
        // $strLenCP($trim(...)) > 0 rejects empty and whitespace-only strings for both fields
        // (excluding records without an evaluation link such as synthetic app-a5).
        expect(pipeline?.[3]).toEqual({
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
        });

        // Trim label before grouping while preserving original stored casing (no $toUpper/$toLower).
        expect(pipeline?.[4]).toEqual({
          $group: {
            _id: { $trim: { input: '$roleReadinessLevel' } },
            applicationCount: { $sum: 1 },
            maxFreshness: { $max: '$dataFreshnessAtUtc' },
          },
        });
        expect(pipeline?.[5]).toEqual({ $sort: { applicationCount: -1, _id: 1 } });
      } finally {
        aggregateSpy.mockRestore();
      }
    });

    it('MongooseAnalyticsRepository handles empty results and zero-denominator shares safely', async () => {
      const aggregateSpy = vi
        .spyOn(FactApplicationMetricsModel, 'aggregate')
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>)
        .mockReturnValueOnce({
          exec: vi.fn().mockResolvedValueOnce([
            { _id: 'READY_NOW', applicationCount: 0, maxFreshness: null },
          ]),
        } as unknown as ReturnType<typeof FactApplicationMetricsModel.aggregate>);

      try {
        const repo = new MongooseAnalyticsRepository('tenant-empty');

        const emptyResult = await repo.getRoleReadinessDistribution();
        expect(emptyResult).toEqual({
          distribution: [],
          totalEvaluatedCount: 0,
          deduplicationBasis: {
            uniqueApplicationIds: true,
            uniqueApplicationCount: 0,
          },
        });
        expect(emptyResult.dataFreshnessAtUtc).toBeUndefined();

        const zeroDenominatorResult = await repo.getRoleReadinessDistribution();
        expect(zeroDenominatorResult.totalEvaluatedCount).toBe(0);
        expect(zeroDenominatorResult.distribution).toEqual([
          { readinessLevel: 'READY_NOW', applicationCount: 0, share: null },
        ]);
      } finally {
        aggregateSpy.mockRestore();
      }
    });
  });

  describe('getAiOperationalMonitoring', () => {
    it('calculates AI request success/failure rates and override rate accurately', async () => {
      const repository = createMockRepository();
      repository.getAiOperationalMonitoring.mockResolvedValueOnce(
        createMonitoring({
          requests: {
            totalRequests: 200,
            successCount: 150,
            failureCount: 30,
            successRate: 0.1,
            failureRate: 0.9,
          },
          overrides: {
            totalOverrides: 6,
            totalEvaluationsReviewed: 24,
            overrideRate: 0.99,
          },
        }),
      );

      const service = new AnalyticsService(repository);
      const result = await service.getAiOperationalMonitoring();

      expect(result.requests.successRate).toBe(0.75);
      expect(result.requests.failureRate).toBe(0.15);
      expect(result.overrides.overrideRate).toBe(0.25);
    });

    it('returns null rates when request or evaluation denominators are zero', async () => {
      const repository = createMockRepository();
      repository.getAiOperationalMonitoring.mockResolvedValueOnce(
        createMonitoring({
          requests: {
            totalRequests: 0,
            successCount: 0,
            failureCount: 0,
            successRate: 1,
            failureRate: 0,
          },
          overrides: {
            totalOverrides: 0,
            totalEvaluationsReviewed: 0,
            overrideRate: 1,
          },
        }),
      );

      const service = new AnalyticsService(repository);
      const result = await service.getAiOperationalMonitoring();

      expect(result.requests.successRate).toBeNull();
      expect(result.requests.failureRate).toBeNull();
      expect(result.overrides.overrideRate).toBeNull();
    });

    it.each([
      ['negative totalRequests', { totalRequests: -1, successCount: 0, failureCount: 0 }],
      ['negative successCount', { totalRequests: 10, successCount: -1, failureCount: 0 }],
      ['negative failureCount', { totalRequests: 10, successCount: 0, failureCount: -1 }],
      ['NaN totalRequests', { totalRequests: Number.NaN, successCount: 0, failureCount: 0 }],
      [
        'Infinity failureCount',
        { totalRequests: 10, successCount: 0, failureCount: Number.POSITIVE_INFINITY },
      ],
      [
        'successCount + failureCount exceeding totalRequests',
        { totalRequests: 10, successCount: 6, failureCount: 5 },
      ],
      [
        'overflowing sum of successCount + failureCount',
        {
          totalRequests: Number.MAX_VALUE,
          successCount: Number.MAX_VALUE,
          failureCount: Number.MAX_VALUE,
        },
      ],
    ])('rejects invalid AI request metrics (%s)', async (_label, requests) => {
      const repository = createMockRepository();
      repository.getAiOperationalMonitoring.mockResolvedValueOnce(createMonitoring({ requests }));

      const service = new AnalyticsService(repository);
      await expect(service.getAiOperationalMonitoring()).rejects.toThrow(/Invalid/);
    });

    it('rejects totalOverrides exceeding totalEvaluationsReviewed', async () => {
      const repository = createMockRepository();
      repository.getAiOperationalMonitoring.mockResolvedValueOnce(
        createMonitoring({
          overrides: { totalOverrides: 11, totalEvaluationsReviewed: 10 },
        }),
      );

      const service = new AnalyticsService(repository);
      await expect(service.getAiOperationalMonitoring()).rejects.toThrow(
        /totalOverrides cannot exceed totalEvaluationsReviewed/,
      );
    });
  });

  describe('export jobs & audit records', () => {
    const requester: ExportRequester = {
      userId: '  user-42  ',
      name: '  Ada Lovelace  ',
      email: '   ',
    };

    it('validates date range and requester on export creation and records an audit entry', async () => {
      const repository = createMockRepository();
      const createdJob = createExportJob({ exportId: 'exp-101', format: 'pdf', status: 'pending' });
      const recordedAudit: AnalyticsExportAuditRecord = {
        exportId: 'exp-101',
        requester: { userId: 'user-42', name: 'Ada Lovelace' },
        timestamp: FIXED_TIMESTAMP,
        format: 'pdf',
        status: 'pending',
        requestedDateRange: createdJob.requestedDateRange,
      };
      repository.createExportJob.mockResolvedValueOnce(createdJob);
      repository.recordExportAudit.mockResolvedValueOnce(recordedAudit);

      const service = new AnalyticsService(repository, { now: () => FIXED_TIMESTAMP });

      await expect(
        service.createExportJob(
          { format: 'pdf', dateRange: { from: '2026-02-01', to: '2026-01-01' } },
          { userId: 'user-42' },
        ),
      ).rejects.toThrow(/Invalid dateRange/);

      await expect(
        service.createExportJob(
          { format: 'pdf', dateRange: { from: '2026-01-01', to: '2026-01-31' } },
          { userId: '   ' },
        ),
      ).rejects.toThrow(/requester\.userId/);

      expect(repository.createExportJob).not.toHaveBeenCalled();

      const result = await service.createExportJob(
        {
          format: 'pdf',
          dateRange: { from: ' 2026-01-01 ', to: ' 2026-01-31 ' },
          filters: { companyId: ' comp-1 ', departmentId: '   ' },
        },
        requester,
      );

      expect(result).toEqual(createdJob);
      expect(repository.createExportJob).toHaveBeenCalledWith(
        {
          format: 'pdf',
          dateRange: { from: '2026-01-01', to: '2026-01-31' },
          filters: { companyId: 'comp-1' },
        },
        { userId: 'user-42', name: 'Ada Lovelace' },
      );
      expect(repository.recordExportAudit).toHaveBeenCalledWith(recordedAudit);
    });

    it('follows allowed export lifecycle transitions and creates audit records', async () => {
      const repository = createMockRepository();
      const pendingJob = createExportJob({ exportId: 'exp-200', status: 'pending' });
      const processingJob = createExportJob({
        exportId: 'exp-200',
        status: 'processing',
        completedAt: null,
      });
      const completedJob = createExportJob({
        exportId: 'exp-200',
        status: 'completed',
        completedAt: FIXED_TIMESTAMP,
      });

      repository.getExportJobById
        .mockResolvedValueOnce(pendingJob)
        .mockResolvedValueOnce(processingJob);
      repository.updateExportJobStatus
        .mockResolvedValueOnce(processingJob)
        .mockResolvedValueOnce(completedJob);
      repository.recordExportAudit.mockImplementation(async (record) => record);

      const service = new AnalyticsService(repository, { now: () => FIXED_TIMESTAMP });

      const movedToProcessing = await service.updateExportJobStatus(
        'exp-200',
        'processing',
        { userId: 'worker-1' },
        { failureReason: 'stale reason' },
      );
      expect(movedToProcessing).toEqual(processingJob);
      expect(repository.updateExportJobStatus).toHaveBeenNthCalledWith(1, 'exp-200', 'processing', {
        completedAt: null,
        failureReason: null,
      });
      expect(repository.recordExportAudit).toHaveBeenNthCalledWith(1, {
        exportId: 'exp-200',
        requester: { userId: 'worker-1' },
        timestamp: FIXED_TIMESTAMP,
        format: 'csv',
        status: 'processing',
        requestedDateRange: processingJob.requestedDateRange,
      });

      const movedToCompleted = await service.updateExportJobStatus('exp-200', 'completed', {
        userId: 'worker-1',
      });
      expect(movedToCompleted).toEqual(completedJob);
      expect(repository.updateExportJobStatus).toHaveBeenNthCalledWith(2, 'exp-200', 'completed', {
        completedAt: FIXED_TIMESTAMP,
        failureReason: null,
      });
      expect(repository.recordExportAudit).toHaveBeenNthCalledWith(2, {
        exportId: 'exp-200',
        requester: { userId: 'worker-1' },
        timestamp: FIXED_TIMESTAMP,
        format: 'csv',
        status: 'completed',
        requestedDateRange: completedJob.requestedDateRange,
      });
    });

    it('includes trimmed failureReason in audit record when transitioning to failed', async () => {
      const repository = createMockRepository();
      const pendingJob = createExportJob({ exportId: 'exp-201', status: 'pending' });
      const failedJob = createExportJob({
        exportId: 'exp-201',
        status: 'failed',
        completedAt: FIXED_TIMESTAMP,
        failureReason: 'Storage timeout',
      });

      repository.getExportJobById.mockResolvedValueOnce(pendingJob);
      repository.updateExportJobStatus.mockResolvedValueOnce(failedJob);
      repository.recordExportAudit.mockImplementation(async (record) => record);

      const service = new AnalyticsService(repository, { now: () => FIXED_TIMESTAMP });
      await service.updateExportJobStatus('exp-201', 'failed', { userId: 'worker-1' }, {
        failureReason: '  Storage timeout  ',
      });

      expect(repository.updateExportJobStatus).toHaveBeenCalledWith('exp-201', 'failed', {
        completedAt: FIXED_TIMESTAMP,
        failureReason: 'Storage timeout',
      });
      expect(repository.recordExportAudit).toHaveBeenCalledWith({
        exportId: 'exp-201',
        requester: { userId: 'worker-1' },
        timestamp: FIXED_TIMESTAMP,
        format: 'csv',
        status: 'failed',
        requestedDateRange: failedJob.requestedDateRange,
        failureReason: 'Storage timeout',
      });
    });

    it.each<[AnalyticsExportStatus, AnalyticsExportStatus]>([
      ['completed', 'pending'],
      ['completed', 'processing'],
      ['completed', 'failed'],
      ['failed', 'pending'],
      ['failed', 'processing'],
      ['failed', 'completed'],
      ['cancelled', 'pending'],
      ['cancelled', 'processing'],
      ['cancelled', 'completed'],
    ])('rejects transition from terminal status "%s" to "%s"', async (current, next) => {
      const repository = createMockRepository();
      repository.getExportJobById.mockResolvedValueOnce(
        createExportJob({ exportId: 'exp-term', status: current, completedAt: FIXED_TIMESTAMP }),
      );

      const service = new AnalyticsService(repository, { now: () => FIXED_TIMESTAMP });

      await expect(
        service.updateExportJobStatus('exp-term', next, { userId: 'user-1' }),
      ).rejects.toThrow(/Invalid export status transition/);
      expect(repository.updateExportJobStatus).not.toHaveBeenCalled();
      expect(repository.recordExportAudit).not.toHaveBeenCalled();
    });

    it('rejects invalid injected clock timestamps on export creation and status updates', async () => {
      const repository = createMockRepository();
      const pendingJob = createExportJob({ exportId: 'exp-clock', status: 'pending' });

      repository.createExportJob.mockResolvedValueOnce(pendingJob);
      repository.getExportJobById.mockResolvedValueOnce(pendingJob);

      const service = new AnalyticsService(repository, { now: () => 'not-a-timestamp' });

      await expect(
        service.createExportJob(
          { format: 'csv', dateRange: { from: '2026-01-01', to: '2026-01-31' } },
          { userId: 'user-1' },
        ),
      ).rejects.toThrow(/Invalid clock timestamp/);
      expect(repository.recordExportAudit).not.toHaveBeenCalled();

      await expect(
        service.updateExportJobStatus('exp-clock', 'cancelled', { userId: 'user-1' }),
      ).rejects.toThrow(/Invalid clock timestamp/);
      expect(repository.updateExportJobStatus).not.toHaveBeenCalled();
    });
  });
});
