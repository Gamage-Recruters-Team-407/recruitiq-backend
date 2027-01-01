import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { mintServiceJwt } from '../../src/modules/evaluations/evaluations.auth';
import { InMemoryEvaluationsUpstreamContextStore, evaluationsService } from '../../src/modules/evaluations/evaluations.service';
import type {
  CandidateEvaluation,
  InternalEvaluationResultBody,
  TenantPolicyConfig,
} from '../../src/modules/evaluations/evaluations.types';
import {
  ApiErrorResponseSchema,
  AssessmentSummaryResponseSchema,
  CandidateEvaluationSchema,
  DIMENSION_KEYS,
  EvaluationHistoryResponseSchema,
  EvaluationOverrideSchema,
  InternalEvaluationResultAckSchema,
  RankedLeaderboardSchema,
  RescoreJobRankingsResponseSchema,
  SuggestedQuestionSchema,
} from '../../src/modules/evaluations/evaluations.validation';

const DEV04_JWT_SECRET = process.env.JWT_SECRET || 'recruitiq-dev-access-secret';
const TENANT_ACME = 'tenant-acme-001';
const TENANT_OTHER = 'tenant-medcore-002';

function signUserJwt(
  role: string,
  sub: string,
  extraClaims: Record<string, unknown> = {},
): string {
  return jwt.sign(
    {
      sub,
      email: `${sub}@acme.test`,
      role,
      ...extraClaims,
    },
    DEV04_JWT_SECRET,
    { expiresIn: '15m' },
  );
}

function mintAiToExpressJwt(): string {
  return mintServiceJwt({
    sub: 'recruitiq-ai-service',
    iss: 'recruitiq-ai-service',
    aud: 'recruitiq-backend',
  });
}

function makeEvaluationPayload(
  overrides: Partial<CandidateEvaluation> = {},
): CandidateEvaluation {
  return {
    evaluation_id: 'eval-api-c1042-v1',
    tenant_id: TENANT_ACME,
    application_id: 'app-c-1042',
    job_id: 'job-bi-001',
    match_id: 'match-c-1042',
    gap_report_id: 'gap-c-1042',
    cv_snapshot_id: 'cv-c-1042',
    requirement_version: 1,
    scoring_policy_version: '1.0.0',
    evaluation_version: 1,
    status: 'COMPLETED',
    rank_position: 1,
    composite_compatibility_score: 84.6,
    match_tier: 'STRONG_FIT',
    rank_components_json: {
      semantic_composite_score: 84.6,
      mandatory_coverage_ratio: 0.75,
      readiness_index_score: 78,
      proficiency_depth_score: 88,
      rerank_score: 0.885,
      rerank_alpha: 0.15,
      penalty_cap_applied: false,
      penalty_cap_value: null,
      tiebreak_version: '1.0.0',
      tiebreak_keys: [84.6, 3, 78, 0.885, 'app-c-1042'],
    },
    candidate_label: 'Candidate #C-1042',
    executive_summary:
      'Nimali Perera (nimali.perera@acme.lk) graduated from University of Moratuwa in 2018 and brings 4.5 years of SQL and Power BI expertise.',
    dimension_scores_json: DIMENSION_KEYS.map((dimension) => ({
      dimension,
      score: 85,
      scale: 'ZERO_TO_100',
      explanation: `Verified evidence for ${dimension}.`,
      evidence_refs: ['ev-sql-1'],
    })),
    strengths_json: [{ text: '4.5 years complex SQL window functions and CTEs.', evidence_refs: ['ev-sql-1'] }],
    risks_and_flags_json: {
      risks: [{ text: 'DAX RLS proficiency deficit.', severity: 'MODERATE', evidence_refs: [] }],
      verification_flags: [],
    },
    proficiency_inferences_json: [],
    suggested_questions_json: [
      {
        id: 'q-c1042-1',
        question: 'Explain CALCULATE filter context transitions in DAX.',
        target_skill: 'DAX Advanced Modeling',
        rationale: 'Validate moderate DAX gap.',
        strong_answer_indicators: ['Explains row vs filter context cleanly'],
        status: 'SUGGESTED',
      },
    ],
    evaluation_confidence: 0.92,
    confidence_band: 'HIGH',
    low_confidence_alert_flag: false,
    confidence_reasons: ['Rich verified CV narrative.'],
    comparative_delta_attributes: {
      rank_percentile: 100,
      score_vs_job_median: 15.2,
      score_vs_top_candidate: 0,
      mandatory_coverage_pct: 75,
      critical_gap_count: 0,
      moderate_gap_count: 1,
      minor_gap_count: 2,
      top_differentiators: ['Strong SQL'],
      key_tradeoffs: ['DAX short ramp-up'],
    },
    blind_mode_applied: false,
    blind_policy_version: null,
    prompt_model_version: 'fake-eval-llm-v1.0@1.0.0',
    prompt_hash: 'c'.repeat(64),
    reranker_version: 'cross-encoder/ms-marco-MiniLM-L-6-v2',
    schema_version: '1.0.0',
    human_override_flag: false,
    idempotency_key: 'app-c-1042:cv-c-1042:1:1.0.0',
    locked_at: null,
    created_at: '2026-12-30T09:00:00.000Z',
    ...overrides,
  };
}

function makeInternalBody(
  overrides: Partial<InternalEvaluationResultBody> = {},
  evalOverrides: Partial<CandidateEvaluation> = {},
): InternalEvaluationResultBody {
  const evaluation = makeEvaluationPayload(evalOverrides);
  return {
    correlation_id: 'corr-api-test-1',
    job_id: evaluation.job_id ?? 'job-bi-001',
    trigger: 'INITIAL_EVALUATION',
    evaluation,
    produced_at: '2026-12-30T09:00:01.000Z',
    ...overrides,
  };
}

function seedUpstreamContext(options: {
  blindEnabled?: boolean;
  strictAcademic?: boolean;
  stage?: string;
  hmOverrideAllowed?: boolean;
} = {}): InMemoryEvaluationsUpstreamContextStore {
  const store = evaluationsService.getContextStore() as InMemoryEvaluationsUpstreamContextStore;
  const policy: TenantPolicyConfig = {
    tenant_id: TENANT_ACME,
    policy_version: '1.0.0',
    blind_mode_enabled: options.blindEnabled ?? true,
    blind_policy_version: options.blindEnabled === false ? null : 'blind-v1.0',
    unmask_stage: 'SHORTLISTED',
    strict_academic_anonymization: options.strictAcademic ?? true,
    confidence_alert_threshold: 0.7,
    dimension_score_scale: 'ZERO_TO_100',
    mandatory_penalty_cap_enabled: true,
    mandatory_penalty_cap_score: 69,
    interview_questions_enabled: true,
    hiring_manager_override_allowed: options.hmOverrideAllowed ?? true,
    model_registry: null,
  };
  store.setTenantPolicy(policy);
  store.setJobAssignedHiringManagers(TENANT_ACME, 'job-bi-001', ['hm-assigned-1']);
  store.setStageContext({
    tenant_id: TENANT_ACME,
    application_id: 'app-c-1042',
    job_id: 'job-bi-001',
    candidate_id: 'cand-c-1042',
    current_stage: options.stage ?? 'SCREENING',
    is_final_decision: false,
    finalized_at: null,
    assigned_recruiter_ids: ['rec-1'],
    assigned_hiring_manager_ids: ['hm-assigned-1'],
    assigned_interviewer_ids: ['int-assigned-1'],
  });
  store.setCandidateIdentity(TENANT_ACME, 'app-c-1042', {
    displayName: 'Nimali Perera',
    email: 'nimali.perera@acme.lk',
    phone: '+94 77-123-4567',
    academicInstitutions: ['University of Moratuwa'],
    graduationYears: [2018],
  });
  store.setSemanticMatch({
    match_id: 'match-c-1042',
    tenant_id: TENANT_ACME,
    application_id: 'app-c-1042',
    job_id: 'job-bi-001',
    requirement_version: 1,
    cv_snapshot_id: 'cv-c-1042',
    composite_score: 84.6,
    match_tier: 'STRONG_FIT',
    score_skills: 90,
    score_exp: 86,
    score_domain: 64,
    score_edu: 85,
    applied_weights_json: { skills: 50, experience: 25, domain: 15, education: 10 },
    semantic_cosine_score: 0.885,
    mandatory_met_count: 3,
    mandatory_total_count: 4,
    confidence_score: 0.92,
    evidence_items_json: [],
    model_version: 'bge-large-en-v1.5',
    engine_mode: 'SEMANTIC_AI',
    match_status: 'COMPLETED',
    computed_at: '2026-12-30T08:55:00Z',
  });
  store.setSkillGapReport({
    gap_report_id: 'gap-c-1042',
    tenant_id: TENANT_ACME,
    application_id: 'app-c-1042',
    candidate_id: 'cand-c-1042',
    job_id: 'job-bi-001',
    requirement_version: 1,
    readiness_index_score: 78,
    readiness_tier: 'NEAR_READY_TRAINABLE',
    mandatory_coverage_pct: 75,
    critical_cnt: 0,
    moderate_cnt: 1,
    minor_cnt: 2,
    candidate_visible_at: null,
    gap_items: [],
    computed_at: '2026-12-30T08:57:00Z',
  });
  store.setPanelScorecard({
    tenant_id: TENANT_ACME,
    application_id: 'app-c-1042',
    completed_interviews_count: 2,
    average_rating: 4.4,
    recommendation_summary: 'Strong Hire (1), Hire (1) for Nimali Perera.',
    dimension_averages: { sql_depth: 4.8, bi_modeling: 4.0 },
    last_submitted_at: '2026-12-30T11:00:00Z',
  });
  return store;
}

describe('DEV-16 Live Express API Integration Suite (Phase 5)', () => {
  beforeEach(() => {
    evaluationsService.resetInMemoryState();
  });

  it('ingests internal evaluation results idempotently (201 + dedupe) and emits zero-PII completed & low_confidence events', async () => {
    seedUpstreamContext();
    const svcJwt = mintAiToExpressJwt();

    // 1. Initial persist -> 201 deduplicated: false
    const body = makeInternalBody(
      {},
      {
        evaluation_confidence: 0.58,
        confidence_band: 'LOW',
        low_confidence_alert_flag: true,
      },
    );
    const first = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${svcJwt}`)
      .send(body)
      .expect(201);
    const ack1 = InternalEvaluationResultAckSchema.parse(first.body);
    expect(ack1.accepted).toBe(true);
    expect(ack1.deduplicated).toBe(false);

    // Emits BOTH evaluation.completed and evaluation.low_confidence (zero PII)
    const events = evaluationsService.getEventBus().getEvents({ tenant_id: TENANT_ACME });
    expect(events.map((e) => e.event_type)).toEqual([
      'evaluation.completed',
      'evaluation.low_confidence',
    ]);
    expect(JSON.stringify(events).toLowerCase()).not.toContain('nimali');

    // 2. Duplicate callback -> 201 deduplicated: true, no duplicate events emitted
    const second = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${svcJwt}`)
      .send(body)
      .expect(201);
    const ack2 = InternalEvaluationResultAckSchema.parse(second.body);
    expect(ack2.deduplicated).toBe(true);
    expect(evaluationsService.getEventBus().getEvents({ tenant_id: TENANT_ACME })).toHaveLength(2);
  });

  it('serves GET /api/jobs/:id/rankings with Zod parity, filtering/sorting/paging, HM assignment, and blind unmasking', async () => {
    const store = seedUpstreamContext({ blindEnabled: true, stage: 'SCREENING' });
    const svcJwt = mintAiToExpressJwt();

    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${svcJwt}`)
      .send(makeInternalBody())
      .expect(201);

    const hrToken = signUserJwt('HR_MANAGER', 'rec-1', { tenantId: TENANT_ACME });
    const hmAssignedToken = signUserJwt('HIRING_MANAGER', 'hm-assigned-1', { tenantId: TENANT_ACME });
    const hmUnassignedToken = signUserJwt('HIRING_MANAGER', 'hm-other-999', { tenantId: TENANT_ACME });

    // Pre-unmask stage: candidate_display_name MUST be physically omitted
    const preUnmaskRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings?tier=STRONG_FIT&minScore=80&sort=score&order=desc&page=1&pageSize=10')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const lb1 = RankedLeaderboardSchema.parse(preUnmaskRes.body);
    expect(lb1.items).toHaveLength(1);
    expect('candidate_display_name' in lb1.items[0]!).toBe(false);
    expect(lb1.items[0]!.blind_mode_applied).toBe(true);

    // Assigned HM gets 200; unassigned HM gets 403
    await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hmAssignedToken}`)
      .expect(200);
    await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hmUnassignedToken}`)
      .expect(403);

    // Advance stage to SHORTLISTED (unmask_stage) -> candidate_display_name revealed for HR
    store.setStageContext({
      tenant_id: TENANT_ACME,
      application_id: 'app-c-1042',
      job_id: 'job-bi-001',
      candidate_id: 'cand-c-1042',
      current_stage: 'SHORTLISTED',
      is_final_decision: false,
      finalized_at: null,
      assigned_recruiter_ids: ['rec-1'],
      assigned_hiring_manager_ids: ['hm-assigned-1'],
      assigned_interviewer_ids: ['int-assigned-1'],
    });
    const unmaskedRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const lb2 = RankedLeaderboardSchema.parse(unmaskedRes.body);
    expect(lb2.items[0]!.candidate_display_name).toBe('Nimali Perera');
    expect(lb2.items[0]!.blind_mode_applied).toBe(false);
  });

  it('serves GET /api/evaluations/:id with blind zero-leak scrub, SUPER_ADMIN question strip, HM/Interviewer assignment, and 404 cross-tenant IDOR protection', async () => {
    seedUpstreamContext({ blindEnabled: true, strictAcademic: true, stage: 'SCREENING' });
    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${mintAiToExpressJwt()}`)
      .send(makeInternalBody())
      .expect(201);

    const hrToken = signUserJwt('HR_MANAGER', 'rec-1', { tenantId: TENANT_ACME });
    const otherTenantHr = signUserJwt('HR_MANAGER', 'rec-other', { tenantId: TENANT_OTHER });
    const unassignedInt = signUserJwt('INTERVIEWER', 'int-unassigned', { tenantId: TENANT_ACME });
    const assignedInt = signUserJwt('INTERVIEWER', 'int-assigned-1', { tenantId: TENANT_ACME });
    const saToken = signUserJwt('SUPER_ADMIN', 'sa-1', { tenantId: TENANT_ACME });

    // Cross-tenant IDOR -> 404 NOT_FOUND (never 403!)
    const idorRes = await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${otherTenantHr}`)
      .expect(404);
    expect(ApiErrorResponseSchema.parse(idorRes.body).error.code).toBe('NOT_FOUND');

    // Unassigned interviewer -> 403 FORBIDDEN; assigned interviewer -> 200
    await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${unassignedInt}`)
      .expect(403);
    await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${assignedInt}`)
      .expect(200);

    // HR blind response: valid Zod + zero PII/academic leaks
    const hrRes = await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const hrEval = CandidateEvaluationSchema.parse(hrRes.body);
    expect('candidate_display_name' in hrRes.body).toBe(false);
    expect(hrEval.capabilities?.can_override).toBe(true);
    const hrJson = JSON.stringify(hrRes.body).toLowerCase();
    expect(hrJson).not.toContain('nimali');
    expect(hrJson).not.toContain('acme.lk');
    expect(hrJson).not.toContain('university of moratuwa');
    expect(hrJson).not.toContain('2018');

    // SUPER_ADMIN audit-only: suggested_questions_json stripped to [] and no candidate_display_name
    const saRes = await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${saToken}`)
      .expect(200);
    const saEval = CandidateEvaluationSchema.parse(saRes.body);
    expect(saEval.suggested_questions_json).toEqual([]);
    expect('candidate_display_name' in saRes.body).toBe(false);
    expect(saEval.capabilities?.is_audit_only).toBe(true);
  });

  it('handles POST /override (201, 400, 403, 404, 409 locked), GET /history (200, 404), and PATCH /questions/:qid (200, 403, 404, 409)', async () => {
    const store = seedUpstreamContext({ blindEnabled: false });
    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${mintAiToExpressJwt()}`)
      .send(makeInternalBody())
      .expect(201);

    const hrToken = signUserJwt('HR_MANAGER', 'rec-1', { tenantId: TENANT_ACME });
    const otherTenantHr = signUserJwt('HR_MANAGER', 'rec-other', { tenantId: TENANT_OTHER });
    const hmAssigned = signUserJwt('HIRING_MANAGER', 'hm-assigned-1', { tenantId: TENANT_ACME });
    const hmUnassigned = signUserJwt('HIRING_MANAGER', 'hm-other', { tenantId: TENANT_ACME });
    const adminToken = signUserJwt('ADMIN', 'admin-1', { tenantId: TENANT_ACME });

    // Invalid (unknown) reason code -> 400
    await request(app)
      .post('/api/evaluations/eval-api-c1042-v1/override')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ override_rating: 'HOLD', reason_code: 'NOT_A_CONFIGURED_REASON' })
      .expect(400);

    // Valid override -> 201 + rate-limit header + zero-PII evaluation.overridden event + audit log
    const ovrRes = await request(app)
      .post('/api/evaluations/eval-api-c1042-v1/override')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({
        override_rating: 'HOLD',
        reason_code: 'SCREENING_CALL_CLARIFICATION',
        commentary: 'Needs live DAX whiteboard session.',
      })
      .expect(201);
    const parsedOvr = EvaluationOverrideSchema.parse(ovrRes.body);
    expect(parsedOvr.override_rating).toBe('HOLD');
    expect(ovrRes.headers['ratelimit'] ?? ovrRes.headers['ratelimit-limit']).toBeDefined();

    // Verify AI baseline score & summary unchanged
    const evalAfter = await request(app)
      .get('/api/evaluations/eval-api-c1042-v1')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    expect(evalAfter.body.composite_compatibility_score).toBe(84.6);
    expect(evalAfter.body.human_override_flag).toBe(true);
    expect(evalAfter.body.latest_override.override_id).toBe(parsedOvr.override_id);

    const ovrEvents = evaluationsService
      .getEventBus()
      .getEvents({ tenant_id: TENANT_ACME, event_type: 'evaluation.overridden' });
    expect(ovrEvents).toHaveLength(1);
    expect(JSON.stringify(ovrEvents)).not.toContain('whiteboard');

    // Cross-tenant override & history -> 404
    await request(app)
      .post('/api/evaluations/eval-api-c1042-v1/override')
      .set('Authorization', `Bearer ${otherTenantHr}`)
      .send({ override_rating: 'HOLD', reason_code: 'SCREENING_CALL_CLARIFICATION' })
      .expect(404);
    await request(app)
      .get('/api/evaluations/eval-api-c1042-v1/history')
      .set('Authorization', `Bearer ${otherTenantHr}`)
      .expect(404);

    // HM override blocked when tenant policy disables hiring_manager_override_allowed -> 403
    const basePolicy = await store.getTenantPolicy(TENANT_ACME);
    store.setTenantPolicy({ ...basePolicy, hiring_manager_override_allowed: false });
    await request(app)
      .post('/api/evaluations/eval-api-c1042-v1/override')
      .set('Authorization', `Bearer ${hmAssigned}`)
      .send({ override_rating: 'GOOD_FIT', reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI' })
      .expect(403);

    // GET /history -> 200 Zod EvaluationHistoryResponseSchema
    const histRes = await request(app)
      .get('/api/evaluations/eval-api-c1042-v1/history')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const history = EvaluationHistoryResponseSchema.parse(histRes.body);
    expect(history.versions).toHaveLength(1);
    expect(history.overrides).toHaveLength(1);

    // PATCH /questions/:qid -> 200 ADOPTED / EDITED; 404 unknown; 403 unassigned HM & ADMIN
    const qRes = await request(app)
      .patch('/api/evaluations/eval-api-c1042-v1/questions/q-c1042-1')
      .set('Authorization', `Bearer ${hmAssigned}`)
      .send({ status: 'EDITED', question: 'Explain production DAX Row-Level Security patterns.' })
      .expect(200);
    expect(SuggestedQuestionSchema.parse(qRes.body).status).toBe('EDITED');

    await request(app)
      .patch('/api/evaluations/eval-api-c1042-v1/questions/q-nonexistent')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ status: 'DISMISSED' })
      .expect(404);

    await request(app)
      .patch('/api/evaluations/eval-api-c1042-v1/questions/q-c1042-1')
      .set('Authorization', `Bearer ${hmUnassigned}`)
      .send({ status: 'ADOPTED' })
      .expect(403);

    await request(app)
      .patch('/api/evaluations/eval-api-c1042-v1/questions/q-c1042-1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ADOPTED' })
      .expect(403);

    // Lock evaluation -> override & question patch both return 409 EVALUATION_LOCKED
    await evaluationsService.getRepository().lockEvaluation(TENANT_ACME, 'eval-api-c1042-v1');
    const lockedOvr = await request(app)
      .post('/api/evaluations/eval-api-c1042-v1/override')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ override_rating: 'STRONG_FIT', reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI' })
      .expect(409);
    expect(lockedOvr.body.error.code).toBe('EVALUATION_LOCKED');

    const lockedQ = await request(app)
      .patch('/api/evaluations/eval-api-c1042-v1/questions/q-c1042-1')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ status: 'DISMISSED' })
      .expect(409);
    expect(lockedQ.body.error.code).toBe('EVALUATION_LOCKED');
  });

  it('serves GET /assessment-summary (4 unblended blocks), POST /rankings/rescore (202), and DEV-16 Swagger /api/evaluations/docs without shadowing DEV-05 /api/docs', async () => {
    seedUpstreamContext({ blindEnabled: true, strictAcademic: true, stage: 'SCREENING' });
    const svcJwt = mintAiToExpressJwt();

    // Seed two evaluations for job-bi-001 (one unlocked, one locked)
    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${svcJwt}`)
      .send(makeInternalBody())
      .expect(201);
    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${svcJwt}`)
      .send(
        makeInternalBody(
          {},
          {
            evaluation_id: 'eval-api-locked-v1',
            application_id: 'app-locked-2',
            idempotency_key: 'app-locked-2:cv-2:1:1.0.0',
          },
        ),
      )
      .expect(201);
    await evaluationsService.getRepository().lockEvaluation(TENANT_ACME, 'eval-api-locked-v1');

    const hrToken = signUserJwt('HR_MANAGER', 'rec-1', { tenantId: TENANT_ACME });
    const otherTenantHr = signUserJwt('HR_MANAGER', 'rec-other', { tenantId: TENANT_OTHER });
    const hmUnassigned = signUserJwt('HIRING_MANAGER', 'hm-other', { tenantId: TENANT_ACME });

    // 1. GET /api/applications/:id/assessment-summary -> 200 with 4 separated blocks + blind scrubbed
    const summaryRes = await request(app)
      .get('/api/applications/app-c-1042/assessment-summary')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(200);
    const summary = AssessmentSummaryResponseSchema.parse(summaryRes.body);
    expect(summary.ai_semantic_match?.origin).toBe('AI_GENERATED');
    expect(summary.ai_evaluation_summary?.origin).toBe('AI_GENERATED');
    expect(summary.ai_skill_gap_readiness?.origin).toBe('AI_GENERATED');
    expect(summary.human_panel_assessment?.origin).toBe('HUMAN_PANEL');
    expect(summary.human_panel_assessment?.average_rating).toBe(4.4);
    expect(summary.human_panel_assessment?.score_scale_min).toBe(1);
    expect(summary.human_panel_assessment?.score_scale_max).toBe(5);
    expect('candidate_display_name' in summaryRes.body).toBe(false);
    expect(JSON.stringify(summaryRes.body).toLowerCase()).not.toContain('nimali');

    await request(app)
      .get('/api/applications/app-c-1042/assessment-summary')
      .set('Authorization', `Bearer ${otherTenantHr}`)
      .expect(404);
    await request(app)
      .get('/api/applications/app-c-1042/assessment-summary')
      .set('Authorization', `Bearer ${hmUnassigned}`)
      .expect(403);

    // 2. POST /api/jobs/:id/rankings/rescore -> 202 for HR; marks unlocked outdated & preserves locked
    const rescoreRes = await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ reason: 'Updated job skill weights' })
      .expect(202);
    const rescore = RescoreJobRankingsResponseSchema.parse(rescoreRes.body);
    expect(rescore.marked_outdated_count).toBe(1);
    expect(rescore.enqueued_count).toBe(1);
    expect(rescoreRes.headers['ratelimit'] ?? rescoreRes.headers['ratelimit-limit']).toBeDefined();

    expect(
      (await evaluationsService.getRepository().findEvaluationById(TENANT_ACME, 'eval-api-c1042-v1'))
        ?.status,
    ).toBe('OUTDATED_BENCHMARK');
    expect(
      (await evaluationsService.getRepository().findEvaluationById(TENANT_ACME, 'eval-api-locked-v1'))
        ?.status,
    ).toBe('COMPLETED');

    // Cross-tenant / nonexistent job rescore -> 404; non-Recruiter -> 403
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${otherTenantHr}`)
      .send({ reason: 'Cross-tenant attempt' })
      .expect(404);
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hmUnassigned}`)
      .send({ reason: 'HM attempt' })
      .expect(403);

    // 3. DEV-16 Swagger UI (/api/evaluations/docs/) & OpenAPI JSON (/api/evaluations/docs.json + /api/docs.json)
    // while keeping DEV-05 Swagger UI (/api/docs/) intact
    const dev16DocsHtml = await request(app).get('/api/evaluations/docs/').expect(200);
    expect(dev16DocsHtml.text.toLowerCase()).toContain('swagger');
    expect(dev16DocsHtml.text).toContain('RecruitIQ DEV-16 API Docs');

    const dev05DocsHtml = await request(app).get('/api/docs/').expect(200);
    expect(dev05DocsHtml.text.toLowerCase()).toContain('swagger');

    const docsJson = await request(app).get('/api/evaluations/docs.json').expect(200);
    expect(docsJson.body.openapi).toBe('3.1.0');
    expect(Object.keys(docsJson.body.paths)).toHaveLength(9);

    const legacyDocsJson = await request(app).get('/api/docs.json').expect(200);
    expect(legacyDocsJson.body.openapi).toBe('3.1.0');
    expect(Object.keys(legacyDocsJson.body.paths)).toHaveLength(9);
  });
});
