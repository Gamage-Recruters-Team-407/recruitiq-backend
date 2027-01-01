// DEV-16 | evaluations | Live Express Service Layer (Phase 5 Wave 2)
// SRS §12 (FR-EVL-001..008), §12.5, §12.6, §12.7, AI-SPEC-05, AC-007, AC-015, BR-001/008/016
import type { EvaluationActorContext } from './evaluations.auth';
import type { EvaluationsAiClient } from './evaluations.ai-client';
import {
  type CandidateIdentityMetadata,
  applyBlindFilterToAssessmentSummary,
  applyBlindFilterToEvaluation,
  applyBlindFilterToHistory,
  applyBlindFilterToLeaderboardItem,
  resolveBlindVisibility,
} from './evaluations.blind-filter';
import {
  InMemoryEvaluationsEventBus,
  buildEvaluationCompletedEvent,
  buildEvaluationLowConfidenceEvent,
  buildEvaluationOverriddenEvent,
} from './evaluations.events';
import {
  EvaluationsLeaderboardCache,
  InMemoryRedisLeaderboardClient,
  queryLeaderboardCandidates,
} from './evaluations.leaderboard';
import {
  canPerformEvaluationAction,
  deriveRoleCapabilities,
} from './evaluations.rbac';
import {
  type AuditLoggerPort,
  type EvaluationsRepositoryPort,
  InMemoryAuditLogger,
  InMemoryEvaluationsRepository,
  createEvaluationsRepository,
} from './evaluations.repository';
import type {
  ApplicationStageContext,
  AssessmentSummaryResponse,
  CandidateEvaluation,
  EvaluationHistoryResponse,
  EvaluationOverride,
  EvaluationTrigger,
  InternalEvaluationResultAck,
  InternalEvaluationResultBody,
  JobRankingsQuery,
  OverrideEvaluationBody,
  PanelScorecardSummary,
  PatchQuestionBody,
  RankedCandidate,
  RankedLeaderboard,
  ReadinessTier,
  ReasonCodesResponse,
  RescoreJobRankingsBody,
  RescoreJobRankingsResponse,
  SemanticMatchResult,
  SkillGapReport,
  SuggestedQuestion,
  TenantPolicyConfig,
} from './evaluations.types';

const ADVISORY_LEADERBOARD_DISCLAIMER =
  'AI ranking supports, never replaces, human decisions.';
const ADVISORY_DECISION_PROFILE_DISCLAIMER =
  'AI screening metrics and human interview panel ratings are intentionally kept separate and never blended.';

// ============================================================================
// Typed Service Error (SRS §24.3)
// ============================================================================

export class EvaluationServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'EvaluationServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

// ============================================================================
// Config-Aligned Override Reason Codes Catalog (reason_codes.yaml)
// ============================================================================

const OVERRIDE_REASON_CODES_CATALOG: ReasonCodesResponse = {
  version: '1.0.0',
  items: [
    {
      code: 'DOMAIN_NUANCE_MISSED_BY_AI',
      label: 'Domain nuance missed by AI',
      description:
        'Candidate holds relevant industry or technical domain depth that automated matching did not fully capture.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'PORTFOLIO_STRONGER_THAN_CV',
      label: 'Portfolio / GitHub stronger than CV',
      description:
        'External work samples, repositories, or portfolio artifacts demonstrate stronger capability than the resume text.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'CV_OVERSTATED_ACTUAL_SKILL',
      label: 'CV overstated actual skill',
      description:
        'Screening review or supporting evidence indicates actual proficiency is lower than keyword presence suggests.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'NON_STANDARD_CAREER_PATH',
      label: 'Non-standard career path',
      description:
        'Career trajectory, entrepreneurship, or cross-functional transition provides strong fit despite unconventional progression.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'SCREENING_CALL_CLARIFICATION',
      label: 'Clarified during screening call',
      description:
        'Initial recruiter screening call resolved factual ambiguities or verified competencies absent from the CV.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'TRANSFERABLE_EXPERIENCE_RELEVANT',
      label: 'Transferable experience relevant',
      description:
        'Adjacent tools, platforms, or methodologies transfer cleanly to the target requisition.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'INTERNAL_REFERRAL_CONTEXT',
      label: 'Verified referral or work-sample context',
      description:
        'Structured internal feedback or pre-screening assessment provided additional objective fit signal.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'OCR_OR_PARSING_DEFECT',
      label: 'CV formatting or OCR parsing defect',
      description:
        'Complex layout or OCR extraction artifacts caused under-representation of candidate qualifications.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'OTHER_DOCUMENTED_RATIONALE',
      label: 'Other documented rationale',
      description:
        'Objective hiring rationale outside standard categories; written commentary is mandatory.',
      requires_commentary: true,
      active: true,
    },
  ],
};

// ============================================================================
// Upstream Context Port & In-Memory Store (DEV-06, DEV-14, DEV-15, DEV-17, DEV-21)
// ============================================================================

export interface EnqueueJobRescoreRequest {
  tenant_id: string;
  job_id: string;
  requirement_version: number;
  application_ids: readonly string[];
  reason: string | null;
  requested_by: string;
  correlation_id: string | null;
  requested_at: string;
}

export interface EnqueueJobRescoreResult {
  enqueuedCount: number;
}

export interface EvaluationsUpstreamContextPort {
  getTenantPolicy(tenantId: string): Promise<TenantPolicyConfig>;
  getStageContext(
    tenantId: string,
    applicationId: string,
  ): Promise<ApplicationStageContext | null>;
  getJobAssignedHiringManagerIds(
    tenantId: string,
    jobId: string,
  ): Promise<readonly string[] | null>;
  getSemanticMatch(
    tenantId: string,
    applicationId: string,
  ): Promise<SemanticMatchResult | null>;
  getSkillGapReport(
    tenantId: string,
    applicationId: string,
  ): Promise<SkillGapReport | null>;
  getPanelScorecard(
    tenantId: string,
    applicationId: string,
  ): Promise<PanelScorecardSummary | null>;
  getCandidateIdentity(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateIdentityMetadata | null>;
  enqueueJobRescore(
    request: EnqueueJobRescoreRequest,
  ): Promise<EnqueueJobRescoreResult>;
  clear?(): void;
}

function buildDefaultTenantPolicy(tenantId: string): TenantPolicyConfig {
  return {
    tenant_id: tenantId,
    policy_version: '1.0.0',
    blind_mode_enabled: false,
    blind_policy_version: null,
    unmask_stage: 'SHORTLISTED',
    strict_academic_anonymization: false,
    confidence_alert_threshold: 0.7,
    dimension_score_scale: 'ZERO_TO_100',
    mandatory_penalty_cap_enabled: true,
    mandatory_penalty_cap_score: 69,
    interview_questions_enabled: true,
    hiring_manager_override_allowed: true,
    model_registry: null,
  };
}

function scopedKey(tenantId: string, entityId: string): string {
  return `${tenantId}::${entityId}`;
}

export class InMemoryEvaluationsUpstreamContextStore
  implements EvaluationsUpstreamContextPort
{
  private readonly policies = new Map<string, TenantPolicyConfig>();
  private readonly stageContexts = new Map<string, ApplicationStageContext>();
  private readonly jobAssignedHms = new Map<string, string[]>();
  private readonly semanticMatches = new Map<string, SemanticMatchResult>();
  private readonly skillGapReports = new Map<string, SkillGapReport>();
  private readonly panelScorecards = new Map<string, PanelScorecardSummary>();
  private readonly candidateIdentities = new Map<string, CandidateIdentityMetadata>();
  private readonly enqueuedRescores: EnqueueJobRescoreRequest[] = [];

  public setTenantPolicy(policy: TenantPolicyConfig): void {
    this.policies.set(policy.tenant_id, structuredClone(policy));
  }

  public async getTenantPolicy(tenantId: string): Promise<TenantPolicyConfig> {
    const found = this.policies.get(tenantId);
    return found ? structuredClone(found) : buildDefaultTenantPolicy(tenantId);
  }

  public setStageContext(context: ApplicationStageContext): void {
    this.stageContexts.set(
      scopedKey(context.tenant_id, context.application_id),
      structuredClone(context),
    );
  }

  public async getStageContext(
    tenantId: string,
    applicationId: string,
  ): Promise<ApplicationStageContext | null> {
    const found = this.stageContexts.get(scopedKey(tenantId, applicationId));
    return found ? structuredClone(found) : null;
  }

  public setJobAssignedHiringManagers(
    tenantId: string,
    jobId: string,
    hiringManagerIds: readonly string[],
  ): void {
    this.jobAssignedHms.set(scopedKey(tenantId, jobId), [...hiringManagerIds]);
  }

  public async getJobAssignedHiringManagerIds(
    tenantId: string,
    jobId: string,
  ): Promise<readonly string[] | null> {
    const found = this.jobAssignedHms.get(scopedKey(tenantId, jobId));
    return found ? [...found] : null;
  }

  public setSemanticMatch(match: SemanticMatchResult): void {
    this.semanticMatches.set(
      scopedKey(match.tenant_id, match.application_id),
      structuredClone(match),
    );
  }

  public async getSemanticMatch(
    tenantId: string,
    applicationId: string,
  ): Promise<SemanticMatchResult | null> {
    const found = this.semanticMatches.get(scopedKey(tenantId, applicationId));
    return found ? structuredClone(found) : null;
  }

  public setSkillGapReport(report: SkillGapReport): void {
    if (!report.application_id) {
      return;
    }
    this.skillGapReports.set(
      scopedKey(report.tenant_id, report.application_id),
      structuredClone(report),
    );
  }

  public async getSkillGapReport(
    tenantId: string,
    applicationId: string,
  ): Promise<SkillGapReport | null> {
    const found = this.skillGapReports.get(scopedKey(tenantId, applicationId));
    return found ? structuredClone(found) : null;
  }

  public setPanelScorecard(scorecard: PanelScorecardSummary): void {
    this.panelScorecards.set(
      scopedKey(scorecard.tenant_id, scorecard.application_id),
      structuredClone(scorecard),
    );
  }

  public async getPanelScorecard(
    tenantId: string,
    applicationId: string,
  ): Promise<PanelScorecardSummary | null> {
    const found = this.panelScorecards.get(scopedKey(tenantId, applicationId));
    return found ? structuredClone(found) : null;
  }

  public setCandidateIdentity(
    tenantId: string,
    applicationId: string,
    identity: CandidateIdentityMetadata,
  ): void {
    this.candidateIdentities.set(
      scopedKey(tenantId, applicationId),
      structuredClone(identity),
    );
  }

  public async getCandidateIdentity(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateIdentityMetadata | null> {
    const found = this.candidateIdentities.get(scopedKey(tenantId, applicationId));
    return found ? structuredClone(found) : null;
  }

  public async enqueueJobRescore(
    request: EnqueueJobRescoreRequest,
  ): Promise<EnqueueJobRescoreResult> {
    this.enqueuedRescores.push(structuredClone(request));
    return { enqueuedCount: request.application_ids.length };
  }

  public getEnqueuedRescores(): EnqueueJobRescoreRequest[] {
    return this.enqueuedRescores.map((entry) => structuredClone(entry));
  }

  public clear(): void {
    this.policies.clear();
    this.stageContexts.clear();
    this.jobAssignedHms.clear();
    this.semanticMatches.clear();
    this.skillGapReports.clear();
    this.panelScorecards.clear();
    this.candidateIdentities.clear();
    this.enqueuedRescores.length = 0;
  }
}

// ============================================================================
// Pure Projection Helpers
// ============================================================================

function requireActorTenantId(actor: EvaluationActorContext): string {
  const tenantId = actor.tenantId?.trim();
  if (!tenantId) {
    throw new EvaluationServiceError(
      403,
      'TENANT_CONTEXT_REQUIRED',
      'Tenant context is required for this endpoint',
    );
  }
  return tenantId;
}

function deriveReadinessTierFromScore(score: number): ReadinessTier {
  if (score >= 85) return 'ROLE_READY';
  if (score >= 70) return 'NEAR_READY_TRAINABLE';
  if (score >= 50) return 'DEVELOPING_FIT';
  return 'SIGNIFICANT_GAP';
}

function resolveMandatoryCounts(
  evaluation: CandidateEvaluation,
  semanticMatch: SemanticMatchResult | null,
  skillGapReport: SkillGapReport | null,
): { met: number; total: number } {
  if (semanticMatch) {
    return {
      met: semanticMatch.mandatory_met_count,
      total: semanticMatch.mandatory_total_count,
    };
  }
  if (skillGapReport) {
    const mandatoryItems = skillGapReport.gap_items.filter((item) => item.is_mandatory);
    const total = mandatoryItems.length;
    const met = mandatoryItems.filter((item) => item.gap_status === 'FULLY_MET').length;
    return { met, total };
  }
  const total =
    evaluation.comparative_delta_attributes.critical_gap_count > 0
      ? evaluation.comparative_delta_attributes.critical_gap_count
      : 0;
  return { met: 0, total };
}

// ============================================================================
// EvaluationsService
// ============================================================================

export interface EvaluationsServiceDependencies {
  repository?: EvaluationsRepositoryPort;
  leaderboardCache?: EvaluationsLeaderboardCache;
  eventBus?: InMemoryEvaluationsEventBus;
  auditLogger?: AuditLoggerPort;
  contextStore?: EvaluationsUpstreamContextPort;
  aiClient?: EvaluationsAiClient;
}

export class EvaluationsService {
  private readonly auditLogger: AuditLoggerPort;
  private readonly repository: EvaluationsRepositoryPort;
  private readonly leaderboardCache: EvaluationsLeaderboardCache;
  private readonly redisClientForReset: InMemoryRedisLeaderboardClient | null;
  private readonly eventBus: InMemoryEvaluationsEventBus;
  private readonly contextStore: EvaluationsUpstreamContextPort;
  private readonly aiClient?: EvaluationsAiClient;
  private readonly triggerByEvaluationId = new Map<string, EvaluationTrigger>();

  constructor(deps: EvaluationsServiceDependencies = {}) {
    this.auditLogger = deps.auditLogger ?? new InMemoryAuditLogger();
    this.repository =
      deps.repository ??
      createEvaluationsRepository({
        mode: 'auto',
        auditLogger: this.auditLogger,
      });

    if (deps.leaderboardCache) {
      this.leaderboardCache = deps.leaderboardCache;
      this.redisClientForReset = null;
    } else if (process.env.NODE_ENV === 'test' || !process.env.REDIS_URL?.trim()) {
      const memRedis = new InMemoryRedisLeaderboardClient();
      this.redisClientForReset = memRedis;
      this.leaderboardCache = new EvaluationsLeaderboardCache(memRedis);
    } else {
      this.redisClientForReset = null;
      this.leaderboardCache = new EvaluationsLeaderboardCache();
    }

    this.eventBus = deps.eventBus ?? new InMemoryEvaluationsEventBus();
    this.contextStore =
      deps.contextStore ?? new InMemoryEvaluationsUpstreamContextStore();
    if (deps.aiClient !== undefined) {
      this.aiClient = deps.aiClient;
    }
  }

  public getRepository(): EvaluationsRepositoryPort {
    return this.repository;
  }

  public getLeaderboardCache(): EvaluationsLeaderboardCache {
    return this.leaderboardCache;
  }

  public getEventBus(): InMemoryEvaluationsEventBus {
    return this.eventBus;
  }

  public getAuditLogger(): AuditLoggerPort {
    return this.auditLogger;
  }

  public getContextStore(): EvaluationsUpstreamContextPort {
    return this.contextStore;
  }

  public getAiClient(): EvaluationsAiClient | undefined {
    return this.aiClient;
  }

  /**
   * Resets all in-memory stores/caches/buses cleanly between integration tests.
   */
  public resetInMemoryState(): void {
    if (this.repository instanceof InMemoryEvaluationsRepository) {
      this.repository.clear();
    }
    this.redisClientForReset?.clear();
    this.eventBus.clear();
    this.auditLogger.clear?.();
    this.contextStore.clear?.();
    this.triggerByEvaluationId.clear();
  }

  // --------------------------------------------------------------------------
  // 1. GET /api/evaluations/meta/reason-codes
  // --------------------------------------------------------------------------

  public getReasonCodes(): ReasonCodesResponse {
    return {
      version: OVERRIDE_REASON_CODES_CATALOG.version,
      items: OVERRIDE_REASON_CODES_CATALOG.items.map((item) => ({ ...item })),
    };
  }

  // --------------------------------------------------------------------------
  // 2. GET /api/jobs/:id/rankings
  // --------------------------------------------------------------------------

  public async getJobRankings(
    actor: EvaluationActorContext,
    jobId: string,
    query: JobRankingsQuery,
  ): Promise<RankedLeaderboard> {
    const tenantId = requireActorTenantId(actor);
    const policy = await this.contextStore.getTenantPolicy(tenantId);

    const latestEvaluations = await this.repository.listLatestEvaluationsByJob(
      tenantId,
      jobId,
    );

    let candidates = await this.leaderboardCache.getCachedCandidates(
      tenantId,
      jobId,
      policy.policy_version,
    );

    if (candidates === null) {
      candidates = await Promise.all(
        latestEvaluations.map(async (ev): Promise<RankedCandidate> => {
          const [semanticMatch, skillGapReport, stageContext, overrides] =
            await Promise.all([
              this.contextStore.getSemanticMatch(tenantId, ev.application_id),
              this.contextStore.getSkillGapReport(tenantId, ev.application_id),
              this.contextStore.getStageContext(tenantId, ev.application_id),
              this.repository.listOverridesByEvaluation(tenantId, ev.evaluation_id),
            ]);

          const mandatoryCounts = resolveMandatoryCounts(
            ev,
            semanticMatch,
            skillGapReport,
          );
          const readinessScore =
            skillGapReport?.readiness_index_score ??
            ev.rank_components_json.readiness_index_score;
          const readinessTier =
            skillGapReport?.readiness_tier ??
            deriveReadinessTierFromScore(readinessScore);

          return {
            rank_position: ev.rank_position,
            evaluation_id: ev.evaluation_id,
            application_id: ev.application_id,
            candidate_label: ev.candidate_label,
            status: ev.status,
            composite_compatibility_score: ev.composite_compatibility_score,
            match_tier: ev.match_tier,
            mandatory_met_count: mandatoryCounts.met,
            mandatory_total_count: mandatoryCounts.total,
            critical_cnt:
              skillGapReport?.critical_cnt ??
              ev.comparative_delta_attributes.critical_gap_count,
            moderate_cnt:
              skillGapReport?.moderate_cnt ??
              ev.comparative_delta_attributes.moderate_gap_count,
            minor_cnt:
              skillGapReport?.minor_cnt ??
              ev.comparative_delta_attributes.minor_gap_count,
            readiness_index_score: readinessScore,
            readiness_tier: readinessTier,
            years_relevant_experience: null,
            current_stage: stageContext?.current_stage ?? 'SCREENING',
            evaluation_confidence: ev.evaluation_confidence,
            confidence_band: ev.confidence_band,
            low_confidence_alert_flag: ev.low_confidence_alert_flag,
            human_override_flag: ev.human_override_flag,
            latest_override_rating: overrides[0]?.override_rating ?? null,
            outdated_benchmark: ev.status === 'OUTDATED_BENCHMARK',
            blind_mode_applied: ev.blind_mode_applied,
            rank_components_json: ev.rank_components_json,
            comparative_delta_attributes: ev.comparative_delta_attributes,
            locked_at: ev.locked_at,
            evaluated_at: ev.created_at,
          };
        }),
      );

      if (candidates.length > 0) {
        await this.leaderboardCache.upsertCandidates(
          tenantId,
          jobId,
          policy.policy_version,
          candidates,
        );
      }
    }

    // Enforce Hiring Manager assignment (SRS §12.6): job-level OR per-application assignment.
    let visibleCandidates = candidates;
    if (actor.actorRole === 'HIRING_MANAGER') {
      const assignedJobHms =
        await this.contextStore.getJobAssignedHiringManagerIds(tenantId, jobId);
      const isJobAssigned =
        assignedJobHms !== null && assignedJobHms.includes(actor.userId);

      const appStagePairs = await Promise.all(
        candidates.map(async (row) => ({
          applicationId: row.application_id,
          stageContext: await this.contextStore.getStageContext(
            tenantId,
            row.application_id,
          ),
        })),
      );
      const hmAssignedAppIds = new Set<string>(
        appStagePairs
          .filter(
            (entry) =>
              entry.stageContext !== null &&
              entry.stageContext.assigned_hiring_manager_ids.includes(
                actor.userId,
              ),
          )
          .map((entry) => entry.applicationId),
      );

      if (!isJobAssigned && hmAssignedAppIds.size === 0) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'Hiring Manager is not assigned to this job requisition',
        );
      }

      if (!isJobAssigned) {
        visibleCandidates = candidates.filter((row) =>
          hmAssignedAppIds.has(row.application_id),
        );
      }
    }

    const queried = queryLeaderboardCandidates(visibleCandidates, query);

    const blindFilteredItems = await Promise.all(
      queried.items.map(async (item) => {
        const [stageContext, candidateIdentity] = await Promise.all([
          this.contextStore.getStageContext(tenantId, item.application_id),
          this.contextStore.getCandidateIdentity(tenantId, item.application_id),
        ]);
        return applyBlindFilterToLeaderboardItem(item, {
          actorRole: actor.actorRole,
          currentStage: stageContext?.current_stage ?? item.current_stage,
          policy,
          ...(candidateIdentity !== null ? { candidateIdentity } : {}),
        });
      }),
    );

    const maxRequirementVersion =
      latestEvaluations.length > 0
        ? Math.max(...latestEvaluations.map((ev) => ev.requirement_version))
        : 1;

    const capabilities = deriveRoleCapabilities(actor.actorRole, {
      tenantId,
      assignedUserIds: [actor.userId],
      hiringManagerOverrideAllowed: policy.hiring_manager_override_allowed,
      blindModeEnabled: policy.blind_mode_enabled,
      isUnmaskStageReached: false,
    });

    return {
      job_id: jobId,
      tenant_id: tenantId,
      requirement_version: maxRequirementVersion,
      scoring_policy_version: policy.policy_version,
      blind_mode_applied: policy.blind_mode_enabled,
      unmask_stage: policy.blind_mode_enabled ? policy.unmask_stage : null,
      advisory_disclaimer: ADVISORY_LEADERBOARD_DISCLAIMER,
      pagination: queried.pagination,
      applied_filters: queried.applied_filters,
      items: blindFilteredItems,
      capabilities,
      computed_at: new Date().toISOString(),
    };
  }

  // --------------------------------------------------------------------------
  // 3. GET /api/evaluations/:id
  // --------------------------------------------------------------------------

  public async getEvaluationById(
    actor: EvaluationActorContext,
    evaluationId: string,
  ): Promise<CandidateEvaluation> {
    const tenantId = requireActorTenantId(actor);

    const evaluation = await this.repository.findEvaluationById(
      tenantId,
      evaluationId,
    );
    if (!evaluation) {
      throw new EvaluationServiceError(404, 'NOT_FOUND', 'Evaluation not found');
    }

    const [policy, stageContext, candidateIdentity, overrides] =
      await Promise.all([
        this.contextStore.getTenantPolicy(tenantId),
        this.contextStore.getStageContext(tenantId, evaluation.application_id),
        this.contextStore.getCandidateIdentity(tenantId, evaluation.application_id),
        this.repository.listOverridesByEvaluation(tenantId, evaluation.evaluation_id),
      ]);

    if (
      actor.actorRole === 'HIRING_MANAGER' ||
      actor.actorRole === 'INTERVIEWER'
    ) {
      const allowed =
        stageContext !== null &&
        canPerformEvaluationAction(
          { userId: actor.userId, actorRole: actor.actorRole, tenantId },
          'VIEW_SCORECARD',
          { tenantId, stageContext },
        );
      if (!allowed) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'You are not assigned to this candidate application',
        );
      }
    }

    const visibility = resolveBlindVisibility(
      actor.actorRole,
      stageContext?.current_stage,
      policy,
    );

    const capabilities = deriveRoleCapabilities(actor.actorRole, {
      tenantId,
      assignedUserIds: [actor.userId],
      ...(stageContext !== null ? { stageContext } : {}),
      hiringManagerOverrideAllowed: policy.hiring_manager_override_allowed,
      isLocked: evaluation.locked_at !== null,
      blindModeEnabled: policy.blind_mode_enabled,
      isUnmaskStageReached: visibility.canViewUnmaskedPii,
    });

    const enriched: CandidateEvaluation = {
      ...evaluation,
      latest_override: overrides[0] ?? null,
      capabilities,
    };

    return applyBlindFilterToEvaluation(enriched, {
      actorRole: actor.actorRole,
      currentStage: stageContext?.current_stage,
      policy,
      ...(candidateIdentity !== null ? { candidateIdentity } : {}),
    });
  }

  // --------------------------------------------------------------------------
  // 4. GET /api/evaluations/:id/history
  // --------------------------------------------------------------------------

  public async getEvaluationHistory(
    actor: EvaluationActorContext,
    evaluationId: string,
  ): Promise<EvaluationHistoryResponse> {
    const tenantId = requireActorTenantId(actor);

    const evaluation = await this.repository.findEvaluationById(
      tenantId,
      evaluationId,
    );
    if (!evaluation) {
      throw new EvaluationServiceError(404, 'NOT_FOUND', 'Evaluation not found');
    }

    const [policy, stageContext, candidateIdentity] = await Promise.all([
      this.contextStore.getTenantPolicy(tenantId),
      this.contextStore.getStageContext(tenantId, evaluation.application_id),
      this.contextStore.getCandidateIdentity(tenantId, evaluation.application_id),
    ]);

    if (actor.actorRole === 'HIRING_MANAGER') {
      const allowed =
        stageContext !== null &&
        canPerformEvaluationAction(
          { userId: actor.userId, actorRole: actor.actorRole, tenantId },
          'VIEW_HISTORY',
          { tenantId, stageContext },
        );
      if (!allowed) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'Hiring Manager is not assigned to this candidate application',
        );
      }
    }

    const [allVersions, allOverrides] = await Promise.all([
      this.repository.listEvaluationsByApplication(
        tenantId,
        evaluation.application_id,
      ),
      this.repository.listOverridesByApplication(
        tenantId,
        evaluation.application_id,
      ),
    ]);

    const latestVersion = allVersions[0] ?? evaluation;
    const lockedAt =
      latestVersion.locked_at ?? evaluation.locked_at ?? null;

    const history: EvaluationHistoryResponse = {
      evaluation_id: evaluation.evaluation_id,
      application_id: evaluation.application_id,
      tenant_id: tenantId,
      candidate_label: evaluation.candidate_label,
      is_locked: lockedAt !== null,
      locked_at: lockedAt,
      versions: allVersions.map((ver) => ({
        evaluation_id: ver.evaluation_id,
        evaluation_version: ver.evaluation_version,
        trigger:
          this.triggerByEvaluationId.get(ver.evaluation_id) ??
          (ver.evaluation_version === 1
            ? 'INITIAL_EVALUATION'
            : 'MANUAL_RESCORE'),
        status: ver.status,
        cv_snapshot_id: ver.cv_snapshot_id,
        requirement_version: ver.requirement_version,
        scoring_policy_version: ver.scoring_policy_version,
        prompt_model_version: ver.prompt_model_version,
        reranker_version: ver.reranker_version,
        composite_compatibility_score: ver.composite_compatibility_score,
        match_tier: ver.match_tier,
        evaluation_confidence: ver.evaluation_confidence,
        confidence_band: ver.confidence_band,
        created_at: ver.created_at,
      })),
      overrides: allOverrides,
    };

    return applyBlindFilterToHistory(history, {
      actorRole: actor.actorRole,
      currentStage: stageContext?.current_stage,
      policy,
      ...(candidateIdentity !== null ? { candidateIdentity } : {}),
    });
  }

  // --------------------------------------------------------------------------
  // 5. POST /api/evaluations/:id/override
  // --------------------------------------------------------------------------

  public async createEvaluationOverride(
    actor: EvaluationActorContext,
    evaluationId: string,
    body: OverrideEvaluationBody,
    correlationId?: string,
  ): Promise<EvaluationOverride> {
    const tenantId = requireActorTenantId(actor);

    const reasonEntry = OVERRIDE_REASON_CODES_CATALOG.items.find(
      (item) => item.code === body.reason_code && item.active,
    );
    if (!reasonEntry) {
      throw new EvaluationServiceError(
        400,
        'INVALID_REASON_CODE',
        `Reason code '${body.reason_code}' is not an active configured override reason code`,
      );
    }

    if (
      reasonEntry.requires_commentary &&
      (!body.commentary || body.commentary.trim().length === 0)
    ) {
      throw new EvaluationServiceError(
        400,
        'VALIDATION_ERROR',
        `commentary is required when reason_code is ${body.reason_code}`,
      );
    }

    const evaluation = await this.repository.findEvaluationById(
      tenantId,
      evaluationId,
    );
    if (!evaluation) {
      throw new EvaluationServiceError(404, 'NOT_FOUND', 'Evaluation not found');
    }

    const [policy, stageContext] = await Promise.all([
      this.contextStore.getTenantPolicy(tenantId),
      this.contextStore.getStageContext(tenantId, evaluation.application_id),
    ]);

    if (actor.actorRole === 'HIRING_MANAGER') {
      const allowed =
        policy.hiring_manager_override_allowed &&
        stageContext !== null &&
        canPerformEvaluationAction(
          { userId: actor.userId, actorRole: actor.actorRole, tenantId },
          'SUBMIT_OVERRIDE',
          {
            tenantId,
            stageContext,
            hiringManagerOverrideAllowed: policy.hiring_manager_override_allowed,
            isLocked: false,
          },
        );
      if (!allowed) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'Hiring Manager is not permitted to override this evaluation',
        );
      }
    }

    const tx = await this.repository.createOverrideTransaction(tenantId, {
      evaluation_id: evaluation.evaluation_id,
      override_rating: body.override_rating,
      reason_code: body.reason_code,
      commentary: body.commentary ?? null,
      overridden_by: actor.userId,
      actor_role: actor.actorRole,
    });

    if (evaluation.job_id) {
      await this.leaderboardCache.invalidateJob(tenantId, evaluation.job_id);
    }

    const overriddenEvent = buildEvaluationOverriddenEvent({
      tenant_id: tenantId,
      override_id: tx.override.override_id,
      evaluation_id: evaluation.evaluation_id,
      application_id: evaluation.application_id,
      job_id: evaluation.job_id ?? stageContext?.job_id ?? 'unassigned-job',
      evaluation_version: evaluation.evaluation_version,
      override_rating: tx.override.override_rating,
      reason_code: tx.override.reason_code,
      overridden_by: tx.override.overridden_by,
      actor_role: tx.override.actor_role,
      audit_log_id: tx.override.audit_log_id,
      correlation_id: correlationId ?? null,
      occurred_at: tx.override.overridden_at,
    });
    await this.eventBus.publish(overriddenEvent);

    return tx.override;
  }

  // --------------------------------------------------------------------------
  // 6. PATCH /api/evaluations/:id/questions/:qid
  // --------------------------------------------------------------------------

  public async patchSuggestedQuestion(
    actor: EvaluationActorContext,
    evaluationId: string,
    questionId: string,
    body: PatchQuestionBody,
  ): Promise<SuggestedQuestion> {
    const tenantId = requireActorTenantId(actor);

    const evaluation = await this.repository.findEvaluationById(
      tenantId,
      evaluationId,
    );
    if (!evaluation) {
      throw new EvaluationServiceError(404, 'NOT_FOUND', 'Evaluation not found');
    }

    if (actor.actorRole === 'HIRING_MANAGER') {
      const stageContext = await this.contextStore.getStageContext(
        tenantId,
        evaluation.application_id,
      );
      const allowed =
        stageContext !== null &&
        canPerformEvaluationAction(
          { userId: actor.userId, actorRole: actor.actorRole, tenantId },
          'MANAGE_QUESTIONS',
          { tenantId, stageContext },
        );
      if (!allowed) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'Hiring Manager is not assigned to this candidate application',
        );
      }
    }

    const updatedQuestion = await this.repository.patchSuggestedQuestion(
      tenantId,
      evaluationId,
      questionId,
      body,
    );

    await this.auditLogger.record({
      tenant_id: tenantId,
      actor_id: actor.userId,
      actor_role: actor.actorRole,
      action: 'QUESTION_UPDATED',
      entity_type: 'CandidateEvaluation',
      entity_id: evaluationId,
      metadata: {
        question_id: questionId,
        status: updatedQuestion.status,
      },
    });

    return updatedQuestion;
  }

  // --------------------------------------------------------------------------
  // 7. GET /api/applications/:id/assessment-summary (FR-EVL-008 — 4 Unblended Blocks)
  // --------------------------------------------------------------------------

  public async getAssessmentSummary(
    actor: EvaluationActorContext,
    applicationId: string,
  ): Promise<AssessmentSummaryResponse> {
    const tenantId = requireActorTenantId(actor);

    const [
      evaluation,
      stageContext,
      semanticMatch,
      skillGapReport,
      panelScorecard,
      policy,
      candidateIdentity,
    ] = await Promise.all([
      this.repository.findLatestEvaluationByApplication(tenantId, applicationId),
      this.contextStore.getStageContext(tenantId, applicationId),
      this.contextStore.getSemanticMatch(tenantId, applicationId),
      this.contextStore.getSkillGapReport(tenantId, applicationId),
      this.contextStore.getPanelScorecard(tenantId, applicationId),
      this.contextStore.getTenantPolicy(tenantId),
      this.contextStore.getCandidateIdentity(tenantId, applicationId),
    ]);

    if (!evaluation && !stageContext && !semanticMatch && !skillGapReport) {
      throw new EvaluationServiceError(
        404,
        'NOT_FOUND',
        'Assessment summary not found for application',
      );
    }

    if (actor.actorRole === 'HIRING_MANAGER') {
      const allowed =
        stageContext !== null &&
        canPerformEvaluationAction(
          { userId: actor.userId, actorRole: actor.actorRole, tenantId },
          'VIEW_ASSESSMENT_SUMMARY',
          { tenantId, stageContext },
        );
      if (!allowed) {
        throw new EvaluationServiceError(
          403,
          'FORBIDDEN',
          'Hiring Manager is not assigned to this candidate application',
        );
      }
    }

    const overrides = evaluation
      ? await this.repository.listOverridesByEvaluation(
          tenantId,
          evaluation.evaluation_id,
        )
      : [];

    const jobId =
      evaluation?.job_id ??
      stageContext?.job_id ??
      semanticMatch?.job_id ??
      skillGapReport?.job_id ??
      'unknown-job';

    const candidateLabel =
      evaluation?.candidate_label ?? `Candidate #${applicationId}`;
    const currentStage = stageContext?.current_stage ?? 'SCREENING';

    const summary: AssessmentSummaryResponse = {
      application_id: applicationId,
      tenant_id: tenantId,
      job_id: jobId,
      candidate_label: candidateLabel,
      current_stage: currentStage,
      blind_mode_applied: policy.blind_mode_enabled,
      unmask_stage: policy.blind_mode_enabled ? policy.unmask_stage : null,
      advisory_disclaimer: ADVISORY_DECISION_PROFILE_DISCLAIMER,
      ai_semantic_match: semanticMatch
        ? {
            origin: 'AI_GENERATED',
            source_module: 'DEV-15',
            match_id: semanticMatch.match_id,
            composite_score: semanticMatch.composite_score,
            match_tier: semanticMatch.match_tier,
            score_skills: semanticMatch.score_skills,
            score_exp: semanticMatch.score_exp,
            score_domain: semanticMatch.score_domain,
            score_edu: semanticMatch.score_edu,
            mandatory_met_count: semanticMatch.mandatory_met_count,
            mandatory_total_count: semanticMatch.mandatory_total_count,
            confidence_score: semanticMatch.confidence_score,
            engine_mode: semanticMatch.engine_mode,
            match_status: semanticMatch.match_status,
            computed_at: semanticMatch.computed_at,
          }
        : null,
      ai_evaluation_summary: evaluation
        ? {
            origin: 'AI_GENERATED',
            source_module: 'DEV-16',
            evaluation_id: evaluation.evaluation_id,
            evaluation_version: evaluation.evaluation_version,
            status: evaluation.status,
            rank_position: evaluation.rank_position,
            composite_compatibility_score:
              evaluation.composite_compatibility_score,
            match_tier: evaluation.match_tier,
            executive_summary: evaluation.executive_summary,
            evaluation_confidence: evaluation.evaluation_confidence,
            confidence_band: evaluation.confidence_band,
            low_confidence_alert_flag: evaluation.low_confidence_alert_flag,
            dimension_scores_json: evaluation.dimension_scores_json,
            human_override_flag: evaluation.human_override_flag,
            latest_override: overrides[0] ?? null,
            override_count: overrides.length,
            locked_at: evaluation.locked_at,
            created_at: evaluation.created_at,
          }
        : null,
      ai_skill_gap_readiness: skillGapReport
        ? {
            origin: 'AI_GENERATED',
            source_module: 'DEV-17',
            gap_report_id: skillGapReport.gap_report_id,
            readiness_index_score: skillGapReport.readiness_index_score,
            readiness_tier: skillGapReport.readiness_tier,
            mandatory_coverage_pct: skillGapReport.mandatory_coverage_pct,
            critical_cnt: skillGapReport.critical_cnt,
            moderate_cnt: skillGapReport.moderate_cnt,
            minor_cnt: skillGapReport.minor_cnt,
            computed_at: skillGapReport.computed_at,
          }
        : null,
      human_panel_assessment: panelScorecard
        ? {
            origin: 'HUMAN_PANEL',
            source_module: 'DEV-21',
            completed_interviews_count:
              panelScorecard.completed_interviews_count,
            average_rating: panelScorecard.average_rating,
            score_scale_min: 1,
            score_scale_max: 5,
            recommendation_summary:
              panelScorecard.recommendation_summary ?? null,
            dimension_averages: { ...panelScorecard.dimension_averages },
            last_submitted_at: panelScorecard.last_submitted_at,
          }
        : null,
    };

    return applyBlindFilterToAssessmentSummary(summary, {
      actorRole: actor.actorRole,
      currentStage,
      policy,
      ...(candidateIdentity !== null ? { candidateIdentity } : {}),
    });
  }

  // --------------------------------------------------------------------------
  // 8. POST /api/jobs/:id/rankings/rescore (BR-008)
  // --------------------------------------------------------------------------

  public async rescoreJobRankings(
    actor: EvaluationActorContext,
    jobId: string,
    body: RescoreJobRankingsBody,
    correlationId?: string,
  ): Promise<RescoreJobRankingsResponse> {
    const tenantId = requireActorTenantId(actor);

    const latestEvaluations = await this.repository.listLatestEvaluationsByJob(
      tenantId,
      jobId,
    );
    if (latestEvaluations.length === 0) {
      throw new EvaluationServiceError(
        404,
        'NOT_FOUND',
        'No evaluations found for this job requisition',
      );
    }

    const marked = await this.repository.markJobEvaluationsOutdated(
      tenantId,
      jobId,
    );
    await this.leaderboardCache.invalidateJob(tenantId, jobId);

    const unlockedAppIds = latestEvaluations
      .filter((ev) => ev.locked_at === null)
      .map((ev) => ev.application_id);

    const requirementVersion =
      marked.maxRequirementVersion ??
      Math.max(...latestEvaluations.map((ev) => ev.requirement_version));

    const requestedAt = new Date().toISOString();
    const enqueueResult = await this.contextStore.enqueueJobRescore({
      tenant_id: tenantId,
      job_id: jobId,
      requirement_version: requirementVersion,
      application_ids: unlockedAppIds,
      reason: body.reason ?? null,
      requested_by: actor.userId,
      correlation_id: correlationId ?? null,
      requested_at: requestedAt,
    });

    await this.auditLogger.record({
      tenant_id: tenantId,
      actor_id: actor.userId,
      actor_role: actor.actorRole,
      action: 'RESCORE_REQUESTED',
      entity_type: 'JobRequisition',
      entity_id: jobId,
      metadata: {
        requirement_version: requirementVersion,
        marked_outdated_count: marked.markedCount,
        enqueued_count: enqueueResult.enqueuedCount,
      },
      occurred_at: requestedAt,
    });

    return {
      job_id: jobId,
      tenant_id: tenantId,
      requirement_version: requirementVersion,
      marked_outdated_count: marked.markedCount,
      enqueued_count: enqueueResult.enqueuedCount,
      reason: body.reason ?? null,
      requested_by: actor.userId,
      requested_at: requestedAt,
    };
  }

  // --------------------------------------------------------------------------
  // 9. POST /internal/v1/evaluations/result (FastAPI -> Express callback)
  // --------------------------------------------------------------------------

  public async ingestInternalEvaluationResult(
    body: InternalEvaluationResultBody,
  ): Promise<InternalEvaluationResultAck> {
    const evaluationInput: CandidateEvaluation = {
      ...body.evaluation,
      job_id: body.evaluation.job_id ?? body.job_id,
    };

    const tenantId = evaluationInput.tenant_id;
    const created = await this.repository.createEvaluationVersion(
      tenantId,
      evaluationInput,
    );

    if (!created.deduplicated) {
      this.triggerByEvaluationId.set(
        created.evaluation.evaluation_id,
        body.trigger,
      );

      if (body.leaderboard_entry) {
        await this.leaderboardCache.upsertCandidate(
          tenantId,
          body.job_id,
          created.evaluation.scoring_policy_version,
          body.leaderboard_entry,
        );
      } else {
        await this.leaderboardCache.invalidateJob(
          tenantId,
          body.job_id,
          created.evaluation.scoring_policy_version,
        );
      }

      const completedEvent = buildEvaluationCompletedEvent({
        tenant_id: tenantId,
        evaluation_id: created.evaluation.evaluation_id,
        application_id: created.evaluation.application_id,
        job_id: body.job_id,
        match_id: created.evaluation.match_id,
        gap_report_id: created.evaluation.gap_report_id,
        cv_snapshot_id: created.evaluation.cv_snapshot_id,
        requirement_version: created.evaluation.requirement_version,
        scoring_policy_version: created.evaluation.scoring_policy_version,
        evaluation_version: created.evaluation.evaluation_version,
        status: created.evaluation.status,
        match_tier: created.evaluation.match_tier,
        confidence_band: created.evaluation.confidence_band,
        low_confidence_alert_flag: created.evaluation.low_confidence_alert_flag,
        schema_version: created.evaluation.schema_version,
        correlation_id: body.correlation_id,
        occurred_at: body.produced_at,
      });
      await this.eventBus.publish(completedEvent);

      if (created.evaluation.low_confidence_alert_flag) {
        const policy = await this.contextStore.getTenantPolicy(tenantId);
        const lowConfidenceEvent = buildEvaluationLowConfidenceEvent({
          tenant_id: tenantId,
          evaluation_id: created.evaluation.evaluation_id,
          application_id: created.evaluation.application_id,
          job_id: body.job_id,
          cv_snapshot_id: created.evaluation.cv_snapshot_id,
          requirement_version: created.evaluation.requirement_version,
          evaluation_version: created.evaluation.evaluation_version,
          evaluation_confidence: created.evaluation.evaluation_confidence,
          confidence_band: created.evaluation.confidence_band,
          alert_threshold: policy.confidence_alert_threshold,
          prompt_model_version: created.evaluation.prompt_model_version,
          correlation_id: body.correlation_id,
          occurred_at: body.produced_at,
        });
        await this.eventBus.publish(lowConfidenceEvent);
      }
    }

    return {
      accepted: true,
      evaluation_id: created.evaluation.evaluation_id,
      evaluation_version: created.evaluation.evaluation_version,
      idempotency_key: created.evaluation.idempotency_key,
      deduplicated: created.deduplicated,
      persisted_at: created.persisted_at,
    };
  }
}

export const evaluationsService = new EvaluationsService();
