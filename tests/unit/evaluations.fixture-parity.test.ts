import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../src/app';
import { mintServiceJwt } from '../../src/modules/evaluations/evaluations.auth';
import { evaluationsService } from '../../src/modules/evaluations/evaluations.service';
import {
  canPerformEvaluationAction,
  deriveRoleCapabilities,
  EVALUATION_RBAC_MATRIX,
  mapUserRoleToActorRole,
} from '../../src/modules/evaluations/evaluations.rbac';
import {
  ACTOR_ROLES,
  ApiErrorResponseSchema,
  ApplicationStageContextSchema,
  CandidateEvaluationSchema as ZodCandidateEvaluationSchema,
  CONFIDENCE_BANDS,
  Dev16DomainEventSchema,
  DIMENSION_KEYS,
  ENGINE_MODES,
  EVALUATION_STATUSES,
  EvaluationLowConfidenceEventSchema,
  EvaluationOverrideSchema as ZodEvaluationOverrideSchema,
  EVIDENCE_MATCH_TYPES,
  EVIDENCE_STATUSES,
  GAP_SEVERITY_TIERS,
  GAP_STATUSES,
  InternalEvaluationResultAckSchema,
  InternalRankedLeaderboardSchema,
  InternalRankJobResponseSchema,
  MATCH_STATUSES,
  MATCH_TIERS,
  OVERRIDE_RATINGS,
  PanelScorecardSummarySchema,
  PROFICIENCY_LEVELS,
  QUESTION_STATUSES,
  RAMP_UP_ESTIMATES,
  RankedCandidateSchema,
  RankedLeaderboardSchema,
  READINESS_TIERS,
  ReasonCodesResponseSchema,
  SCORE_SCALES,
  SemanticMatchResultSchema,
  SkillGapReportSchema,
  STANDARD_REASON_CODES,
  TenantPolicyConfigSchema,
} from '../../src/modules/evaluations/evaluations.validation';
import {
  assertCandidateEvaluationDeleteOrReplaceBlocked,
  assertEvaluationOverrideImmutable,
  CANDIDATE_EVALUATIONS_COLLECTION,
  CandidateEvaluationModel,
  CandidateEvaluationSchema as MongooseCandidateEvaluationSchema,
  EVALUATION_OVERRIDES_COLLECTION,
  EvaluationImmutabilityError,
  EvaluationOverrideModel,
  EvaluationOverrideSchema as MongooseEvaluationOverrideSchema,
  PERMITTED_EVALUATION_MUTABLE_FIELDS,
  validateCandidateEvaluationUpdate,
} from '../../src/modules/evaluations/evaluations.model';

interface ExportedCandidateBundle {
  application_id: string;
  candidate_id: string;
  job_id: string;
  tenant_id: string;
  scenario_tag: string | null;
  semantic_match: Record<string, unknown>;
  skill_gap: Record<string, unknown>;
  parsed_cv: Record<string, unknown>;
  stage_context: Record<string, unknown>;
  panel_scorecard: Record<string, unknown> | null;
  reference_evaluation: Record<string, unknown>;
}

interface ExportedFixturesPayload {
  seed: number;
  schema_version: string;
  counts: {
    jobs: number;
    candidates: number;
    scenarios: number;
  };
  scenario_index: Record<string, string>;
  tenant_policies: Record<string, Record<string, unknown>>;
  jobs: Record<string, Record<string, unknown>>;
  candidates: ExportedCandidateBundle[];
}

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const AI_SERVICE_DIR = path.join(BACKEND_ROOT, 'ai-service');
const EVAL_OPENAPI_PATH = path.join(BACKEND_ROOT, 'docs/api/dev16-evaluations-openapi.json');
const AI_OPENAPI_PATH = path.join(BACKEND_ROOT, 'docs/api/dev16-ai-openapi.json');
const MONGODB_DOC_PATH = path.join(BACKEND_ROOT, 'docs/database/dev16-mongodb-schema.md');
const OBSOLETE_PRISMA_PATH = path.join(BACKEND_ROOT, 'prisma/schema.dev16.draft.prisma');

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

describe('DEV-16 Cross-Language Python <-> TypeScript <-> MongoDB/Mongoose Parity', () => {
  let tempDir = '';
  let exportedPath = '';
  let fixtures: ExportedFixturesPayload;

  beforeAll(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev16-parity-'));
    exportedPath = path.join(tempDir, 'dev16_fixtures.json');

    const pythonBin = resolvePythonExecutable();
    execFileSync(
      pythonBin,
      [
        '-c',
        'import sys; from tests.fixtures.dataset import export_fixtures_json; export_fixtures_json(sys.argv[1])',
        exportedPath,
      ],
      {
        cwd: AI_SERVICE_DIR,
        encoding: 'utf-8',
        stdio: 'pipe',
      },
    );

    const rawJson = fs.readFileSync(exportedPath, 'utf-8');
    fixtures = JSON.parse(rawJson) as ExportedFixturesPayload;
  });

  afterAll(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('exports 3 jobs x 30 candidates = 90 candidates and all 15 mandatory scenarios', () => {
    expect(fixtures.counts.jobs).toBe(3);
    expect(fixtures.counts.candidates).toBe(90);
    expect(fixtures.counts.scenarios).toBe(15);
    expect(fixtures.candidates).toHaveLength(90);
    expect(Object.keys(fixtures.jobs).sort()).toEqual([
      'job-be-002',
      'job-bi-001',
      'job-hc-003',
    ]);
  });

  it('validates ALL 90 candidates and ALL TenantPolicyConfigs against strict Zod v4 schemas without coercion', () => {
    let panelValidatedCount = 0;
    let panelNullCount = 0;

    for (const bundle of fixtures.candidates) {
      const matchRes = SemanticMatchResultSchema.safeParse(bundle.semantic_match);
      expect(
        matchRes.success,
        `SemanticMatchResult failed for ${bundle.application_id}: ${
          matchRes.success ? '' : JSON.stringify(matchRes.error.issues)
        }`,
      ).toBe(true);

      const gapRes = SkillGapReportSchema.safeParse(bundle.skill_gap);
      expect(
        gapRes.success,
        `SkillGapReport failed for ${bundle.application_id}: ${
          gapRes.success ? '' : JSON.stringify(gapRes.error.issues)
        }`,
      ).toBe(true);

      const stageRes = ApplicationStageContextSchema.safeParse(bundle.stage_context);
      expect(
        stageRes.success,
        `ApplicationStageContext failed for ${bundle.application_id}: ${
          stageRes.success ? '' : JSON.stringify(stageRes.error.issues)
        }`,
      ).toBe(true);

      if (bundle.panel_scorecard !== null) {
        panelValidatedCount += 1;
        const panelRes = PanelScorecardSummarySchema.safeParse(bundle.panel_scorecard);
        expect(
          panelRes.success,
          `PanelScorecardSummary failed for ${bundle.application_id}: ${
            panelRes.success ? '' : JSON.stringify(panelRes.error.issues)
          }`,
        ).toBe(true);
      } else {
        panelNullCount += 1;
      }

      const evalRes = ZodCandidateEvaluationSchema.safeParse(bundle.reference_evaluation);
      expect(
        evalRes.success,
        `CandidateEvaluation failed for ${bundle.application_id}: ${
          evalRes.success ? '' : JSON.stringify(evalRes.error.issues)
        }`,
      ).toBe(true);

      if (evalRes.success) {
        // Verify numeric tiebreak keys serialized as JSON numbers (not numeric strings)
        const tieKeys = evalRes.data.rank_components_json.tiebreak_keys;
        expect(tieKeys.length).toBeGreaterThanOrEqual(5);
        for (let i = 0; i < tieKeys.length - 1; i += 1) {
          expect(typeof tieKeys[i]).toBe('number');
        }
        expect(typeof tieKeys[tieKeys.length - 1]).toBe('string');
      }
    }

    expect(panelValidatedCount).toBeGreaterThan(0);
    expect(panelNullCount).toBeGreaterThan(0);

    const policyEntries = Object.entries(fixtures.tenant_policies);
    expect(policyEntries.length).toBeGreaterThanOrEqual(3);
    for (const [tenantId, policy] of policyEntries) {
      const policyRes = TenantPolicyConfigSchema.safeParse(policy);
      expect(
        policyRes.success,
        `TenantPolicyConfig failed for ${tenantId}: ${
          policyRes.success ? '' : JSON.stringify(policyRes.error.issues)
        }`,
      ).toBe(true);
    }
  });

  it('validates ALL 90 Python CandidateEvaluation payloads against Mongoose 9 CandidateEvaluationModel', async () => {
    expect(CandidateEvaluationModel.collection.name).toBe(CANDIDATE_EVALUATIONS_COLLECTION);
    expect(EvaluationOverrideModel.collection.name).toBe(EVALUATION_OVERRIDES_COLLECTION);

    for (const bundle of fixtures.candidates) {
      const doc = new CandidateEvaluationModel(bundle.reference_evaluation);
      await expect(
        doc.validate(),
        `Mongoose CandidateEvaluationModel failed for ${bundle.application_id}`,
      ).resolves.toBeUndefined();
      expect(doc.created_at).toBeInstanceOf(Date);
      if (bundle.application_id === 'app-c-1042') {
        expect(doc.composite_compatibility_score).toBe(84.6);
      }
    }

    // Verify strict: 'throw' blocks accidental PII persistence (candidate_display_name & email)
    const c1042 = fixtures.candidates.find((c) => c.application_id === 'app-c-1042')!;
    expect(
      () =>
        new CandidateEvaluationModel({
          ...c1042.reference_evaluation,
          candidate_display_name: 'Nimali Perera',
        }),
    ).toThrow();
    expect(
      () =>
        new CandidateEvaluationModel({
          ...c1042.reference_evaluation,
          email: 'leak@example.com',
        }),
    ).toThrow();

    // Verify EvaluationOverrideModel accepts MongoDB 24-hex ObjectId strings, UUIDs, and deterministic IDs
    const validOverrideDoc = new EvaluationOverrideModel({
      override_id: '507f1f77bcf86cd799439011',
      evaluation_id: 'eval-app-c-1042-v1',
      tenant_id: 'tenant-acme-001',
      override_rating: 'STRONG_FIT',
      reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI',
      commentary: 'Strong retail BI ownership confirmed during screening call.',
      overridden_by: '507f1f77bcf86cd799439012',
      actor_role: 'RECRUITER',
      overridden_at: '2026-12-29T10:15:00Z',
      audit_log_id: '507f1f77bcf86cd799439013',
    });
    await expect(validOverrideDoc.validate()).resolves.toBeUndefined();
    expect(validOverrideDoc.overridden_at).toBeInstanceOf(Date);

    // Reject unknown PII field on EvaluationOverrideModel
    expect(
      () =>
        new EvaluationOverrideModel({
          override_id: 'ovr-pii-test',
          evaluation_id: 'eval-app-c-1042-v1',
          tenant_id: 'tenant-acme-001',
          override_rating: 'HOLD',
          reason_code: 'SCREENING_CALL_CLARIFICATION',
          commentary: null,
          overridden_by: 'rec-acme-01',
          actor_role: 'RECRUITER',
          overridden_at: '2026-12-29T10:15:00Z',
          audit_log_id: 'audit-001',
          email: 'leak@example.com',
        }),
    ).toThrow();
  });

  it('enforces Mongoose 9 compound indexes and BR-016 / SRS §12.7 immutability rules', () => {
    // 7 indexes on candidate_evaluations (6 Phase-1 + Phase-5 job/version desc index)
    const evalIndexes = MongooseCandidateEvaluationSchema.indexes();
    expect(evalIndexes).toHaveLength(7);
    const evalIndexSpecs = evalIndexes.map(([spec, opts]) => ({
      spec,
      unique: Boolean(opts.unique),
    }));
    expect(evalIndexSpecs).toEqual(
      expect.arrayContaining([
        { spec: { evaluation_id: 1 }, unique: true },
        { spec: { idempotency_key: 1 }, unique: true },
        { spec: { tenant_id: 1, application_id: 1, evaluation_version: -1 }, unique: true },
        { spec: { tenant_id: 1, job_id: 1, evaluation_version: -1 }, unique: false },
        { spec: { tenant_id: 1, status: 1 }, unique: false },
        {
          spec: { tenant_id: 1, match_tier: 1, composite_compatibility_score: -1 },
          unique: false,
        },
        { spec: { tenant_id: 1, low_confidence_alert_flag: 1 }, unique: false },
      ]),
    );

    // 3 indexes on evaluation_overrides
    const overrideIndexes = MongooseEvaluationOverrideSchema.indexes();
    expect(overrideIndexes).toHaveLength(3);
    const overrideIndexSpecs = overrideIndexes.map(([spec, opts]) => ({
      spec,
      unique: Boolean(opts.unique),
    }));
    expect(overrideIndexSpecs).toEqual(
      expect.arrayContaining([
        { spec: { override_id: 1 }, unique: true },
        { spec: { tenant_id: 1, evaluation_id: 1, overridden_at: -1 }, unique: false },
        { spec: { tenant_id: 1, overridden_by: 1 }, unique: false },
      ]),
    );

    // Permitted lifecycle updates on candidate_evaluations
    expect(PERMITTED_EVALUATION_MUTABLE_FIELDS).toEqual([
      'status',
      'human_override_flag',
      'suggested_questions_json',
      'locked_at',
    ]);
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { status: 'OUTDATED_BENCHMARK' } }),
    ).not.toThrow();
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { human_override_flag: true } }),
    ).not.toThrow();
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { locked_at: new Date('2026-12-29T11:00:00Z') } }),
    ).not.toThrow();
    expect(() =>
      validateCandidateEvaluationUpdate({
        $set: { 'suggested_questions_json.0.status': 'ADOPTED' },
      }),
    ).not.toThrow();

    // Blocked immutable mutations on candidate_evaluations
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { composite_compatibility_score: 99.0 } }),
    ).toThrow(EvaluationImmutabilityError);
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { status: 'COMPLETED' } }),
    ).toThrow(EvaluationImmutabilityError);
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { human_override_flag: false } }),
    ).toThrow(EvaluationImmutabilityError);
    expect(() =>
      validateCandidateEvaluationUpdate({ $set: { locked_at: null } }),
    ).toThrow(EvaluationImmutabilityError);
    expect(() =>
      validateCandidateEvaluationUpdate({ $unset: { executive_summary: '' } }),
    ).toThrow(EvaluationImmutabilityError);
    expect(() =>
      assertCandidateEvaluationDeleteOrReplaceBlocked('deleteOne'),
    ).toThrow(EvaluationImmutabilityError);

    // Blocked mutations on add-only evaluation_overrides
    expect(() => assertEvaluationOverrideImmutable('updateOne')).toThrow(
      EvaluationImmutabilityError,
    );
    expect(() => assertEvaluationOverrideImmutable('deleteMany')).toThrow(
      EvaluationImmutabilityError,
    );
  });

  it('preserves Candidate #C-1042 exact SRS 84.6 composite & weighted pillar sum after Zod validation', () => {
    const c1042AppId = fixtures.scenario_index['c_1042'];
    expect(c1042AppId).toBe('app-c-1042');

    const bundle = fixtures.candidates.find((c) => c.application_id === c1042AppId);
    expect(bundle).toBeDefined();

    const match = SemanticMatchResultSchema.parse(bundle!.semantic_match);
    const gap = SkillGapReportSchema.parse(bundle!.skill_gap);
    const evaluation = ZodCandidateEvaluationSchema.parse(bundle!.reference_evaluation);

    const skillsContrib = (match.score_skills * match.applied_weights_json.skills) / 100;
    const expContrib = (match.score_exp * match.applied_weights_json.experience) / 100;
    const domainContrib = (match.score_domain * match.applied_weights_json.domain) / 100;
    const eduContrib = (match.score_edu * match.applied_weights_json.education) / 100;
    const weightedSum = Number(
      (skillsContrib + expContrib + domainContrib + eduContrib).toFixed(2),
    );

    expect(skillsContrib).toBe(45);
    expect(expContrib).toBe(21.5);
    expect(domainContrib).toBe(9.6);
    expect(eduContrib).toBe(8.5);
    expect(weightedSum).toBe(84.6);
    expect(match.composite_score).toBe(84.6);
    expect(match.match_tier).toBe('STRONG_FIT');
    expect(match.confidence_score).toBe(0.92);

    expect(gap.readiness_index_score).toBe(78);
    expect(gap.readiness_tier).toBe('NEAR_READY_TRAINABLE');
    expect(gap.critical_cnt).toBe(0);
    expect(gap.moderate_cnt).toBe(1);
    expect(gap.minor_cnt).toBe(2);

    expect(evaluation.composite_compatibility_score).toBe(84.6);
    expect(evaluation.match_tier).toBe('STRONG_FIT');
    expect(evaluation.evaluation_confidence).toBe(0.92);
    expect(evaluation.dimension_scores_json).toHaveLength(6);
  });

  it('verifies twin_a/twin_b 0.00 delta and blind-mode zero PII leaks across job-hc-003', () => {
    const twinA = fixtures.candidates.find(
      (c) => c.application_id === fixtures.scenario_index['twin_a'],
    )!;
    const twinB = fixtures.candidates.find(
      (c) => c.application_id === fixtures.scenario_index['twin_b'],
    )!;
    const matchA = SemanticMatchResultSchema.parse(twinA.semantic_match);
    const matchB = SemanticMatchResultSchema.parse(twinB.semantic_match);
    expect(Math.abs(matchA.composite_score - matchB.composite_score)).toBe(0);

    const blindCandidates = fixtures.candidates.filter((c) => c.job_id === 'job-hc-003');
    expect(blindCandidates).toHaveLength(30);
    for (const bundle of blindCandidates) {
      const ev = ZodCandidateEvaluationSchema.parse(bundle.reference_evaluation);
      expect(ev.blind_mode_applied).toBe(true);
      expect(ev.candidate_display_name).toBeUndefined();
      const name = String(bundle.parsed_cv['candidate_name'] ?? '');
      if (name) {
        expect(JSON.stringify(ev).toLowerCase()).not.toContain(name.toLowerCase());
      }
    }
  });

  it('verifies OpenAPI 3.1.0 specs, Zod schemas, and Mongoose 9 models align 100% (no stale Prisma)', () => {
    expect(fs.existsSync(OBSOLETE_PRISMA_PATH)).toBe(false);
    expect(fs.existsSync(MONGODB_DOC_PATH)).toBe(true);

    const evalOpenApi = JSON.parse(fs.readFileSync(EVAL_OPENAPI_PATH, 'utf-8')) as {
      openapi: string;
      paths: Record<string, unknown>;
      components: {
        schemas: Record<
          string,
          { enum?: string[]; properties?: Record<string, { type?: string }> }
        >;
      };
    };
    const aiOpenApi = JSON.parse(fs.readFileSync(AI_OPENAPI_PATH, 'utf-8')) as {
      openapi: string;
      paths: Record<string, unknown>;
      components: {
        schemas: Record<
          string,
          { enum?: string[]; properties?: Record<string, { type?: string }> }
        >;
      };
    };

    expect(evalOpenApi.openapi).toBe('3.1.0');
    expect(aiOpenApi.openapi).toBe('3.1.0');

    // Verify AI OpenAPI response numeric fields emit JSON number (matching Express OpenAPI & Zod)
    expect(
      aiOpenApi.components.schemas['CandidateEvaluation']?.properties?.[
        'composite_compatibility_score'
      ]?.type,
    ).toBe('number');
    expect(
      aiOpenApi.components.schemas['CandidateEvaluation']?.properties?.[
        'evaluation_confidence'
      ]?.type,
    ).toBe('number');

    const tsEnums: Record<string, readonly string[]> = {
      MatchTier: MATCH_TIERS,
      MatchStatus: MATCH_STATUSES,
      EvaluationStatus: EVALUATION_STATUSES,
      EngineMode: ENGINE_MODES,
      EvidenceMatchType: EVIDENCE_MATCH_TYPES,
      ReadinessTier: READINESS_TIERS,
      GapStatus: GAP_STATUSES,
      GapSeverityTier: GAP_SEVERITY_TIERS,
      RampUpEstimate: RAMP_UP_ESTIMATES,
      ProficiencyLevel: PROFICIENCY_LEVELS,
      EvidenceStatus: EVIDENCE_STATUSES,
      ConfidenceBand: CONFIDENCE_BANDS,
      OverrideRating: OVERRIDE_RATINGS,
      QuestionStatus: QUESTION_STATUSES,
      DimensionKey: DIMENSION_KEYS,
      ScoreScale: SCORE_SCALES,
      ActorRole: ACTOR_ROLES,
    };

    for (const [enumName, expectedValues] of Object.entries(tsEnums)) {
      const evalEnum = evalOpenApi.components.schemas[enumName]?.enum;
      expect(
        evalEnum,
        `Missing/mismatched ${enumName} in dev16-evaluations-openapi.json`,
      ).toEqual([...expectedValues]);

      const aiEnum = aiOpenApi.components.schemas[enumName]?.enum;
      if (aiEnum !== undefined) {
        expect(aiEnum, `Mismatched ${enumName} in dev16-ai-openapi.json`).toEqual([
          ...expectedValues,
        ]);
      }
    }

    // Standard reason codes in evaluations.validation.ts stay non-empty UPPER_SNAKE_CASE
    expect(STANDARD_REASON_CODES).toHaveLength(9);
    expect(STANDARD_REASON_CODES).toContain('OTHER_DOCUMENTED_RATIONALE');

    // Mongoose 9 schema root fields match Zod CandidateEvaluationSchema & EvaluationOverrideSchema 100%
    const mongooseEvalRootPaths = new Set(
      Object.keys(MongooseCandidateEvaluationSchema.paths)
        .filter((p) => p !== '_id' && !p.includes('.'))
        .concat(['rank_components_json', 'risks_and_flags_json', 'comparative_delta_attributes']),
    );
    const zodEvalKeys = new Set(Object.keys(ZodCandidateEvaluationSchema.shape));
    for (const field of mongooseEvalRootPaths) {
      expect(
        zodEvalKeys.has(field),
        `Mongoose CandidateEvaluation.${field} missing from Zod CandidateEvaluationSchema`,
      ).toBe(true);
    }

    // Verify core Mongoose enum values match Zod constants
    const statusPath = MongooseCandidateEvaluationSchema.path('status') as {
      enumValues?: string[];
    };
    const tierPath = MongooseCandidateEvaluationSchema.path('match_tier') as {
      enumValues?: string[];
    };
    const bandPath = MongooseCandidateEvaluationSchema.path('confidence_band') as {
      enumValues?: string[];
    };
    const overrideRatingPath = MongooseEvaluationOverrideSchema.path('override_rating') as {
      enumValues?: string[];
    };
    const actorRolePath = MongooseEvaluationOverrideSchema.path('actor_role') as {
      enumValues?: string[];
    };

    expect(statusPath.enumValues).toEqual([...EVALUATION_STATUSES]);
    expect(tierPath.enumValues).toEqual([...MATCH_TIERS]);
    expect(bandPath.enumValues).toEqual([...CONFIDENCE_BANDS]);
    expect(overrideRatingPath.enumValues).toEqual([...OVERRIDE_RATINGS]);
    expect(actorRolePath.enumValues).toEqual([...ACTOR_ROLES]);

    const mongooseOverrideRootPaths = Object.keys(MongooseEvaluationOverrideSchema.paths).filter(
      (p) => p !== '_id',
    );
    const zodOverrideKeys = new Set(Object.keys(ZodEvaluationOverrideSchema.shape));
    expect(new Set(mongooseOverrideRootPaths)).toEqual(zodOverrideKeys);
  });

  it('verifies bi-directional Node <-> Python HS256 Service JWT interoperability', async () => {
    const pythonBin = resolvePythonExecutable();

    // 1. Node mints ServiceJWT -> Python verifies it cleanly
    const nodeToPythonToken = mintServiceJwt({
      sub: 'recruitiq-express-api',
      iss: 'recruitiq-backend',
      aud: 'recruitiq-ai-service',
    });
    const pyVerifyOut = execFileSync(
      pythonBin,
      [
        '-c',
        'import json, sys; from app.modules.candidate_ranking.auth import decode_and_verify_service_jwt; p = decode_and_verify_service_jwt(sys.argv[1]); print(json.dumps(p.model_dump()))',
        nodeToPythonToken,
      ],
      {
        cwd: AI_SERVICE_DIR,
        encoding: 'utf-8',
        stdio: 'pipe',
      },
    ).trim();
    const pyPrincipal = JSON.parse(pyVerifyOut) as {
      sub: string;
      iss: string;
      aud: string;
      token_type: string;
    };
    expect(pyPrincipal.sub).toBe('recruitiq-express-api');
    expect(pyPrincipal.iss).toBe('recruitiq-backend');
    expect(pyPrincipal.aud).toBe('recruitiq-ai-service');
    expect(pyPrincipal.token_type).toBe('service');

    // 2. Python mints ServiceJWT -> Express POST /internal/v1/evaluations/result accepts it
    const pythonToNodeToken = execFileSync(
      pythonBin,
      [
        '-c',
        'from app.modules.candidate_ranking.auth import mint_service_jwt; print(mint_service_jwt())',
      ],
      {
        cwd: AI_SERVICE_DIR,
        encoding: 'utf-8',
        stdio: 'pipe',
      },
    ).trim();

    const c1042 = fixtures.candidates.find((c) => c.application_id === 'app-c-1042')!;
    const validCallbackPayload = {
      correlation_id: 'corr-interop-001',
      job_id: 'job-bi-001',
      trigger: 'INITIAL_EVALUATION',
      evaluation: c1042.reference_evaluation,
      produced_at: '2026-12-29T10:30:00Z',
    };

    // Missing token -> 401 SRS envelope
    const noTokenRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .send(validCallbackPayload)
      .expect(401);
    expect(ApiErrorResponseSchema.safeParse(noTokenRes.body).success).toBe(true);
    expect(noTokenRes.body.error.code).toBe('SERVICE_UNAUTHORIZED');

    // Human DEV-04 user JWT rejected on internal route -> 401
    const dev04Secret = process.env.JWT_SECRET || 'recruitiq-dev-access-secret';
    const humanJwt = jwt.sign(
      { sub: 'user-hr-1', email: 'hr@acme.test', role: 'HR_MANAGER' },
      dev04Secret,
      { expiresIn: '15m' },
    );
    const humanRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${humanJwt}`)
      .send(validCallbackPayload)
      .expect(401);
    expect(ApiErrorResponseSchema.safeParse(humanRes.body).success).toBe(true);
    expect(humanRes.body.error.code).toBe('INVALID_SERVICE_TOKEN');

    // Valid Python-minted ServiceJWT passes Express auth + Zod validation -> 201 live ingestion
    evaluationsService.resetInMemoryState();
    const okRes = await request(app)
      .post('/internal/v1/evaluations/result')
      .set('Authorization', `Bearer ${pythonToNodeToken}`)
      .send(validCallbackPayload)
      .expect(201);
    const ackParsed = InternalEvaluationResultAckSchema.safeParse(okRes.body);
    expect(ackParsed.success).toBe(true);
    expect(okRes.body.accepted).toBe(true);
    expect(okRes.body.deduplicated).toBe(false);
    expect(okRes.body.evaluation_id).toBe(c1042.reference_evaluation.evaluation_id);
  });

  it('enforces DEV-04 JWT auth, SRS §12.6 RBAC matrix, tenant context, and route mounting across Express endpoints', async () => {
    evaluationsService.resetInMemoryState();
    const c1042 = fixtures.candidates.find((c) => c.application_id === 'app-c-1042')!;
    const evalId = String(c1042.reference_evaluation.evaluation_id);
    const firstQuestionId = String(
      (
        c1042.reference_evaluation.suggested_questions_json as Array<{ id: string }>
      )[0].id,
    );

    const parsedEval = ZodCandidateEvaluationSchema.parse(c1042.reference_evaluation);
    const parsedStage = ApplicationStageContextSchema.parse({
      ...c1042.stage_context,
      assigned_recruiter_ids: ['user-hr_manager'],
      assigned_hiring_manager_ids: ['user-hiring_manager'],
      assigned_interviewer_ids: ['user-interviewer'],
    });
    const parsedPolicy = TenantPolicyConfigSchema.parse({
      ...fixtures.tenant_policies['tenant-acme-001'],
      hiring_manager_override_allowed: true,
    });
    evaluationsService.getContextStore().setTenantPolicy(parsedPolicy);
    evaluationsService.getContextStore().setStageContext(parsedStage);
    evaluationsService
      .getContextStore()
      .setSemanticMatch(SemanticMatchResultSchema.parse(c1042.semantic_match));
    evaluationsService
      .getContextStore()
      .setSkillGapReport(SkillGapReportSchema.parse(c1042.skill_gap));
    if (c1042.panel_scorecard) {
      evaluationsService
        .getContextStore()
        .setPanelScorecard(PanelScorecardSummarySchema.parse(c1042.panel_scorecard));
    }
    await evaluationsService.ingestInternalEvaluationResult({
      correlation_id: 'corr-parity-seed-001',
      job_id: 'job-bi-001',
      trigger: 'INITIAL_EVALUATION',
      evaluation: parsedEval,
      produced_at: '2026-12-29T10:30:00Z',
    });

    const dev04Secret = process.env.JWT_SECRET || 'recruitiq-dev-access-secret';
    const signUserToken = (role: string, extra: Record<string, unknown> = {}) =>
      jwt.sign(
        {
          sub: `user-${role.toLowerCase()}`,
          email: `${role.toLowerCase()}@acme.test`,
          role,
          ...extra,
        },
        dev04Secret,
        { expiresIn: '15m' },
      );

    // Role mapping checks (fail closed on unknown)
    expect(mapUserRoleToActorRole('JOB_SEEKER')).toBe('CANDIDATE');
    expect(mapUserRoleToActorRole('HR_MANAGER')).toBe('RECRUITER');
    expect(mapUserRoleToActorRole('HIRING_MANAGER')).toBe('HIRING_MANAGER');
    expect(mapUserRoleToActorRole('INTERVIEWER')).toBe('INTERVIEWER');
    expect(mapUserRoleToActorRole('ADMIN')).toBe('COMPANY_ADMIN');
    expect(mapUserRoleToActorRole('SUPER_ADMIN')).toBe('SUPER_ADMIN');
    expect(mapUserRoleToActorRole('UNKNOWN_ROLE')).toBeNull();

    // Unit RBAC checks: assignment, cross-tenant, locked override, blind-mode stage gate
    const stageCtx = {
      tenant_id: 'tenant-acme-001',
      assigned_recruiter_ids: ['rec-1'],
      assigned_hiring_manager_ids: ['hm-1'],
      assigned_interviewer_ids: ['int-1'],
    };
    expect(
      canPerformEvaluationAction(
        { userId: 'hm-1', actorRole: 'HIRING_MANAGER', tenantId: 'tenant-acme-001' },
        'SUBMIT_OVERRIDE',
        { stageContext: stageCtx, hiringManagerOverrideAllowed: true, isLocked: false },
      ),
    ).toBe(true);
    expect(
      canPerformEvaluationAction(
        { userId: 'hm-1', actorRole: 'HIRING_MANAGER', tenantId: 'tenant-acme-001' },
        'SUBMIT_OVERRIDE',
        { stageContext: stageCtx, hiringManagerOverrideAllowed: false, isLocked: false },
      ),
    ).toBe(false);
    expect(
      canPerformEvaluationAction(
        { userId: 'hm-1', actorRole: 'HIRING_MANAGER', tenantId: 'tenant-acme-001' },
        'SUBMIT_OVERRIDE',
        { stageContext: stageCtx, hiringManagerOverrideAllowed: true, isLocked: true },
      ),
    ).toBe(false);
    expect(
      canPerformEvaluationAction(
        { userId: 'hm-other', actorRole: 'HIRING_MANAGER', tenantId: 'tenant-acme-001' },
        'VIEW_SCORECARD',
        { stageContext: stageCtx },
      ),
    ).toBe(false);
    expect(
      canPerformEvaluationAction(
        { userId: 'rec-1', actorRole: 'RECRUITER', tenantId: 'tenant-other-999' },
        'VIEW_SCORECARD',
        { stageContext: stageCtx },
      ),
    ).toBe(false);
    expect(EVALUATION_RBAC_MATRIX.SUPER_ADMIN.VIEW_QUESTIONS).toBe('DENIED');
    expect(deriveRoleCapabilities('SUPER_ADMIN').is_audit_only).toBe(true);
    expect(deriveRoleCapabilities('SUPER_ADMIN').can_view_questions).toBe(false);
    expect(deriveRoleCapabilities('SUPER_ADMIN').can_override).toBe(false);

    // 1. Live GET /api/evaluations/meta/reason-codes (401 unauth, 403 JOB_SEEKER, 200 all 5 staff roles without tenant header)
    await request(app).get('/api/evaluations/meta/reason-codes').expect(401);
    await request(app)
      .get('/api/evaluations/meta/reason-codes')
      .set('Authorization', `Bearer ${signUserToken('JOB_SEEKER')}`)
      .expect(403);

    for (const staffRole of ['HR_MANAGER', 'HIRING_MANAGER', 'ADMIN', 'INTERVIEWER', 'SUPER_ADMIN']) {
      const res = await request(app)
        .get('/api/evaluations/meta/reason-codes')
        .set('Authorization', `Bearer ${signUserToken(staffRole)}`)
        .expect(200);
      const parsed = ReasonCodesResponseSchema.safeParse(res.body);
      expect(parsed.success, `ReasonCodesResponse invalid for ${staffRole}`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.items).toHaveLength(9);
      }
    }

    // 2. Tenant context gate + route mounting ahead of DEV-11 /jobs
    const hrTokenNoTenant = signUserToken('HR_MANAGER');
    // Unauthenticated /api/jobs/job-bi-001/rankings must fail 401 (proving DEV-11 tempDevAuth did NOT hijack it)
    await request(app).get('/api/jobs/job-bi-001/rankings').expect(401);

    const missingTenantRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .expect(403);
    expect(missingTenantRes.body.error.code).toBe('TENANT_CONTEXT_REQUIRED');

    const badTenantHeaderRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .set('x-tenant-id', 'invalid tenant id!')
      .expect(400);
    expect(badTenantHeaderRes.body.error.code).toBe('INVALID_TENANT_HEADER');

    // Valid x-tenant-id header -> passes auth + RBAC + tenant + Zod -> 200 live leaderboard
    const headerRankRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings?lowConfidenceOnly=false&page=1&pageSize=25')
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .set('x-tenant-id', 'tenant-acme-001')
      .expect(200);
    expect(RankedLeaderboardSchema.safeParse(headerRankRes.body).success).toBe(true);

    // Valid tenantId JWT claim (no x-tenant-id header) -> 200 live leaderboard
    const jwtRankRes = await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${signUserToken('HR_MANAGER', { tenantId: 'tenant-acme-001' })}`)
      .expect(200);
    expect(RankedLeaderboardSchema.safeParse(jwtRankRes.body).success).toBe(true);

    // 3. Role matrix enforcement across key endpoints
    const tenantHeaders = { 'x-tenant-id': 'tenant-acme-001' };

    // INTERVIEWER: scorecard 200, leaderboard 403, history 403
    const intTok = signUserToken('INTERVIEWER');
    await request(app)
      .get(`/api/evaluations/${evalId}`)
      .set('Authorization', `Bearer ${intTok}`)
      .set(tenantHeaders)
      .expect(200);
    await request(app)
      .get('/api/jobs/job-bi-001/rankings')
      .set('Authorization', `Bearer ${intTok}`)
      .set(tenantHeaders)
      .expect(403);
    await request(app)
      .get(`/api/evaluations/${evalId}/history`)
      .set('Authorization', `Bearer ${intTok}`)
      .set(tenantHeaders)
      .expect(403);

    // HIRING_MANAGER: override 201, questions PATCH 200, assessment-summary 200, rescore 403
    const hmTok = signUserToken('HIRING_MANAGER');
    await request(app)
      .post(`/api/evaluations/${evalId}/override`)
      .set('Authorization', `Bearer ${hmTok}`)
      .set(tenantHeaders)
      .send({ override_rating: 'STRONG_FIT', reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI' })
      .expect(201);
    await request(app)
      .patch(`/api/evaluations/${evalId}/questions/${firstQuestionId}`)
      .set('Authorization', `Bearer ${hmTok}`)
      .set(tenantHeaders)
      .send({ status: 'ADOPTED' })
      .expect(200);
    await request(app)
      .get('/api/applications/app-c-1042/assessment-summary')
      .set('Authorization', `Bearer ${hmTok}`)
      .set(tenantHeaders)
      .expect(200);
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hmTok}`)
      .set(tenantHeaders)
      .send({ reason: 'Weight tweak' })
      .expect(403);

    // ADMIN (COMPANY_ADMIN): override 201, questions PATCH 403
    const adminTok = signUserToken('ADMIN');
    await request(app)
      .post(`/api/evaluations/${evalId}/override`)
      .set('Authorization', `Bearer ${adminTok}`)
      .set(tenantHeaders)
      .send({ override_rating: 'GOOD_FIT', reason_code: 'SCREENING_CALL_CLARIFICATION' })
      .expect(201);
    await request(app)
      .patch(`/api/evaluations/${evalId}/questions/${firstQuestionId}`)
      .set('Authorization', `Bearer ${adminTok}`)
      .set(tenantHeaders)
      .send({ status: 'ADOPTED' })
      .expect(403);

    // SUPER_ADMIN: scorecard & history 200 (audit-only); override 403
    const saTok = signUserToken('SUPER_ADMIN');
    await request(app)
      .get(`/api/evaluations/${evalId}/history`)
      .set('Authorization', `Bearer ${saTok}`)
      .set(tenantHeaders)
      .expect(200);
    await request(app)
      .post(`/api/evaluations/${evalId}/override`)
      .set('Authorization', `Bearer ${saTok}`)
      .set(tenantHeaders)
      .send({ override_rating: 'HOLD', reason_code: 'OCR_OR_PARSING_DEFECT' })
      .expect(403);

    // HR_MANAGER (RECRUITER): rescore 202 + Zod 400 validation enforcement
    await request(app)
      .post('/api/jobs/job-bi-001/rankings/rescore')
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .set(tenantHeaders)
      .send({ reason: 'Updated requisition weights' })
      .expect(202);

    const badOverrideRes = await request(app)
      .post(`/api/evaluations/${evalId}/override`)
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .set(tenantHeaders)
      .send({ override_rating: 'HOLD', reason_code: 'OTHER_DOCUMENTED_RATIONALE' })
      .expect(400);
    expect(badOverrideRes.body.error.code).toBe('VALIDATION_ERROR');

    const badQuestionRes = await request(app)
      .patch(`/api/evaluations/${evalId}/questions/${firstQuestionId}`)
      .set('Authorization', `Bearer ${hrTokenNoTenant}`)
      .set(tenantHeaders)
      .send({ status: 'EDITED' })
      .expect(400);
    expect(badQuestionRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('validates live Python RankingService.rank_job_from_adapters JSON across all 3 jobs against Zod v4 InternalRankJobResponseSchema & public RankedLeaderboardSchema', () => {
    const pythonBin = resolvePythonExecutable();
    const rawJson = execFileSync(
      pythonBin,
      [
        '-c',
        [
          'import json',
          'from app.modules.candidate_ranking.adapters.mock import MockAdapterBundle',
          'from app.modules.candidate_ranking.service import RankingService',
          'bundle = MockAdapterBundle.from_default_fixtures()',
          'svc = RankingService()',
          'out = {',
          '  "job-bi-001": svc.rank_job_from_adapters("tenant-acme-001", "job-bi-001", bundle).model_dump(mode="json"),',
          '  "job-be-002": svc.rank_job_from_adapters("tenant-acme-001", "job-be-002", bundle).model_dump(mode="json"),',
          '  "job-hc-003": svc.rank_job_from_adapters("tenant-medcore-002", "job-hc-003", bundle).model_dump(mode="json"),',
          '}',
          'print(json.dumps(out))',
        ].join('\n'),
      ],
      { cwd: AI_SERVICE_DIR, encoding: 'utf-8', stdio: 'pipe' },
    );

    const liveResponses = JSON.parse(rawJson) as Record<string, Record<string, unknown>>;

    for (const [jobId, rawResponse] of Object.entries(liveResponses)) {
      const parsedResp = InternalRankJobResponseSchema.safeParse(rawResponse);
      expect(
        parsedResp.success,
        `InternalRankJobResponseSchema failed for ${jobId}: ${
          parsedResp.success ? '' : JSON.stringify(parsedResp.error.issues)
        }`,
      ).toBe(true);
      if (!parsedResp.success) continue;

      const parsedLb = InternalRankedLeaderboardSchema.safeParse(rawResponse['leaderboard']);
      expect(parsedLb.success).toBe(true);
      expect(parsedResp.data.reranker_applied).toBe(true);
      expect(parsedResp.data.leaderboard.total_candidates).toBe(30);
      expect(parsedResp.data.leaderboard.ranked_candidates).toHaveLength(30);

      for (const candidate of parsedResp.data.leaderboard.ranked_candidates) {
        expect(RankedCandidateSchema.safeParse(candidate).success).toBe(true);
      }

      // Verify clean projection into Express public paginated RankedLeaderboardSchema
      const publicProjection = RankedLeaderboardSchema.safeParse({
        job_id: parsedResp.data.leaderboard.job_id,
        tenant_id: parsedResp.data.leaderboard.tenant_id,
        requirement_version: parsedResp.data.leaderboard.requirement_version,
        scoring_policy_version: parsedResp.data.leaderboard.scoring_policy_version,
        reranker_version: parsedResp.data.leaderboard.reranker_version,
        tiebreak_version: parsedResp.data.leaderboard.tiebreak_version,
        blind_mode_applied: parsedResp.data.leaderboard.blind_mode_applied,
        unmask_stage: parsedResp.data.leaderboard.blind_mode_applied ? 'INTERVIEW' : null,
        advisory_disclaimer: 'Advisory AI ranking only — all hiring decisions remain human-led.',
        pagination: {
          page: 1,
          page_size: 25,
          total_items: parsedResp.data.leaderboard.total_candidates,
          total_pages: 2,
        },
        applied_filters: { sort: 'rank', order: 'asc' },
        items: parsedResp.data.leaderboard.ranked_candidates.slice(0, 25),
        computed_at: parsedResp.data.leaderboard.computed_at,
      });
      expect(
        publicProjection.success,
        `Public RankedLeaderboardSchema projection failed for ${jobId}: ${
          publicProjection.success ? '' : JSON.stringify(publicProjection.error.issues)
        }`,
      ).toBe(true);
    }

    // Verify exact Phase 2 ranking invariants across the JSON wire
    const bi = InternalRankJobResponseSchema.parse(liveResponses['job-bi-001']);
    const c1042 = bi.leaderboard.ranked_candidates.find((c) => c.application_id === 'app-c-1042')!;
    expect(c1042.match_tier).toBe('STRONG_FIT');
    expect(c1042.rank_components_json?.semantic_composite_score).toBe(84.6);
    expect(c1042.rank_components_json?.penalty_cap_applied).toBe(false);

    const mmc = bi.leaderboard.ranked_candidates.find((c) => c.application_id === 'app-bi-008')!;
    expect(mmc.rank_components_json?.penalty_cap_applied).toBe(true);
    expect(mmc.composite_compatibility_score).toBeLessThanOrEqual(69.0);
    expect(mmc.match_tier).toBe('GOOD_FIT');

    const tieA = bi.leaderboard.ranked_candidates.find(
      (c) => c.application_id === fixtures.scenario_index['tie_pair_a'],
    )!;
    const tieB = bi.leaderboard.ranked_candidates.find(
      (c) => c.application_id === fixtures.scenario_index['tie_pair_b'],
    )!;
    expect(tieA.rank_position!).toBeLessThan(tieB.rank_position!);

    const be = InternalRankJobResponseSchema.parse(liveResponses['job-be-002']);
    const twinA = be.leaderboard.ranked_candidates.find(
      (c) => c.application_id === fixtures.scenario_index['twin_a'],
    )!;
    const twinB = be.leaderboard.ranked_candidates.find(
      (c) => c.application_id === fixtures.scenario_index['twin_b'],
    )!;
    expect(twinA.composite_compatibility_score).toBe(twinB.composite_compatibility_score);
    expect(twinA.rank_components_json?.rerank_score).toBe(
      twinB.rank_components_json?.rerank_score,
    );

    const hc = InternalRankJobResponseSchema.parse(liveResponses['job-hc-003']);
    expect(hc.leaderboard.blind_mode_applied).toBe(true);
  });

  it('validates live Phase 3 Python EvaluationService outputs (c_1042, prompt_injection, keyword_only, blind_mode, fallback) against Zod v4 & Mongoose 9', async () => {
    const pythonBin = resolvePythonExecutable();
    const rawJson = execFileSync(
      pythonBin,
      [
        '-c',
        [
          'import json',
          'from app.modules.candidate_ranking.adapters.mock import FakeLLMAdapter, MockAdapterBundle',
          'from app.modules.candidate_ranking.engine import CandidateRankingEngine',
          'from app.modules.candidate_ranking.service import EvaluationService',
          'bundle = MockAdapterBundle.from_default_fixtures()',
          'svc = EvaluationService()',
          'ds = bundle.dataset',
          'out = {}',
          'for key in ("c_1042", "prompt_injection", "keyword_only", "overlapping_dates", "blind_mode"):',
          '    rec = ds.get_scenario(key)',
          '    out[key] = svc.evaluate_candidate_from_adapters(rec.tenant_id, rec.application_id, bundle).model_dump(mode="json")',
          'c1042 = ds.get_scenario("c_1042")',
          'out["fallback_timeout"] = svc.evaluate_candidate_from_adapters(c1042.tenant_id, c1042.application_id, bundle, llm_adapter=FakeLLMAdapter(mode="timeout")).model_dump(mode="json")',
          'print(json.dumps(out))',
        ].join('\n'),
      ],
      { cwd: AI_SERVICE_DIR, encoding: 'utf-8', stdio: 'pipe' },
    );

    const results = JSON.parse(rawJson) as Record<
      string,
      { evaluation: Record<string, unknown>; fallback_used: boolean; warnings: string[]; processing_ms: number }
    >;

    for (const [scenarioKey, response] of Object.entries(results)) {
      const zodRes = ZodCandidateEvaluationSchema.safeParse(response.evaluation);
      expect(
        zodRes.success,
        `Live Phase 3 Zod CandidateEvaluationSchema failed for ${scenarioKey}: ${
          zodRes.success ? '' : JSON.stringify(zodRes.error.issues)
        }`,
      ).toBe(true);

      const mongooseDoc = new CandidateEvaluationModel(response.evaluation);
      await expect(
        mongooseDoc.validate(),
        `Live Phase 3 Mongoose CandidateEvaluationModel failed for ${scenarioKey}`,
      ).resolves.toBeUndefined();
    }

    const c1042Eval = ZodCandidateEvaluationSchema.parse(results['c_1042'].evaluation);
    expect(c1042Eval.composite_compatibility_score).toBe(84.6);
    expect(c1042Eval.match_tier).toBe('STRONG_FIT');
    expect(c1042Eval.dimension_scores_json).toHaveLength(6);
    expect(c1042Eval.prompt_hash).toHaveLength(64);

    const fbEval = ZodCandidateEvaluationSchema.parse(results['fallback_timeout'].evaluation);
    expect(results['fallback_timeout'].fallback_used).toBe(true);
    expect(fbEval.status).toBe('FALLBACK_COMPLETED');
    expect(fbEval.composite_compatibility_score).toBe(84.6);
    expect(fbEval.dimension_scores_json).toHaveLength(0);
    expect(fbEval.executive_summary).toBe('');
  });

  it('validates Phase 4 live EvaluationLowConfidenceEvent JSON & Counterfactual Twin Fairness Audit report', () => {
    const pythonBin = resolvePythonExecutable();
    const rawJson = execFileSync(
      pythonBin,
      [
        '-c',
        [
          'import json',
          'from app.modules.candidate_ranking.adapters.mock import MockAdapterBundle',
          'from app.modules.candidate_ranking.service import EvaluationService',
          'from evaluation.fairness import run_default_fairness_audit',
          'bundle = MockAdapterBundle.from_default_fixtures()',
          'svc = EvaluationService()',
          'ds = bundle.dataset',
          'sparse = ds.get_scenario("sparse_cv")',
          'ocr = ds.get_scenario("ocr_noise")',
          'c1042 = ds.get_scenario("c_1042")',
          'acme_policy = ds.tenant_policies["tenant-acme-001"]',
          'resp_sparse = svc.evaluate_candidate_from_adapters(sparse.tenant_id, sparse.application_id, bundle)',
          'resp_ocr = svc.evaluate_candidate_from_adapters(ocr.tenant_id, ocr.application_id, bundle)',
          'resp_c1042 = svc.evaluate_candidate_from_adapters(c1042.tenant_id, c1042.application_id, bundle)',
          'evt_sparse = svc.build_low_confidence_event(resp_sparse, job_id=sparse.job_id, tenant_policy=acme_policy, correlation_id="corr-phase4-sparse")',
          'evt_ocr = svc.build_low_confidence_event(resp_ocr, job_id=ocr.job_id, tenant_policy=acme_policy, correlation_id="corr-phase4-ocr")',
          'evt_c1042 = svc.build_low_confidence_event(resp_c1042, job_id=c1042.job_id, tenant_policy=acme_policy)',
          'fairness = run_default_fairness_audit()',
          'print(json.dumps({',
          '  "low_conf_event": evt_sparse.model_dump(mode="json") if evt_sparse else None,',
          '  "ocr_low_conf_event": evt_ocr.model_dump(mode="json") if evt_ocr else None,',
          '  "c1042_event": evt_c1042.model_dump(mode="json") if evt_c1042 else None,',
          '  "fairness_report": fairness.to_dict(),',
          '}))',
        ].join('\n'),
      ],
      { cwd: AI_SERVICE_DIR, encoding: 'utf-8', stdio: 'pipe' },
    );

    const payload = JSON.parse(rawJson) as {
      low_conf_event: Record<string, unknown> | null;
      ocr_low_conf_event: Record<string, unknown> | null;
      c1042_event: Record<string, unknown> | null;
      fairness_report: {
        total_pairs: number;
        passed_pairs: number;
        failed_pairs: number;
        max_ranking_delta: number;
        max_rerank_delta: number;
        max_evaluation_delta: number;
        max_dimension_delta: number;
        max_confidence_delta: number;
        total_pii_leaks: number;
        passed: boolean;
      };
    };

    // High-confidence #C-1042 emits no low-confidence alert event
    expect(payload.c1042_event).toBeNull();

    // Low-confidence sparse_cv & ocr_noise emit zero-PII events passing strict Zod v4 schemas
    for (const [label, evt] of [
      ['sparse_cv', payload.low_conf_event],
      ['ocr_noise', payload.ocr_low_conf_event],
    ] as const) {
      expect(evt, `Expected low-confidence event for ${label}`).not.toBeNull();
      const parsedEvent = EvaluationLowConfidenceEventSchema.safeParse(evt);
      expect(
        parsedEvent.success,
        `EvaluationLowConfidenceEventSchema failed for ${label}: ${
          parsedEvent.success ? '' : JSON.stringify(parsedEvent.error.issues)
        }`,
      ).toBe(true);
      expect(Dev16DomainEventSchema.safeParse(evt).success).toBe(true);
    }

    // Counterfactual Twin Fairness Audit report passes with 0.00 deltas & 0 PII leaks
    expect(payload.fairness_report.passed).toBe(true);
    expect(payload.fairness_report.total_pairs).toBeGreaterThanOrEqual(6);
    expect(payload.fairness_report.failed_pairs).toBe(0);
    expect(payload.fairness_report.max_ranking_delta).toBe(0);
    expect(payload.fairness_report.max_rerank_delta).toBe(0);
    expect(payload.fairness_report.max_evaluation_delta).toBe(0);
    expect(payload.fairness_report.max_dimension_delta).toBe(0);
    expect(payload.fairness_report.max_confidence_delta).toBe(0);
    expect(payload.fairness_report.total_pii_leaks).toBe(0);
  });
});
