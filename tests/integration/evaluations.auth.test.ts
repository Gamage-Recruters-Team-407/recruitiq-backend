import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { mintServiceJwt } from '../../src/modules/evaluations/evaluations.auth';
import { evaluationsService } from '../../src/modules/evaluations/evaluations.service';
import {
  ApiErrorResponseSchema,
  DIMENSION_KEYS,
  InternalEvaluationResultAckSchema,
  InternalEvaluationResultBodySchema,
  RankedLeaderboardSchema,
  ReasonCodesResponseSchema,
} from '../../src/modules/evaluations/evaluations.validation';

const DEV04_JWT_SECRET = process.env.JWT_SECRET || 'recruitiq-dev-access-secret';
const BACKEND_ROOT = path.resolve(__dirname, '../..');
const AI_SERVICE_DIR = path.join(BACKEND_ROOT, 'ai-service');
const MONGO_TENANT_OID = '507f1f77bcf86cd799439011';

function resolvePythonExecutable(): string {
  const winVenv = path.join(AI_SERVICE_DIR, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) {
    return winVenv;
  }
  const posixVenv = path.join(AI_SERVICE_DIR, '.venv', 'bin', 'python');
  if (fs.existsSync(posixVenv)) {
    return posixVenv;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function signDev04Jwt(
  role: string,
  extraClaims: Record<string, unknown> = {},
  options: { secret?: string; expiresIn?: string | number } = {},
): string {
  const { secret = DEV04_JWT_SECRET, expiresIn = '15m' } = options;
  return jwt.sign(
    {
      sub: `user-${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@acme.test`,
      role,
      ...extraClaims,
    },
    secret,
    { expiresIn: expiresIn as jwt.SignOptions['expiresIn'] },
  );
}

const ALL_PUBLIC_ROUTES: ReadonlyArray<{
  method: 'get' | 'post' | 'patch';
  path: string;
  body?: Record<string, unknown>;
}> = [
  { method: 'get', path: '/api/evaluations/meta/reason-codes' },
  { method: 'get', path: '/api/jobs/job-bi-001/rankings' },
  {
    method: 'post',
    path: '/api/jobs/job-bi-001/rankings/rescore',
    body: { reason: 'Weight adjustment' },
  },
  { method: 'get', path: '/api/evaluations/eval-c-1042-v1' },
  { method: 'get', path: '/api/evaluations/eval-c-1042-v1/history' },
  {
    method: 'post',
    path: '/api/evaluations/eval-c-1042-v1/override',
    body: {
      override_rating: 'STRONG_FIT',
      reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI',
    },
  },
  {
    method: 'patch',
    path: '/api/evaluations/eval-c-1042-v1/questions/q-c-1042-1',
    body: { status: 'ADOPTED' },
  },
  { method: 'get', path: '/api/applications/app-c-1042/assessment-summary' },
];

const VALID_INTERNAL_CALLBACK_BODY = {
  correlation_id: 'corr-auth-int-001',
  job_id: 'job-bi-001',
  trigger: 'INITIAL_EVALUATION',
  produced_at: '2026-12-29T10:30:00Z',
  evaluation: {
    evaluation_id: 'eval-app-c-1042-v1',
    tenant_id: 'tenant-acme-001',
    application_id: 'app-c-1042',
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
      readiness_index_score: 78.0,
      proficiency_depth_score: 90.0,
      rerank_score: 0.885,
      rerank_alpha: 0.15,
      penalty_cap_applied: false,
      penalty_cap_value: null,
      tiebreak_version: '1.0.0',
      tiebreak_keys: [84.6, 3, 78.0, 0.885, 'app-c-1042'],
    },
    candidate_label: 'Candidate #C-1042',
    executive_summary:
      'Candidate #C-1042 achieved 84.6% composite compatibility for Senior BI & Data Analyst.',
    dimension_scores_json: DIMENSION_KEYS.map((dimension) => ({
      dimension,
      score: 85.0,
      scale: 'ZERO_TO_100',
      explanation: `Verified evidence for ${dimension}.`,
      evidence_refs: ['ev-1'],
    })),
    strengths_json: [{ text: 'Strong SQL and Power BI depth.', evidence_refs: ['ev-1'] }],
    risks_and_flags_json: { risks: [], verification_flags: [] },
    proficiency_inferences_json: [],
    suggested_questions_json: [
      {
        id: 'q-c-1042-1',
        question: 'Walk through your approach to DAX query optimization.',
        target_skill: 'Power BI DAX',
        rationale: 'Verify advanced DAX performance tuning depth.',
        strong_answer_indicators: ['Discusses VertiPaq storage engine and measure optimization.'],
        status: 'SUGGESTED',
      },
    ],
    evaluation_confidence: 0.92,
    confidence_band: 'HIGH',
    low_confidence_alert_flag: false,
    confidence_reasons: ['High CV parse completeness.'],
    comparative_delta_attributes: {
      mandatory_coverage_pct: 75.0,
      critical_gap_count: 0,
      moderate_gap_count: 1,
      minor_gap_count: 2,
      top_differentiators: [],
      key_tradeoffs: [],
    },
    blind_mode_applied: false,
    blind_policy_version: null,
    prompt_model_version: 'fake-eval-llm-v1.0@1.0.0',
    prompt_hash: 'a1b2c3d4e5f6',
    reranker_version: 'BAAI/bge-reranker-v2-m3',
    schema_version: '1.0.0',
    human_override_flag: false,
    idempotency_key: 'app-c-1042:cv-c-1042:1:1.0.0',
    locked_at: null,
    created_at: '2026-12-29T09:00:00Z',
  },
};

describe('DEV-16 Express Auth, RBAC, Tenant Scoping & Internal ServiceJWT Integration', () => {
  beforeEach(() => {
    evaluationsService.resetInMemoryState();
  });
  it('returns 401 SRS §24.3 error envelope for missing, malformed, wrong-secret, and expired Bearer tokens on all 8 public routes', async () => {
    const wrongSecretToken = signDev04Jwt('HR_MANAGER', {}, { secret: 'wrong-jwt-secret' });
    const expiredToken = signDev04Jwt('HR_MANAGER', {}, { expiresIn: -60 });

    const invalidAuthHeaders: ReadonlyArray<string | undefined> = [
      undefined,
      'Bearer not-a-valid-jwt',
      `Bearer ${wrongSecretToken}`,
      `Bearer ${expiredToken}`,
    ];

    for (const route of ALL_PUBLIC_ROUTES) {
      for (const authHeader of invalidAuthHeaders) {
        const req = request(app)[route.method](route.path);
        if (authHeader) {
          req.set('Authorization', authHeader);
        }
        if (route.body) {
          req.send(route.body);
        }
        const res = await req.expect(401);
        expect(
          ApiErrorResponseSchema.safeParse(res.body).success,
          `Non-SRS 401 envelope on ${route.method.toUpperCase()} ${route.path}`,
        ).toBe(true);
      }
    }
  });

  it('denies JOB_SEEKER (CN) with 403 on EVERY DEV-16 public route including reason-codes', async () => {
    const candidateJwt = signDev04Jwt('JOB_SEEKER', { tenantId: 'tenant-acme-001' });

    for (const route of ALL_PUBLIC_ROUTES) {
      const req = request(app)
        [route.method](route.path)
        .set('Authorization', `Bearer ${candidateJwt}`)
        .set('x-tenant-id', 'tenant-acme-001');
      if (route.body) {
        req.send(route.body);
      }
      const res = await req.expect(403);
      expect(ApiErrorResponseSchema.safeParse(res.body).success).toBe(true);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });

  it('serves GET /api/evaluations/meta/reason-codes (200, 9 items) for all 5 staff roles without x-tenant-id', async () => {
    for (const role of ['HR_MANAGER', 'HIRING_MANAGER', 'ADMIN', 'INTERVIEWER', 'SUPER_ADMIN']) {
      const res = await request(app)
        .get('/api/evaluations/meta/reason-codes')
        .set('Authorization', `Bearer ${signDev04Jwt(role)}`)
        .expect(200);
      const parsed = ReasonCodesResponseSchema.safeParse(res.body);
      expect(parsed.success, `Invalid ReasonCodesResponse for ${role}`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.items).toHaveLength(9);
        expect(
          parsed.data.items.find((i) => i.code === 'OTHER_DOCUMENTED_RATIONALE')
            ?.requires_commentary,
        ).toBe(true);
      }
    }
  });

  it('enforces fail-closed tenant resolution (403 missing, 400 malformed, accepts JWT tenantId/companyId and 24-hex MongoDB ObjectId x-tenant-id)', async () => {
    const hrNoTenant = signDev04Jwt('HR_MANAGER');

    // Missing both JWT claim and header -> 403 TENANT_CONTEXT_REQUIRED
    const missingRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrNoTenant}`)
      .expect(403);
    expect(ApiErrorResponseSchema.safeParse(missingRes.body).success).toBe(true);
    expect(missingRes.body.error.code).toBe('TENANT_CONTEXT_REQUIRED');

    // Malformed x-tenant-id -> 400 INVALID_TENANT_HEADER
    const badHeaderRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrNoTenant}`)
      .set('x-tenant-id', 'bad tenant with spaces!')
      .expect(400);
    expect(badHeaderRes.body.error.code).toBe('INVALID_TENANT_HEADER');

    // Valid 24-hex MongoDB ObjectId in x-tenant-id -> passes auth + RBAC + tenant -> 200 live leaderboard
    const oidRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrNoTenant}`)
      .set('x-tenant-id', MONGO_TENANT_OID)
      .expect(200);
    expect(RankedLeaderboardSchema.safeParse(oidRes.body).success).toBe(true);
    expect(oidRes.body.tenant_id).toBe(MONGO_TENANT_OID);

    // Valid JWT tenantId claim (without header) -> 200 live leaderboard
    const jwtTenantRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${signDev04Jwt('HR_MANAGER', { tenantId: MONGO_TENANT_OID })}`)
      .expect(200);
    expect(RankedLeaderboardSchema.safeParse(jwtTenantRes.body).success).toBe(true);
    expect(jwtTenantRes.body.tenant_id).toBe(MONGO_TENANT_OID);

    // Valid JWT companyId claim (without header) -> 200 live leaderboard
    const jwtCompanyRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set(
        'Authorization',
        `Bearer ${signDev04Jwt('HR_MANAGER', { companyId: 'tenant-acme-001' })}`,
      )
      .expect(200);
    expect(RankedLeaderboardSchema.safeParse(jwtCompanyRes.body).success).toBe(true);
    expect(jwtCompanyRes.body.tenant_id).toBe('tenant-acme-001');
  });

  it('enforces SRS §12.6 role denials across HR_MANAGER (HR), HIRING_MANAGER (HM), ADMIN (CA), INTERVIEWER (IN), and SUPER_ADMIN (SA)', async () => {
    const hrToken = signDev04Jwt('HR_MANAGER', { tenantId: 'tenant-acme-001' });
    const hmToken = signDev04Jwt('HIRING_MANAGER', { tenantId: 'tenant-acme-001' });
    const caToken = signDev04Jwt('ADMIN', { tenantId: 'tenant-acme-001' });
    const inToken = signDev04Jwt('INTERVIEWER', { tenantId: 'tenant-acme-001' });
    const saToken = signDev04Jwt('SUPER_ADMIN', { tenantId: 'tenant-acme-001' });

    // Seed one evaluation & stage context so authorized roles hit live 200/201/202 handlers
    evaluationsService.getContextStore().setStageContext({
      application_id: 'app-c-1042',
      tenant_id: 'tenant-acme-001',
      job_id: 'job-bi-001',
      candidate_id: 'cand-c-1042',
      candidate_display_name: 'Nimali Perera',
      current_stage: 'SHORTLISTED',
      stage_entered_at: '2026-12-29T08:00:00Z',
      assigned_recruiter_ids: ['user-hr_manager'],
      assigned_hiring_manager_ids: ['user-hiring_manager'],
      assigned_interviewer_ids: ['user-interviewer'],
      is_terminal_stage: false,
      locked_at: null,
    });
    await evaluationsService.ingestInternalEvaluationResult(
      InternalEvaluationResultBodySchema.parse(VALID_INTERNAL_CALLBACK_BODY),
    );

    const evalId = 'eval-app-c-1042-v1';

    // INTERVIEWER (IN): allowed on scorecard (200); denied (403) on rankings, override, history, rescore, assessment-summary, questions PATCH
    await request(app)
      .get(`/api/evaluations/${evalId}`)
      .set('Authorization', `Bearer ${inToken}`)
      .expect(200);
    for (const denied of [
      { method: 'get' as const, path: '/api/jobs/job-bi-001/rankings' },
      {
        method: 'post' as const,
        path: `/api/evaluations/${evalId}/override`,
        body: { override_rating: 'HOLD', reason_code: 'SCREENING_CALL_CLARIFICATION' },
      },
      { method: 'get' as const, path: `/api/evaluations/${evalId}/history` },
      { method: 'post' as const, path: '/api/jobs/job-bi-001/rankings/rescore', body: {} },
      { method: 'get' as const, path: '/api/applications/app-c-1042/assessment-summary' },
      {
        method: 'patch' as const,
        path: `/api/evaluations/${evalId}/questions/q-c-1042-1`,
        body: { status: 'ADOPTED' },
      },
    ]) {
      const req = request(app)[denied.method](denied.path).set('Authorization', `Bearer ${inToken}`);
      if (denied.body) req.send(denied.body);
      await req.expect(403);
    }

    // SUPER_ADMIN (SA): allowed audit-only on scorecard & history (200); denied (403) on rankings, override, questions PATCH, rescore, assessment-summary
    const saScorecardRes = await request(app)
      .get(`/api/evaluations/${evalId}`)
      .set('Authorization', `Bearer ${saToken}`)
      .expect(200);
    expect(saScorecardRes.body.suggested_questions_json).toEqual([]);
    await request(app)
      .get(`/api/evaluations/${evalId}/history`)
      .set('Authorization', `Bearer ${saToken}`)
      .expect(200);
    for (const denied of [
      { method: 'get' as const, path: '/api/jobs/job-bi-001/rankings' },
      {
        method: 'post' as const,
        path: `/api/evaluations/${evalId}/override`,
        body: { override_rating: 'HOLD', reason_code: 'OCR_OR_PARSING_DEFECT' },
      },
      {
        method: 'patch' as const,
        path: `/api/evaluations/${evalId}/questions/q-c-1042-1`,
        body: { status: 'DISMISSED' },
      },
      { method: 'post' as const, path: '/api/jobs/job-bi-001/rankings/rescore', body: {} },
      { method: 'get' as const, path: '/api/applications/app-c-1042/assessment-summary' },
    ]) {
      const req = request(app)[denied.method](denied.path).set('Authorization', `Bearer ${saToken}`);
      if (denied.body) req.send(denied.body);
      await req.expect(403);
    }

    // HIRING_MANAGER (HM) & ADMIN (CA) denied on /rescore (403); HR_MANAGER (HR) allowed (202)
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hmToken}`)
      .send({ reason: 'HM rescore attempt' })
      .expect(403);
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${caToken}`)
      .send({ reason: 'CA rescore attempt' })
      .expect(403);
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ reason: 'HR authorized rescore' })
      .expect(202);

    // ADMIN (CA) allowed on leaderboard (200), override (201); denied on questions PATCH & assessment-summary (403)
    await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${caToken}`)
      .expect(200);
    await request(app)
      .post(`/api/evaluations/${evalId}/override`)
      .set('Authorization', `Bearer ${caToken}`)
      .send({ override_rating: 'GOOD_FIT', reason_code: 'INTERNAL_REFERRAL_CONTEXT' })
      .expect(201);
    await request(app)
      .patch(`/api/evaluations/${evalId}/questions/q-c-1042-1`)
      .set('Authorization', `Bearer ${caToken}`)
      .send({ status: 'ADOPTED' })
      .expect(403);
    await request(app)
      .get('/api/applications/app-c-1042/assessment-summary')
      .set('Authorization', `Bearer ${caToken}`)
      .expect(403);
  });

  it('returns Zod 400 VALIDATION_ERROR on malformed query/body payloads AFTER passing auth + RBAC + tenant', async () => {
    const hrToken = signDev04Jwt('HR_MANAGER', { tenantId: 'tenant-acme-001' });

    const badQueryRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings?pageSize=999&lowConfidenceOnly=maybe')
      .set('Authorization', `Bearer ${hrToken}`)
      .expect(400);
    expect(ApiErrorResponseSchema.safeParse(badQueryRes.body).success).toBe(true);
    expect(badQueryRes.body.error.code).toBe('VALIDATION_ERROR');

    const badOverrideRes = await request(app)
      .post('/api/evaluations/eval-c-1042-v1/override')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ override_rating: 'HOLD', reason_code: 'OTHER_DOCUMENTED_RATIONALE' })
      .expect(400);
    expect(badOverrideRes.body.error.code).toBe('VALIDATION_ERROR');

    const badQuestionRes = await request(app)
      .patch('/api/evaluations/eval-c-1042-v1/questions/q-1')
      .set('Authorization', `Bearer ${hrToken}`)
      .send({ status: 'EDITED' })
      .expect(400);
    expect(badQuestionRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('preserves route precedence (/api/jobs/:id/rankings uses DEV-04 JWT, NOT DEV-11 tempDevAuth) and non-regression on /api/health & /api/users/roles', async () => {
    // DEV-16 rankings rejects unauthenticated calls with 401 SRS envelope (not hijacked by DEV-11 tempDevAuth)
    const rankingsUnauth = await request(app).get('/api/jobs/job-bi-001/rankings').expect(401);
    expect(ApiErrorResponseSchema.safeParse(rankingsUnauth.body).success).toBe(true);

    // /api/health remains 200
    const healthRes = await request(app).get('/api/health').expect(200);
    expect(healthRes.body).toEqual({ status: 'ok', service: 'recruitiq-backend' });

    // DEV-04 /api/users/roles remains 200 and unbroken
    const rolesRes = await request(app).get('/api/users/roles').expect(200);
    expect(rolesRes.status).toBe(200);
  });

  it('enforces HS256 ServiceJWT on POST /internal/v1/evaluations/result and proves bi-directional Node <-> Python JWT parity', async () => {
    const pythonBin = resolvePythonExecutable();

    // 1. Unauthenticated -> 401
    const unauthRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .send(VALID_INTERNAL_CALLBACK_BODY)
      .expect(401);
    expect(unauthRes.body.error.code).toBe('SERVICE_UNAUTHORIZED');

    // 2. Human DEV-04 JWT -> 401
    const humanRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${signDev04Jwt('HR_MANAGER')}`)
      .send(VALID_INTERNAL_CALLBACK_BODY)
      .expect(401);
    expect(humanRes.body.error.code).toBe('INVALID_SERVICE_TOKEN');

    // 3. Wrong-issuer Node ServiceJWT (recruitiq-backend instead of recruitiq-ai-service) -> 401
    const wrongDirectionJwt = mintServiceJwt({
      sub: 'recruitiq-express-api',
      iss: 'recruitiq-backend',
      aud: 'recruitiq-ai-service',
    });
    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${wrongDirectionJwt}`)
      .send(VALID_INTERNAL_CALLBACK_BODY)
      .expect(401);

    // 4. Node mintServiceJwt() -> Python decode_and_verify_service_jwt() accepts it cleanly
    const pyVerifiedRaw = execFileSync(
      pythonBin,
      [
        '-c',
        'import json, sys; from app.modules.candidate_ranking.auth import decode_and_verify_service_jwt; p = decode_and_verify_service_jwt(sys.argv[1]); print(json.dumps(p.model_dump()))',
        wrongDirectionJwt,
      ],
      { cwd: AI_SERVICE_DIR, encoding: 'utf-8', stdio: 'pipe' },
    ).trim();
    const pyPrincipal = JSON.parse(pyVerifiedRaw) as {
      sub: string;
      iss: string;
      aud: string;
      token_type: string;
    };
    expect(pyPrincipal).toMatchObject({
      sub: 'recruitiq-express-api',
      iss: 'recruitiq-backend',
      aud: 'recruitiq-ai-service',
      token_type: 'service',
    });

    // 5. Python mint_service_jwt() -> Express POST /internal/v1/evaluations/result accepts it (400 on empty body, 201 on valid body)
    const pyMintedJwt = execFileSync(
      pythonBin,
      ['-c', 'from app.modules.candidate_ranking.auth import mint_service_jwt; print(mint_service_jwt())'],
      { cwd: AI_SERVICE_DIR, encoding: 'utf-8', stdio: 'pipe' },
    ).trim();

    await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${pyMintedJwt}`)
      .send({})
      .expect(400);

    const validCallbackRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${pyMintedJwt}`)
      .send(VALID_INTERNAL_CALLBACK_BODY)
      .expect(201);
    expect(InternalEvaluationResultAckSchema.safeParse(validCallbackRes.body).success).toBe(true);
    expect(validCallbackRes.body.accepted).toBe(true);
    expect(validCallbackRes.body.deduplicated).toBe(false);
    expect(validCallbackRes.body.evaluation_id).toBe('eval-app-c-1042-v1');
  });
});
