import type { AxiosInstance } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import {
  AiServiceClientError,
  EvaluationsAiClient,
} from '../../src/modules/evaluations/evaluations.ai-client';
import {
  assertNoForbiddenEventPiiKeys,
  buildEvaluationIdempotencyKey,
  ForbiddenEventPiiError,
  InMemoryEvaluationsEventBus,
} from '../../src/modules/evaluations/evaluations.events';
import {
  EvaluationConflictError,
  EvaluationLockedError,
  EvaluationNotFoundError,
  InMemoryAuditLogger,
  InMemoryEvaluationsRepository,
  MongooseEvaluationsRepository,
  QuestionNotFoundError,
} from '../../src/modules/evaluations/evaluations.repository';
import type { CandidateEvaluation } from '../../src/modules/evaluations/evaluations.types';
import { DIMENSION_KEYS } from '../../src/modules/evaluations/evaluations.validation';

function makeEvaluation(
  overrides: Partial<CandidateEvaluation> = {},
): CandidateEvaluation {
  return {
    evaluation_id: 'eval-repo-1',
    tenant_id: 'tenant-acme-001',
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
      proficiency_depth_score: 85,
      rerank_score: 0.885,
      rerank_alpha: 0.15,
      penalty_cap_applied: false,
      penalty_cap_value: null,
      tiebreak_version: '1.0.0',
      tiebreak_keys: [84.6, 3, 78, 0.885, 'app-c-1042'],
    },
    candidate_label: 'Candidate #C-1042',
    executive_summary: 'Strong SQL and Power BI background.',
    dimension_scores_json: DIMENSION_KEYS.map((dimension) => ({
      dimension,
      score: 85,
      scale: 'ZERO_TO_100',
      explanation: `Grounded evidence for ${dimension}.`,
      evidence_refs: ['ev-1'],
    })),
    strengths_json: [{ text: 'Verified SQL expertise.', evidence_refs: ['ev-1'] }],
    risks_and_flags_json: { risks: [], verification_flags: [] },
    proficiency_inferences_json: [],
    suggested_questions_json: [
      {
        id: 'q-1',
        question: 'Explain DAX filter context.',
        target_skill: 'DAX',
        rationale: 'Verify moderate gap.',
        strong_answer_indicators: ['Distinguishes row vs filter context'],
        status: 'SUGGESTED',
      },
      {
        id: 'q-2',
        question: 'Describe SQL window function tuning.',
        target_skill: 'SQL',
        rationale: 'Confirm lead depth.',
        strong_answer_indicators: ['Discusses partitioning & indexing'],
        status: 'SUGGESTED',
      },
    ],
    evaluation_confidence: 0.92,
    confidence_band: 'HIGH',
    low_confidence_alert_flag: false,
    confidence_reasons: ['All signals healthy.'],
    comparative_delta_attributes: {
      rank_percentile: 96,
      score_vs_job_median: 14.2,
      score_vs_top_candidate: -2.1,
      mandatory_coverage_pct: 75,
      critical_gap_count: 0,
      moderate_gap_count: 1,
      minor_gap_count: 2,
      top_differentiators: ['Strong SQL'],
      key_tradeoffs: ['DAX ramp-up'],
    },
    blind_mode_applied: false,
    blind_policy_version: null,
    prompt_model_version: 'fake-eval-llm-v1.0@1.0.0',
    prompt_hash: 'b'.repeat(64),
    reranker_version: 'cross-encoder/ms-marco-MiniLM-L-6-v2',
    schema_version: '1.0.0',
    human_override_flag: false,
    idempotency_key: buildEvaluationIdempotencyKey({
      application_id: 'app-c-1042',
      cv_snapshot_id: 'cv-c-1042',
      requirement_version: 1,
      scoring_policy_version: '1.0.0',
    }),
    locked_at: null,
    created_at: '2026-12-30T09:00:00.000Z',
    ...overrides,
  };
}

describe('DEV-16 Repository Layer (BR-016 Immutability, Tenant Isolation & Transactions)', () => {
  it('exposes ZERO generic updateEvaluation or delete* methods on both repository implementations', () => {
    const inMem = new InMemoryEvaluationsRepository();
    const mongooseRepo = new MongooseEvaluationsRepository();

    for (const proto of [Object.getPrototypeOf(inMem), Object.getPrototypeOf(mongooseRepo)]) {
      const names = Object.getOwnPropertyNames(proto);
      expect(names).not.toContain('updateEvaluation');
      for (const name of names) {
        expect(name.toLowerCase()).not.toMatch(/delete|remove|destroy|drop/);
      }
    }
  });

  it('enforces idempotency dedupe, cross-tenant isolation, and view/PII field stripping', async () => {
    const repo = new InMemoryEvaluationsRepository();
    const evWithPii = makeEvaluation({
      candidate_display_name: 'Nimali Perera',
      latest_override: null,
      capabilities: {
        can_view_scorecard: true,
        can_view_questions: true,
        can_edit_questions: true,
        can_override: true,
        can_view_history: true,
        can_rescore: true,
        can_view_unmasked_pii: true,
        is_audit_only: false,
      },
    });

    const created = await repo.createEvaluationVersion('tenant-acme-001', evWithPii);
    expect(created.deduplicated).toBe(false);
    expect('candidate_display_name' in created.evaluation).toBe(false);
    expect('capabilities' in created.evaluation).toBe(false);

    // Same idempotency key in same tenant -> deduplicated: true
    const dup = await repo.createEvaluationVersion('tenant-acme-001', evWithPii);
    expect(dup.deduplicated).toBe(true);
    expect(dup.evaluation.evaluation_id).toBe(created.evaluation.evaluation_id);

    // Same idempotency key in DIFFERENT tenant -> EvaluationConflictError
    await expect(
      repo.createEvaluationVersion(
        'tenant-medcore-002',
        makeEvaluation({
          evaluation_id: 'eval-other-tenant',
          tenant_id: 'tenant-medcore-002',
          idempotency_key: evWithPii.idempotency_key,
        }),
      ),
    ).rejects.toThrow(EvaluationConflictError);

    // Cross-tenant reads return null/empty (never leak IDs across tenants)
    expect(await repo.findEvaluationById('tenant-medcore-002', 'eval-repo-1')).toBeNull();
    expect(
      await repo.findLatestEvaluationByApplication('tenant-medcore-002', 'app-c-1042'),
    ).toBeNull();
    expect(await repo.listLatestEvaluationsByJob('tenant-medcore-002', 'job-bi-001')).toEqual([]);

    // Cross-tenant writes throw EvaluationNotFoundError (404, preventing IDOR enumeration)
    await expect(
      repo.lockEvaluation('tenant-medcore-002', 'eval-repo-1'),
    ).rejects.toThrow(EvaluationNotFoundError);
  });

  it('executes atomic add-only createOverrideTransaction with zero-PII audit log and respects locked_at', async () => {
    const auditLogger = new InMemoryAuditLogger();
    const repo = new InMemoryEvaluationsRepository(auditLogger);
    await repo.seedEvaluation(makeEvaluation());

    const tx = await repo.createOverrideTransaction('tenant-acme-001', {
      evaluation_id: 'eval-repo-1',
      override_rating: 'HOLD',
      reason_code: 'SCREENING_CALL_CLARIFICATION',
      commentary: 'Needs live SQL pairing check.',
      overridden_by: 'rec-acme-01',
      actor_role: 'RECRUITER',
    });

    expect(tx.override.override_rating).toBe('HOLD');
    expect(tx.override.audit_log_id).toBe(tx.auditRecord.audit_log_id);
    expect(tx.evaluation.human_override_flag).toBe(true);
    // AI baseline score & summary remain 100% immutable
    expect(tx.evaluation.composite_compatibility_score).toBe(84.6);
    expect(tx.evaluation.executive_summary).toBe('Strong SQL and Power BI background.');

    const audits = await auditLogger.listByTenant('tenant-acme-001');
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe('EVALUATION_OVERRIDDEN');
    expect('commentary' in audits[0]!.metadata).toBe(false);

    // Lock evaluation -> subsequent override & re-lock throw 409 EvaluationLockedError
    const locked = await repo.lockEvaluation('tenant-acme-001', 'eval-repo-1');
    expect(locked.locked_at).not.toBeNull();

    await expect(
      repo.createOverrideTransaction('tenant-acme-001', {
        evaluation_id: 'eval-repo-1',
        override_rating: 'STRONG_FIT',
        reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI',
        commentary: null,
        overridden_by: 'rec-acme-01',
        actor_role: 'RECRUITER',
      }),
    ).rejects.toThrow(EvaluationLockedError);

    await expect(repo.lockEvaluation('tenant-acme-001', 'eval-repo-1')).rejects.toThrow(
      EvaluationLockedError,
    );
  });

  it('patches only target suggested question and marks only unlocked job evaluations OUTDATED_BENCHMARK', async () => {
    const repo = new InMemoryEvaluationsRepository();
    await repo.seedEvaluation(makeEvaluation({ evaluation_id: 'eval-unlocked', application_id: 'app-1', idempotency_key: 'app-1:cv:1:1.0.0' }));
    await repo.seedEvaluation(makeEvaluation({ evaluation_id: 'eval-locked', application_id: 'app-2', idempotency_key: 'app-2:cv:1:1.0.0' }));
    await repo.lockEvaluation('tenant-acme-001', 'eval-locked');

    // Patch target question q-1; q-2 stays unchanged
    const patched = await repo.patchSuggestedQuestion('tenant-acme-001', 'eval-unlocked', 'q-1', {
      status: 'EDITED',
      question: 'Walk through CALCULATE context transition in production DAX models.',
    });
    expect(patched.status).toBe('EDITED');
    expect(patched.question).toContain('CALCULATE');

    const reloaded = await repo.findEvaluationById('tenant-acme-001', 'eval-unlocked');
    expect(reloaded!.suggested_questions_json[1]!.status).toBe('SUGGESTED');

    // Unknown qid -> QuestionNotFoundError (404)
    await expect(
      repo.patchSuggestedQuestion('tenant-acme-001', 'eval-unlocked', 'q-missing', {
        status: 'DISMISSED',
      }),
    ).rejects.toThrow(QuestionNotFoundError);

    // Locked evaluation question patch -> EvaluationLockedError (409)
    await expect(
      repo.patchSuggestedQuestion('tenant-acme-001', 'eval-locked', 'q-1', {
        status: 'ADOPTED',
      }),
    ).rejects.toThrow(EvaluationLockedError);

    // markJobEvaluationsOutdated marks unlocked only and preserves locked row
    const rescoreRes = await repo.markJobEvaluationsOutdated('tenant-acme-001', 'job-bi-001');
    expect(rescoreRes.markedCount).toBe(1);
    expect(rescoreRes.affectedEvaluationIds).toEqual(['eval-unlocked']);

    expect((await repo.findEvaluationById('tenant-acme-001', 'eval-unlocked'))!.status).toBe(
      'OUTDATED_BENCHMARK',
    );
    expect((await repo.findEvaluationById('tenant-acme-001', 'eval-locked'))!.status).toBe(
      'COMPLETED',
    );
  });

  it('verifies EvaluationsAiClient ServiceJWT header, X-Correlation-Id, Zod parsing, and 502 error on malformed payload', async () => {
    const validEval = makeEvaluation();
    const postMock = vi.fn().mockResolvedValueOnce({
      data: {
        evaluation: validEval,
        fallback_used: false,
        warnings: [],
        processing_ms: 12,
      },
    });
    const fakeAxios = { post: postMock } as unknown as AxiosInstance;
    const client = new EvaluationsAiClient({ axiosInstance: fakeAxios, timeoutMs: 5000 });

    const generated = await client.generateEvaluation(
      { tenant_id: 'tenant-acme-001', application_id: 'app-c-1042' },
      { correlationId: 'corr-ai-client-01' },
    );
    expect(generated.evaluation_id).toBe(validEval.evaluation_id);
    expect(postMock).toHaveBeenCalledTimes(1);

    const [, , config] = postMock.mock.calls[0] as [
      string,
      Record<string, unknown>,
      { headers: Record<string, string> },
    ];
    expect(config.headers.Authorization).toMatch(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(config.headers['X-Correlation-Id']).toBe('corr-ai-client-01');

    // Malformed response -> AiServiceClientError (502 AI_SERVICE_INVALID_RESPONSE)
    postMock.mockResolvedValueOnce({ data: { invalid: true } });
    await expect(client.rankJob({ job_id: 'job-bi-001', tenant_id: 'tenant-acme-001' })).rejects.toMatchObject({
      name: 'AiServiceClientError',
      statusCode: 502,
      code: 'AI_SERVICE_INVALID_RESPONSE',
    });

    // Zero-PII event bus check
    const bus = new InMemoryEvaluationsEventBus();
    expect(() =>
      assertNoForbiddenEventPiiKeys({ nested: { email: 'leak@example.com' } }),
    ).toThrow(ForbiddenEventPiiError);
    expect(bus.getEvents()).toEqual([]);
    expect(new AiServiceClientError(504, 'AI_SERVICE_TIMEOUT', 'timeout').statusCode).toBe(504);
  });
});
