// DEV-23 | analytics | synthetic seed script

import { config as loadDotenv } from 'dotenv';
import mongoose, { type QueryFilter, type UpdateQuery } from 'mongoose';
import { connectDB } from '../../config/database';
import {
  AIOperationalMetricModel,
  AnalyticsExportAuditModel,
  AnalyticsExportJobModel,
  DimCompanyModel,
  DimJobModel,
  DimSkillTaxonomyModel,
  FactAICalibrationModel,
  FactApplicationMetricsModel,
  FactSkillGapOccurrenceModel,
  type AIOperationalMetricDocument,
  type AnalyticsExportAuditDocument,
  type AnalyticsExportJobDocument,
  type DimCompanyDocument,
  type DimJobDocument,
  type DimSkillTaxonomyDocument,
  type FactAICalibrationDocument,
  type FactApplicationMetricsDocument,
  type FactSkillGapOccurrenceDocument,
} from './analytics.models';

const MS_PER_DAY = 86_400_000;

/** Prefix applied to every deterministic synthetic DEV-23 seed identifier. */
export const DEV23_SEED_PREFIX = 'dev23-seed-';

/**
 * SYNTHETIC-ONLY classification values used by this seed script.
 * These values are NOT approved production enums — canonical upstream contracts
 * for pipeline stages, hiring outcomes, fit tiers, gap statuses, severity tiers,
 * requisition statuses, and work modes remain pending confirmation.
 */
export const SYNTHETIC_SEED_CLASSIFICATIONS = {
  stageOrder: ['APPLIED', 'HUMAN_REVIEW', 'SHORTLISTED', 'OFFER_EXTENDED', 'HIRED'] as const,
  openRequisitionStatuses: ['OPEN'] as const,
  strongOrGoodFitTiers: ['STRONG_FIT', 'GOOD_FIT'] as const,
  hiredOutcomeValues: ['HIRED'] as const,
  gapStatusValues: ['MISSING', 'PARTIAL'] as const,
  nonGapStatusValues: ['MET'] as const,
  severityTiers: ['NONE', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const,
  requisitionStatuses: ['OPEN', 'PAUSED', 'FILLED', 'DRAFT'] as const,
  workModes: ['REMOTE', 'HYBRID', 'ONSITE'] as const,
} as const;

type PlainSeedDoc<T> = Omit<T, keyof mongoose.Document | 'createdAt' | 'updatedAt'>;

export interface SeedResultSummary {
  inserted: Record<string, number>;
  skippedExisting: Record<string, number>;
  databaseName: string;
}

// ============================================================================
// Deterministic Timestamps (UTC)
// ============================================================================

const BASE_TIME = new Date('2026-06-01T09:00:00.000Z');
const daysAfter = (days: number): Date => new Date(BASE_TIME.getTime() + days * MS_PER_DAY);
const hoursAfter = (base: Date, hours: number): Date =>
  new Date(base.getTime() + hours * 3_600_000);

const SYNC_TIME = daysAfter(45);

// Distinct tenantId and companyId pairs (never equal).
const TENANT_ALPHA = 'dev23-seed-tenant-alpha';
const COMPANY_ACME = 'dev23-seed-company-acme';

const TENANT_BETA = 'dev23-seed-tenant-beta';
const COMPANY_GLOBEX = 'dev23-seed-company-globex';

// ============================================================================
// Synthetic Seed Datasets
// ============================================================================

function buildDimCompanies(): Array<PlainSeedDoc<DimCompanyDocument>> {
  return [
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      companyName: 'Acme Talent Corp (Synthetic)',
      departments: [
        { departmentId: `${DEV23_SEED_PREFIX}dept-eng`, name: 'Engineering' },
        { departmentId: `${DEV23_SEED_PREFIX}dept-data`, name: 'Data Platform' },
      ],
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
    {
      tenantId: TENANT_BETA,
      companyId: COMPANY_GLOBEX,
      companyName: 'Globex Holdings (Synthetic)',
      departments: [{ departmentId: `${DEV23_SEED_PREFIX}dept-ops`, name: 'Operations' }],
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
  ];
}

function buildDimJobs(): Array<PlainSeedDoc<DimJobDocument>> {
  return [
    // Tenant Alpha: open remote job (headcount 2)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      recruiterName: 'Maya Patel',
      title: 'Senior Backend Engineer',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      headcount: 2,
      publishedAt: daysAfter(0),
      pausedDurationMs: 0,
      pauseIntervals: [],
      requiredSkillIds: [
        `${DEV23_SEED_PREFIX}skill-a-ts`,
        `${DEV23_SEED_PREFIX}skill-a-mongo`,
        `${DEV23_SEED_PREFIX}skill-a-k8s`,
      ],
      lastSyncedAtUtc: SYNC_TIME,
    },
    // Tenant Alpha: filled hybrid job with 3 days of paused duration (headcount 1)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      recruiterName: 'Liam Chen',
      title: 'Staff Data Engineer',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      headcount: 1,
      publishedAt: daysAfter(0),
      filledAt: daysAfter(25),
      pausedDurationMs: 3 * MS_PER_DAY,
      pauseIntervals: [{ pausedAt: daysAfter(7), resumedAt: daysAfter(10) }],
      requiredSkillIds: [`${DEV23_SEED_PREFIX}skill-a-ts`, `${DEV23_SEED_PREFIX}skill-a-mongo`],
      lastSyncedAtUtc: SYNC_TIME,
    },
    // Tenant Alpha: paused onsite job with an active open pause interval
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a3`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      recruiterName: 'Maya Patel',
      title: 'Platform SRE',
      workMode: 'ONSITE',
      requisitionStatus: 'PAUSED',
      headcount: 1,
      publishedAt: daysAfter(5),
      pausedDurationMs: 2 * MS_PER_DAY,
      pauseIntervals: [{ pausedAt: daysAfter(12), resumedAt: null }],
      requiredSkillIds: [`${DEV23_SEED_PREFIX}skill-a-k8s`],
      lastSyncedAtUtc: SYNC_TIME,
    },
    // Tenant Alpha: draft job without publishedAt (exercises partial publishedAt index)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a4`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      recruiterName: 'Liam Chen',
      title: 'Draft Analytics Lead',
      workMode: 'REMOTE',
      requisitionStatus: 'DRAFT',
      headcount: 1,
      pausedDurationMs: 0,
      pauseIntervals: [],
      requiredSkillIds: [`${DEV23_SEED_PREFIX}skill-a-ts`],
      lastSyncedAtUtc: SYNC_TIME,
    },
    // Tenant Beta: single open job with zero hires (zero-denominator test tenant)
    {
      tenantId: TENANT_BETA,
      companyId: COMPANY_GLOBEX,
      jobId: `${DEV23_SEED_PREFIX}job-b1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-ops`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-noah`,
      recruiterName: 'Noah Brooks',
      title: 'Operations Analyst',
      workMode: 'ONSITE',
      requisitionStatus: 'OPEN',
      headcount: 1,
      publishedAt: daysAfter(2),
      pausedDurationMs: 0,
      pauseIntervals: [],
      requiredSkillIds: [`${DEV23_SEED_PREFIX}skill-b-ts`],
      lastSyncedAtUtc: SYNC_TIME,
    },
  ];
}

function buildDimSkillTaxonomy(): Array<PlainSeedDoc<DimSkillTaxonomyDocument>> {
  return [
    {
      tenantId: TENANT_ALPHA,
      skillId: `${DEV23_SEED_PREFIX}skill-a-ts`,
      skillName: 'TypeScript',
      normalizedName: 'typescript',
      category: 'Programming',
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
    {
      tenantId: TENANT_ALPHA,
      skillId: `${DEV23_SEED_PREFIX}skill-a-mongo`,
      skillName: 'MongoDB',
      normalizedName: 'mongodb',
      category: 'Database',
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
    {
      tenantId: TENANT_ALPHA,
      skillId: `${DEV23_SEED_PREFIX}skill-a-k8s`,
      skillName: 'Kubernetes',
      normalizedName: 'kubernetes',
      category: 'Infrastructure',
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
    {
      tenantId: TENANT_BETA,
      skillId: `${DEV23_SEED_PREFIX}skill-b-ts`,
      skillName: 'TypeScript',
      normalizedName: 'typescript',
      category: 'Programming',
      isActive: true,
      lastSyncedAtUtc: SYNC_TIME,
    },
  ];
}

function buildFactApplicationMetrics(): Array<PlainSeedDoc<FactApplicationMetricsDocument>> {
  return [
    // a1: candidate a1, job a1, hired (no paused duration), superseded -> latest eval v2
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      currentStage: 'HIRED',
      stageHistory: [
        { stageName: 'APPLIED', enteredAt: daysAfter(2), exitedAt: daysAfter(3) },
        { stageName: 'HUMAN_REVIEW', enteredAt: daysAfter(3), exitedAt: daysAfter(6) },
        { stageName: 'SHORTLISTED', enteredAt: daysAfter(6), exitedAt: daysAfter(14) },
        { stageName: 'OFFER_EXTENDED', enteredAt: daysAfter(14), exitedAt: daysAfter(18) },
        { stageName: 'HIRED', enteredAt: daysAfter(18), exitedAt: null },
      ],
      applicationSubmittedAt: daysAfter(2),
      jobPublishedAt: daysAfter(0),
      firstHumanReviewAt: daysAfter(3),
      shortlistedAt: daysAfter(6),
      offerExtendedAt: daysAfter(14),
      hiredAt: daysAfter(18),
      jobPausedDurationMs: 0,
      interviewsCount: 2,
      interviewsCoordinatedCount: 2,
      wasReviewedByRecruiter: true,
      stageResponseTimeHours: 12,
      slaMet: true,
      roleReadinessLevel: 'READY_NOW',
      latestFitTier: 'STRONG_FIT',
      latestEvaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      latestCompositeScore: 0.91,
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // a2: candidate a2, job a2, hired with 3 days paused duration, overridden GOOD_FIT
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a2`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a2`,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      currentStage: 'HIRED',
      stageHistory: [
        { stageName: 'APPLIED', enteredAt: daysAfter(1), exitedAt: daysAfter(3) },
        { stageName: 'HUMAN_REVIEW', enteredAt: daysAfter(3), exitedAt: daysAfter(8) },
        { stageName: 'SHORTLISTED', enteredAt: daysAfter(8), exitedAt: daysAfter(20) },
        { stageName: 'OFFER_EXTENDED', enteredAt: daysAfter(20), exitedAt: daysAfter(24) },
        { stageName: 'HIRED', enteredAt: daysAfter(24), exitedAt: null },
      ],
      applicationSubmittedAt: daysAfter(1),
      jobPublishedAt: daysAfter(0),
      firstHumanReviewAt: daysAfter(3),
      shortlistedAt: daysAfter(8),
      offerExtendedAt: daysAfter(20),
      hiredAt: daysAfter(24),
      jobPausedDurationMs: 3 * MS_PER_DAY,
      interviewsCount: 3,
      interviewsCoordinatedCount: 2,
      wasReviewedByRecruiter: true,
      stageResponseTimeHours: 18,
      slaMet: true,
      roleReadinessLevel: 'READY_NOW',
      latestFitTier: 'GOOD_FIT',
      latestEvaluationId: `${DEV23_SEED_PREFIX}eval-a2-v1`,
      latestCompositeScore: 0.62,
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // a3: candidate a3, job a1, reached OFFER_EXTENDED but not hired
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a3`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a3`,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      currentStage: 'OFFER_EXTENDED',
      stageHistory: [
        { stageName: 'APPLIED', enteredAt: daysAfter(4), exitedAt: daysAfter(7) },
        { stageName: 'HUMAN_REVIEW', enteredAt: daysAfter(7), exitedAt: daysAfter(11) },
        { stageName: 'SHORTLISTED', enteredAt: daysAfter(11), exitedAt: daysAfter(19) },
        { stageName: 'OFFER_EXTENDED', enteredAt: daysAfter(19), exitedAt: null },
      ],
      applicationSubmittedAt: daysAfter(4),
      jobPublishedAt: daysAfter(0),
      firstHumanReviewAt: daysAfter(7),
      shortlistedAt: daysAfter(11),
      offerExtendedAt: daysAfter(19),
      jobPausedDurationMs: 0,
      interviewsCount: 2,
      interviewsCoordinatedCount: 1,
      wasReviewedByRecruiter: true,
      stageResponseTimeHours: 60,
      slaMet: false,
      roleReadinessLevel: 'NEAR_READY',
      latestFitTier: 'FAIR_FIT',
      latestEvaluationId: `${DEV23_SEED_PREFIX}eval-a3-v1`,
      latestCompositeScore: 0.58,
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // a4: candidate a4, job a2, reviewed only (no shortlist/offer/hire)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a4`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a4`,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'AGENCY',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      currentStage: 'HUMAN_REVIEW',
      stageHistory: [
        { stageName: 'APPLIED', enteredAt: daysAfter(5), exitedAt: daysAfter(6) },
        { stageName: 'HUMAN_REVIEW', enteredAt: daysAfter(6), exitedAt: null },
      ],
      applicationSubmittedAt: daysAfter(5),
      jobPublishedAt: daysAfter(0),
      firstHumanReviewAt: daysAfter(6),
      jobPausedDurationMs: 3 * MS_PER_DAY,
      interviewsCount: 0,
      interviewsCoordinatedCount: 0,
      wasReviewedByRecruiter: true,
      stageResponseTimeHours: 24,
      slaMet: true,
      roleReadinessLevel: 'DEVELOPING',
      latestFitTier: 'WEAK_FIT',
      latestEvaluationId: `${DEV23_SEED_PREFIX}eval-a4-v1`,
      latestCompositeScore: 0.35,
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // a5: candidate a5, job a1, shortlisted (not offered/hired)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a5`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a5`,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      currentStage: 'SHORTLISTED',
      stageHistory: [
        { stageName: 'APPLIED', enteredAt: daysAfter(8), exitedAt: daysAfter(11) },
        { stageName: 'HUMAN_REVIEW', enteredAt: daysAfter(11), exitedAt: daysAfter(15) },
        { stageName: 'SHORTLISTED', enteredAt: daysAfter(15), exitedAt: null },
      ],
      applicationSubmittedAt: daysAfter(8),
      jobPublishedAt: daysAfter(0),
      firstHumanReviewAt: daysAfter(11),
      shortlistedAt: daysAfter(15),
      jobPausedDurationMs: 0,
      interviewsCount: 1,
      interviewsCoordinatedCount: 1,
      wasReviewedByRecruiter: true,
      stageResponseTimeHours: 72,
      slaMet: false,
      roleReadinessLevel: 'NEAR_READY',
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // a6: SAME candidate a1 applying to job a2 (tests candidate deduplication across apps)
    //     Submitted only (no firstHumanReviewAt).
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      applicationId: `${DEV23_SEED_PREFIX}app-a6`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      currentStage: 'APPLIED',
      stageHistory: [],
      applicationSubmittedAt: daysAfter(9),
      jobPublishedAt: daysAfter(0),
      jobPausedDurationMs: 3 * MS_PER_DAY,
      interviewsCount: 0,
      interviewsCoordinatedCount: 0,
      wasReviewedByRecruiter: false,
      latestFitTier: 'GOOD_FIT',
      latestEvaluationId: `${DEV23_SEED_PREFIX}eval-a6-v1`,
      latestCompositeScore: 0.77,
      dataFreshnessAtUtc: SYNC_TIME,
    },
    // Tenant Beta: single submitted-only application (zero denominators for funnel/rates/SLA/time)
    {
      tenantId: TENANT_BETA,
      companyId: COMPANY_GLOBEX,
      applicationId: `${DEV23_SEED_PREFIX}app-b1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-b1`,
      jobId: `${DEV23_SEED_PREFIX}job-b1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-ops`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-noah`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'ONSITE',
      requisitionStatus: 'OPEN',
      currentStage: 'APPLIED',
      stageHistory: [],
      applicationSubmittedAt: daysAfter(10),
      jobPublishedAt: daysAfter(2),
      jobPausedDurationMs: 0,
      interviewsCount: 0,
      interviewsCoordinatedCount: 0,
      wasReviewedByRecruiter: false,
      dataFreshnessAtUtc: SYNC_TIME,
    },
  ];
}

function buildFactAICalibration(): Array<PlainSeedDoc<FactAICalibrationDocument>> {
  return [
    // Superseded evaluation for app-a1 (isLatestActive: false)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v1`,
      idempotencyKey: `${DEV23_SEED_PREFIX}idem-a1-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '1.0.0',
      compositeScore: 0.72,
      fitTier: 'GOOD_FIT',
      wasReviewedByRecruiter: false,
      overrideFlag: false,
      hiredOutcome: 'HIRED',
      isLatestActive: false,
      supersededByEvaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      evaluatedAt: daysAfter(3),
    },
    // Latest active evaluation for app-a1 (isLatestActive: true)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      idempotencyKey: `${DEV23_SEED_PREFIX}idem-a1-v2`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.91,
      fitTier: 'STRONG_FIT',
      recruiterScore: 0.88,
      wasReviewedByRecruiter: true,
      overrideFlag: false,
      hiredOutcome: 'HIRED',
      isLatestActive: true,
      evaluatedAt: daysAfter(5),
    },
    // app-a2: recruiter override with overrideReason; idempotencyKey intentionally omitted
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a2`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a2-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.62,
      fitTier: 'GOOD_FIT',
      recruiterScore: 0.82,
      wasReviewedByRecruiter: true,
      overrideFlag: true,
      overrideReason: 'Strong distributed-systems portfolio verified during panel interview',
      hiredOutcome: 'HIRED',
      isLatestActive: true,
      evaluatedAt: daysAfter(4),
    },
    // app-a3: FAIR_FIT, pending outcome; idempotencyKey intentionally omitted
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a3`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a3-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.58,
      fitTier: 'FAIR_FIT',
      recruiterScore: 0.65,
      wasReviewedByRecruiter: true,
      overrideFlag: false,
      hiredOutcome: 'PENDING',
      isLatestActive: true,
      evaluatedAt: daysAfter(6),
    },
    // app-a4: WEAK_FIT, not hired
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'AGENCY',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a4`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a4-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.35,
      fitTier: 'WEAK_FIT',
      recruiterScore: 0.3,
      wasReviewedByRecruiter: true,
      overrideFlag: false,
      hiredOutcome: 'NOT_HIRED',
      isLatestActive: true,
      evaluatedAt: daysAfter(6),
    },
    // app-a6: second active application for cand-a1
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a6`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a6-v1`,
      idempotencyKey: `${DEV23_SEED_PREFIX}idem-a6-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.77,
      fitTier: 'GOOD_FIT',
      wasReviewedByRecruiter: false,
      overrideFlag: false,
      hiredOutcome: 'PENDING',
      isLatestActive: true,
      evaluatedAt: daysAfter(10),
    },
    // Tenant Beta: unreviewed, pending evaluation (zero override/calibration/hire denominators)
    {
      tenantId: TENANT_BETA,
      companyId: COMPANY_GLOBEX,
      jobId: `${DEV23_SEED_PREFIX}job-b1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-ops`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-noah`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'ONSITE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-b1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-b1-v1`,
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      compositeScore: 0.81,
      fitTier: 'STRONG_FIT',
      wasReviewedByRecruiter: false,
      overrideFlag: false,
      hiredOutcome: 'PENDING',
      isLatestActive: true,
      evaluatedAt: daysAfter(11),
    },
  ];
}

function buildFactSkillGapOccurrences(): Array<PlainSeedDoc<FactSkillGapOccurrenceDocument>> {
  const tsA = { skillId: `${DEV23_SEED_PREFIX}skill-a-ts`, skillName: 'TypeScript' };
  const mongoA = { skillId: `${DEV23_SEED_PREFIX}skill-a-mongo`, skillName: 'MongoDB' };
  const k8sA = { skillId: `${DEV23_SEED_PREFIX}skill-a-k8s`, skillName: 'Kubernetes' };

  return [
    // Superseded evaluation for app-a1 (isLatestActiveEvaluation: false) — must be excluded by queries
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v1`,
      isLatestActiveEvaluation: false,
      ...tsA,
      gapStatus: 'PARTIAL',
      severityTier: 'MEDIUM',
      evaluatedAt: daysAfter(3),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v1`,
      isLatestActiveEvaluation: false,
      ...mongoA,
      gapStatus: 'MISSING',
      severityTier: 'HIGH',
      evaluatedAt: daysAfter(3),
    },
    // Active evaluation for app-a1 (cand-a1 meets TypeScript and MongoDB, partial Kubernetes)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      isLatestActiveEvaluation: true,
      ...tsA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(5),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      isLatestActiveEvaluation: true,
      ...mongoA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(5),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a1-v2`,
      isLatestActiveEvaluation: true,
      ...k8sA,
      gapStatus: 'PARTIAL',
      severityTier: 'LOW',
      evaluatedAt: daysAfter(5),
    },
    // Active evaluation for app-a2 (cand-a2)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a2`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a2`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a2-v1`,
      isLatestActiveEvaluation: true,
      ...tsA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(4),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a2`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a2`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a2-v1`,
      isLatestActiveEvaluation: true,
      ...mongoA,
      gapStatus: 'MISSING',
      severityTier: 'HIGH',
      evaluatedAt: daysAfter(4),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a2`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a2`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a2-v1`,
      isLatestActiveEvaluation: true,
      ...k8sA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(4),
    },
    // Active evaluation for app-a3 (cand-a3)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a3`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a3`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a3-v1`,
      isLatestActiveEvaluation: true,
      ...tsA,
      gapStatus: 'MISSING',
      severityTier: 'HIGH',
      evaluatedAt: daysAfter(6),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-a3`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a3`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a3-v1`,
      isLatestActiveEvaluation: true,
      ...mongoA,
      gapStatus: 'PARTIAL',
      severityTier: 'MEDIUM',
      evaluatedAt: daysAfter(6),
    },
    // Active evaluation for app-a4 (cand-a4)
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'AGENCY',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a4`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a4`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a4-v1`,
      isLatestActiveEvaluation: true,
      ...tsA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(6),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'AGENCY',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a4`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a4`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a4-v1`,
      isLatestActiveEvaluation: true,
      ...k8sA,
      gapStatus: 'MISSING',
      severityTier: 'CRITICAL',
      evaluatedAt: daysAfter(6),
    },
    // Active evaluation for app-a6 (SAME cand-a1 on job-a2): MongoDB is MISSING here,
    // MET on app-a1 — verifies distinct candidateId deduplication in skill-gap prevalence.
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a6`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a6-v1`,
      isLatestActiveEvaluation: true,
      ...tsA,
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(10),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      applicationId: `${DEV23_SEED_PREFIX}app-a6`,
      candidateId: `${DEV23_SEED_PREFIX}cand-a1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-a6-v1`,
      isLatestActiveEvaluation: true,
      ...mongoA,
      gapStatus: 'MISSING',
      severityTier: 'MEDIUM',
      evaluatedAt: daysAfter(10),
    },
    // Tenant Beta: single met skill (0% gap prevalence with denominator 1)
    {
      tenantId: TENANT_BETA,
      companyId: COMPANY_GLOBEX,
      jobId: `${DEV23_SEED_PREFIX}job-b1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-ops`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-noah`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'ONSITE',
      requisitionStatus: 'OPEN',
      applicationId: `${DEV23_SEED_PREFIX}app-b1`,
      candidateId: `${DEV23_SEED_PREFIX}cand-b1`,
      evaluationId: `${DEV23_SEED_PREFIX}eval-b1-v1`,
      isLatestActiveEvaluation: true,
      skillId: `${DEV23_SEED_PREFIX}skill-b-ts`,
      skillName: 'TypeScript',
      gapStatus: 'MET',
      severityTier: 'NONE',
      evaluatedAt: daysAfter(11),
    },
  ];
}

function buildAIOperationalMetrics(): Array<PlainSeedDoc<AIOperationalMetricDocument>> {
  return [
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      requestId: `${DEV23_SEED_PREFIX}req-a1`,
      operationType: 'SEMANTIC_MATCHING',
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      succeeded: true,
      latencyMs: 120,
      tokenCount: 450,
      occurredAt: hoursAfter(daysAfter(3), 1),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'LINKEDIN',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      requestId: `${DEV23_SEED_PREFIX}req-a2`,
      operationType: 'SKILL_GAP_ANALYSIS',
      modelName: 'recruitiq-skill-gap',
      modelVersion: '1.0.0',
      succeeded: true,
      latencyMs: 210,
      tokenCount: 620,
      occurredAt: hoursAfter(daysAfter(5), 2),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      requestId: `${DEV23_SEED_PREFIX}req-a3`,
      operationType: 'SEMANTIC_MATCHING',
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      succeeded: true,
      latencyMs: 340,
      tokenCount: 510,
      occurredAt: hoursAfter(daysAfter(4), 3),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a1`,
      departmentId: `${DEV23_SEED_PREFIX}dept-eng`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-maya`,
      sourcingChannel: 'CAREER_SITE',
      workMode: 'REMOTE',
      requisitionStatus: 'OPEN',
      requestId: `${DEV23_SEED_PREFIX}req-a4`,
      operationType: 'CANDIDATE_RANKING',
      modelName: 'recruitiq-ranker',
      succeeded: true,
      latencyMs: 480,
      tokenCount: 390,
      occurredAt: hoursAfter(daysAfter(6), 4),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'AGENCY',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      requestId: `${DEV23_SEED_PREFIX}req-a5`,
      operationType: 'SEMANTIC_MATCHING',
      modelName: 'recruitiq-matcher',
      modelVersion: '2.0.0',
      succeeded: false,
      latencyMs: 950,
      errorCode: 'RATE_LIMIT',
      tokenCount: 0,
      occurredAt: hoursAfter(daysAfter(6), 5),
    },
    {
      tenantId: TENANT_ALPHA,
      companyId: COMPANY_ACME,
      jobId: `${DEV23_SEED_PREFIX}job-a2`,
      departmentId: `${DEV23_SEED_PREFIX}dept-data`,
      recruiterId: `${DEV23_SEED_PREFIX}rec-liam`,
      sourcingChannel: 'REFERRAL',
      workMode: 'HYBRID',
      requisitionStatus: 'FILLED',
      requestId: `${DEV23_SEED_PREFIX}req-a6`,
      operationType: 'SKILL_GAP_ANALYSIS',
      modelName: 'recruitiq-skill-gap',
      modelVersion: '1.0.0',
      succeeded: false,
      latencyMs: 1800,
      errorCode: 'MODEL_TIMEOUT',
      tokenCount: 0,
      occurredAt: hoursAfter(daysAfter(10), 1),
    },
  ];
  // Tenant Beta intentionally has 0 AI operational metrics for zero-denominator testing.
}

function buildExportJobs(): Array<PlainSeedDoc<AnalyticsExportJobDocument>> {
  return [
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a1`,
      format: 'csv',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      status: 'completed',
      requestedAt: hoursAfter(daysAfter(30), 1),
      completedAt: hoursAfter(daysAfter(30), 2),
      failureReason: null,
      requester: {
        userId: `${DEV23_SEED_PREFIX}user-admin-a`,
        name: 'Acme Analytics Admin',
        email: 'admin-a@example.invalid',
      },
      appliedFilters: { companyId: COMPANY_ACME, workMode: 'REMOTE' },
      reportType: 'RECRUITMENT_OVERVIEW',
    },
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a2`,
      format: 'pdf',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      status: 'failed',
      requestedAt: hoursAfter(daysAfter(31), 1),
      completedAt: hoursAfter(daysAfter(31), 2),
      failureReason: 'Simulated PDF renderer timeout',
      requester: {
        userId: `${DEV23_SEED_PREFIX}user-recruiter-a`,
        name: 'Maya Patel',
        email: 'maya@example.invalid',
      },
      appliedFilters: { companyId: COMPANY_ACME, departmentId: `${DEV23_SEED_PREFIX}dept-eng` },
      reportType: 'SKILL_GAP',
    },
    {
      tenantId: TENANT_BETA,
      exportId: `${DEV23_SEED_PREFIX}export-b1`,
      format: 'excel',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      status: 'pending',
      requestedAt: hoursAfter(daysAfter(32), 1),
      completedAt: null,
      failureReason: null,
      requester: {
        userId: `${DEV23_SEED_PREFIX}user-admin-b`,
        name: 'Globex Analytics Admin',
      },
      appliedFilters: { companyId: COMPANY_GLOBEX },
      reportType: 'RECRUITMENT_OVERVIEW',
    },
  ];
}

function buildExportAudits(): Array<PlainSeedDoc<AnalyticsExportAuditDocument>> {
  const adminA = {
    userId: `${DEV23_SEED_PREFIX}user-admin-a`,
    name: 'Acme Analytics Admin',
    email: 'admin-a@example.invalid',
  };
  const recruiterA = {
    userId: `${DEV23_SEED_PREFIX}user-recruiter-a`,
    name: 'Maya Patel',
    email: 'maya@example.invalid',
  };
  const adminB = {
    userId: `${DEV23_SEED_PREFIX}user-admin-b`,
    name: 'Globex Analytics Admin',
  };

  return [
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a1`,
      requester: adminA,
      timestamp: hoursAfter(daysAfter(30), 1),
      format: 'csv',
      status: 'pending',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: null,
      reportType: 'RECRUITMENT_OVERVIEW',
      appliedFilters: { companyId: COMPANY_ACME, workMode: 'REMOTE' },
    },
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a1`,
      requester: adminA,
      timestamp: new Date(hoursAfter(daysAfter(30), 1).getTime() + 10 * 60_000),
      format: 'csv',
      status: 'processing',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: null,
      reportType: 'RECRUITMENT_OVERVIEW',
      appliedFilters: { companyId: COMPANY_ACME, workMode: 'REMOTE' },
    },
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a1`,
      requester: adminA,
      timestamp: hoursAfter(daysAfter(30), 2),
      format: 'csv',
      status: 'completed',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: null,
      reportType: 'RECRUITMENT_OVERVIEW',
      appliedFilters: { companyId: COMPANY_ACME, workMode: 'REMOTE' },
    },
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a2`,
      requester: recruiterA,
      timestamp: hoursAfter(daysAfter(31), 1),
      format: 'pdf',
      status: 'pending',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: null,
      reportType: 'SKILL_GAP',
      appliedFilters: { companyId: COMPANY_ACME, departmentId: `${DEV23_SEED_PREFIX}dept-eng` },
    },
    {
      tenantId: TENANT_ALPHA,
      exportId: `${DEV23_SEED_PREFIX}export-a2`,
      requester: recruiterA,
      timestamp: hoursAfter(daysAfter(31), 2),
      format: 'pdf',
      status: 'failed',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: 'Simulated PDF renderer timeout',
      reportType: 'SKILL_GAP',
      appliedFilters: { companyId: COMPANY_ACME, departmentId: `${DEV23_SEED_PREFIX}dept-eng` },
    },
    {
      tenantId: TENANT_BETA,
      exportId: `${DEV23_SEED_PREFIX}export-b1`,
      requester: adminB,
      timestamp: hoursAfter(daysAfter(32), 1),
      format: 'excel',
      status: 'pending',
      requestedDateRange: { from: '2026-06-01', to: '2026-06-30' },
      failureReason: null,
      reportType: 'RECRUITMENT_OVERVIEW',
      appliedFilters: { companyId: COMPANY_GLOBEX },
    },
  ];
}

// ============================================================================
// Safeguards & Idempotent Persistence Helpers
// ============================================================================

function assertSeedEnvironmentSafe(): string {
  const nodeEnv = process.env.NODE_ENV?.trim().toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error('Refusing to run analytics seed script when NODE_ENV is "production".');
  }

  if (process.env.ANALYTICS_SEED_ENABLED !== 'true') {
    throw new Error(
      'Analytics seed script is disabled. Set ANALYTICS_SEED_ENABLED=true explicitly to run it.',
    );
  }

  const expectedDbName = process.env.ANALYTICS_SEED_EXPECTED_DB_NAME?.trim();
  if (!expectedDbName) {
    throw new Error(
      'Missing ANALYTICS_SEED_EXPECTED_DB_NAME. Specify the exact target database name before seeding.',
    );
  }

  return expectedDbName;
}

async function upsertInsertOnly<T extends mongoose.Document>(
  model: mongoose.Model<T>,
  docs: Array<PlainSeedDoc<T>>,
  keyFn: (doc: PlainSeedDoc<T>) => QueryFilter<T>,
): Promise<{ inserted: number; skippedExisting: number }> {
  let inserted = 0;
  let skippedExisting = 0;

  for (const doc of docs) {
    // Disable Mongoose query-level timestamps so existing matched documents never get
    // `$set: { updatedAt }` on rerun; $setOnInsert sets deterministic timestamps only on
    // initial insert and bypasses Mongoose's immutable-path check for createdAt.
    const update = {
      $setOnInsert: {
        ...doc,
        createdAt: SYNC_TIME,
        updatedAt: SYNC_TIME,
      },
    } as unknown as UpdateQuery<T>;
    const result = await model
      .updateOne(keyFn(doc), update, { upsert: true, timestamps: false })
      .exec();
    if (result.upsertedCount > 0) {
      inserted += 1;
    } else {
      skippedExisting += 1;
    }
  }

  return { inserted, skippedExisting };
}

/**
 * Inserts append-only AnalyticsExportAudit seed entries only when no matching
 * `(tenantId, exportId, status, timestamp)` record exists.
 * Note: Because AnalyticsExportAudit intentionally has no unique seed-record index,
 * sequential reruns are idempotent, but concurrent invocations could race.
 */
async function insertAuditRecordsIfAbsent(
  docs: Array<PlainSeedDoc<AnalyticsExportAuditDocument>>,
): Promise<{ inserted: number; skippedExisting: number }> {
  let inserted = 0;
  let skippedExisting = 0;

  for (const doc of docs) {
    const existing = await AnalyticsExportAuditModel.exists({
      tenantId: doc.tenantId,
      exportId: doc.exportId,
      status: doc.status,
      timestamp: doc.timestamp,
    }).exec();

    if (existing) {
      skippedExisting += 1;
      continue;
    }

    await AnalyticsExportAuditModel.create(doc);
    inserted += 1;
  }

  return { inserted, skippedExisting };
}

/**
 * Populates deterministic DEV-23 synthetic analytics data across two tenants
 * using insert-only upserts (never deleting or overwriting existing records).
 */
export async function seedSyntheticAnalyticsData(): Promise<SeedResultSummary> {
  const expectedDbName = assertSeedEnvironmentSafe();
  const inserted: Record<string, number> = {};
  const skippedExisting: Record<string, number> = {};

  try {
    await connectDB();

    const actualDbName = mongoose.connection.name;
    if (actualDbName !== expectedDbName) {
      throw new Error(
        `Target database mismatch: connected to "${actualDbName}", expected "${expectedDbName}". Aborting seed.`,
      );
    }

    const record = (name: string, counts: { inserted: number; skippedExisting: number }) => {
      inserted[name] = counts.inserted;
      skippedExisting[name] = counts.skippedExisting;
    };

    record(
      'DimCompany',
      await upsertInsertOnly(DimCompanyModel, buildDimCompanies(), (d) => ({
        tenantId: d.tenantId,
        companyId: d.companyId,
      })),
    );
    record(
      'DimJob',
      await upsertInsertOnly(DimJobModel, buildDimJobs(), (d) => ({
        tenantId: d.tenantId,
        jobId: d.jobId,
      })),
    );
    record(
      'DimSkillTaxonomy',
      await upsertInsertOnly(DimSkillTaxonomyModel, buildDimSkillTaxonomy(), (d) => ({
        tenantId: d.tenantId,
        skillId: d.skillId,
      })),
    );
    record(
      'FactApplicationMetrics',
      await upsertInsertOnly(
        FactApplicationMetricsModel,
        buildFactApplicationMetrics(),
        (d) => ({
          tenantId: d.tenantId,
          applicationId: d.applicationId,
        }),
      ),
    );
    record(
      'FactAICalibration',
      await upsertInsertOnly(FactAICalibrationModel, buildFactAICalibration(), (d) => ({
        tenantId: d.tenantId,
        evaluationId: d.evaluationId,
      })),
    );
    record(
      'FactSkillGapOccurrence',
      await upsertInsertOnly(
        FactSkillGapOccurrenceModel,
        buildFactSkillGapOccurrences(),
        (d) => ({
          tenantId: d.tenantId,
          applicationId: d.applicationId,
          evaluationId: d.evaluationId,
          skillId: d.skillId,
        }),
      ),
    );
    record(
      'AIOperationalMetric',
      await upsertInsertOnly(AIOperationalMetricModel, buildAIOperationalMetrics(), (d) => ({
        tenantId: d.tenantId,
        requestId: d.requestId,
      })),
    );
    record(
      'AnalyticsExportJob',
      await upsertInsertOnly(AnalyticsExportJobModel, buildExportJobs(), (d) => ({
        tenantId: d.tenantId,
        exportId: d.exportId,
      })),
    );
    record('AnalyticsExportAudit', await insertAuditRecordsIfAbsent(buildExportAudits()));

    return { inserted, skippedExisting, databaseName: actualDbName };
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

async function runCli(): Promise<void> {
  loadDotenv();
  const summary = await seedSyntheticAnalyticsData();
  console.log('DEV-23 synthetic analytics seed complete:', JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  runCli().catch((error: unknown) => {
    console.error('DEV-23 synthetic analytics seed failed:', error);
    process.exitCode = 1;
  });
}
