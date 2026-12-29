import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ACTOR_ROLES,
  ApplicationStageContextSchema,
  CandidateEvaluationSchema as ZodCandidateEvaluationSchema,
  CONFIDENCE_BANDS,
  DIMENSION_KEYS,
  ENGINE_MODES,
  EVALUATION_STATUSES,
  EvaluationOverrideSchema as ZodEvaluationOverrideSchema,
  EVIDENCE_MATCH_TYPES,
  EVIDENCE_STATUSES,
  GAP_SEVERITY_TIERS,
  GAP_STATUSES,
  MATCH_STATUSES,
  MATCH_TIERS,
  OVERRIDE_RATINGS,
  PanelScorecardSummarySchema,
  PROFICIENCY_LEVELS,
  QUESTION_STATUSES,
  RAMP_UP_ESTIMATES,
  READINESS_TIERS,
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
    // 6 indexes on candidate_evaluations
    const evalIndexes = MongooseCandidateEvaluationSchema.indexes();
    expect(evalIndexes).toHaveLength(6);
    const evalIndexSpecs = evalIndexes.map(([spec, opts]) => ({
      spec,
      unique: Boolean(opts.unique),
    }));
    expect(evalIndexSpecs).toEqual(
      expect.arrayContaining([
        { spec: { evaluation_id: 1 }, unique: true },
        { spec: { idempotency_key: 1 }, unique: true },
        { spec: { tenant_id: 1, application_id: 1, evaluation_version: -1 }, unique: true },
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
});
