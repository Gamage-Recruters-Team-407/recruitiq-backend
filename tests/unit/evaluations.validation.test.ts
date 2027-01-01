import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACTOR_ROLES,
  ApiErrorResponseSchema,
  ApplicationStageContextSchema,
  AppliedWeightsSchema,
  AssessmentSummaryResponseSchema,
  CandidateEvaluationSchema,
  CONFIDENCE_BANDS,
  Dev16DomainEventSchema,
  DIMENSION_KEYS,
  DimensionScoreSchema,
  ENGINE_MODES,
  EVALUATION_STATUSES,
  EvaluationCompletedEventSchema,
  EvaluationHistoryResponseSchema,
  EvaluationLowConfidenceEventSchema,
  EvaluationOverriddenEventSchema,
  EvaluationOverrideSchema,
  EVIDENCE_MATCH_TYPES,
  EVIDENCE_STATUSES,
  GAP_SEVERITY_TIERS,
  GAP_STATUSES,
  GetAssessmentSummaryRequestSchema,
  GetEvaluationHistoryRequestSchema,
  GetEvaluationRequestSchema,
  GetJobRankingsRequestSchema,
  GetReasonCodesRequestSchema,
  InternalEvaluationResultAckSchema,
  InternalEvaluationResultBodySchema,
  InternalRankJobResponseSchema,
  InternalRankedLeaderboardSchema,
  JobRankingsQuerySchema,
  MATCH_STATUSES,
  MATCH_TIERS,
  OVERRIDE_RATINGS,
  PanelScorecardSummarySchema,
  PatchEvaluationQuestionRequestSchema,
  PatchQuestionBodySchema,
  PostEvaluationOverrideRequestSchema,
  PostInternalEvaluationResultRequestSchema,
  PostJobRankingsRescoreRequestSchema,
  PROFICIENCY_LEVELS,
  QUESTION_STATUSES,
  RAMP_UP_ESTIMATES,
  RankedCandidateSchema,
  RankedLeaderboardSchema,
  READINESS_TIERS,
  ReasonCodesResponseSchema,
  RescoreJobRankingsResponseSchema,
  RoleCapabilitiesSchema,
  SCORE_SCALES,
  SemanticMatchResultSchema,
  SkillGapCompletedEventSchema,
  SkillGapReportSchema,
  STANDARD_REASON_CODES,
  TenantPolicyConfigSchema,
} from '../../src/modules/evaluations/evaluations.validation';
import type {
  CandidateEvaluation,
  DimensionScore,
  SemanticMatchResult,
  SkillGapReport,
} from '../../src/modules/evaluations/evaluations.types';

const makeSixDimensions = (scale: 'ZERO_TO_100' | 'ONE_TO_FIVE' = 'ZERO_TO_100'): DimensionScore[] => {
  const scores = scale === 'ZERO_TO_100' ? [90, 86, 80, 64, 85, 88] : [4.5, 4.3, 4.0, 3.2, 4.2, 4.4];
  return DIMENSION_KEYS.map((dimension, idx) => ({
    dimension,
    score: scores[idx],
    scale,
    explanation: `Verified evidence supporting ${dimension}.`,
    evidence_refs: [
      {
        evidence_id: `ev-${idx + 1}`,
        cv_section: 'Work Experience',
        verbatim_snippet: `Snippet grounding ${dimension}`,
      },
    ],
  }));
};

const makeC1042SemanticMatch = (): SemanticMatchResult => ({
  match_id: 'match-c-1042-v1',
  tenant_id: 'tenant-acme-001',
  application_id: 'app-c-1042',
  job_id: 'job-bi-001',
  requirement_version: 2,
  cv_snapshot_id: 'cv-snap-c-1042-v1',
  composite_score: 84.6,
  match_tier: 'STRONG_FIT',
  score_skills: 90.0,
  score_exp: 86.0,
  score_domain: 64.0,
  score_edu: 85.0,
  applied_weights_json: { skills: 50, experience: 25, domain: 15, education: 10 },
  semantic_cosine_score: 0.885,
  mandatory_met_count: 3,
  mandatory_total_count: 4,
  confidence_score: 0.92,
  evidence_items_json: [
    {
      evidence_id: 'ev-sql',
      job_skill: 'SQL',
      match_type: 'EXACT',
      cv_section: 'Work Experience',
      verbatim_snippet: '4.5 years complex SQL window functions and CTEs',
      similarity_score: 1.0,
    },
    {
      evidence_id: 'ev-dax',
      job_skill: 'DAX',
      match_type: 'PARTIAL',
      cv_section: 'Skills',
      verbatim_snippet: 'Basic DAX KPI measures',
      similarity_score: 0.65,
    },
  ],
  model_version: 'bge-large-en-v1.5',
  engine_mode: 'SEMANTIC_AI',
  match_status: 'COMPLETED',
  computed_at: '2026-12-29T08:55:00Z',
});

const makeC1042SkillGap = (): SkillGapReport => ({
  gap_report_id: 'gap-c-1042-v1',
  tenant_id: 'tenant-acme-001',
  application_id: 'app-c-1042',
  candidate_id: 'cand-1042',
  job_id: 'job-bi-001',
  requirement_version: 2,
  readiness_index_score: 78.0,
  readiness_tier: 'NEAR_READY_TRAINABLE',
  mandatory_coverage_pct: 75.0,
  critical_cnt: 0,
  moderate_cnt: 1,
  minor_cnt: 2,
  candidate_visible_at: null,
  gap_items: [
    {
      gap_item_id: 'gi-sql',
      canonical_skill_id: 'skill-sql',
      skill_name: 'SQL',
      is_mandatory: true,
      gap_status: 'FULLY_MET',
      target_level: 'EXPERT_LEAD',
      actual_level: 'EXPERT_LEAD',
      severity_tier: null,
      ramp_up_est: null,
    },
    {
      gap_item_id: 'gi-dax',
      canonical_skill_id: 'skill-dax',
      skill_name: 'DAX Advanced Modeling',
      is_mandatory: true,
      gap_status: 'PROFICIENCY_DEFICIT',
      target_level: 'ADVANCED_PROFICIENT',
      actual_level: 'INTERMEDIATE_WORKING',
      severity_tier: 'MODERATE',
      ramp_up_est: 'SHORT',
      upskilling_plan_json: {
        learning_topics: ['Row vs Filter Context', 'Row-Level Security (RLS)'],
        practical_projects: ['Multi-fact star-schema Power BI portfolio model'],
        certification_targets: [],
      },
    },
    {
      gap_item_id: 'gi-synapse',
      canonical_skill_id: 'skill-azure-synapse',
      skill_name: 'Azure Synapse Analytics',
      is_mandatory: false,
      gap_status: 'TRANSFERABLE_ADJACENT',
      target_level: 'INTERMEDIATE_WORKING',
      actual_level: null,
      severity_tier: 'MINOR',
      ramp_up_est: 'SHORT',
      transferable_from_skill: 'Snowflake',
    },
  ],
  computed_at: '2026-12-29T08:57:00+00:00',
});

const makeC1042Evaluation = (
  overrides: Partial<CandidateEvaluation> = {},
): CandidateEvaluation => ({
  evaluation_id: 'eval-c-1042-v1',
  tenant_id: 'tenant-acme-001',
  application_id: 'app-c-1042',
  job_id: 'job-bi-001',
  match_id: 'match-c-1042-v1',
  gap_report_id: 'gap-c-1042-v1',
  cv_snapshot_id: 'cv-snap-c-1042-v1',
  requirement_version: 2,
  scoring_policy_version: 'policy-v1.0.0',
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
    rerank_score: 0.91,
    rerank_alpha: 0.15,
    penalty_cap_applied: false,
    penalty_cap_value: null,
    tiebreak_version: '1.0.0',
    tiebreak_keys: [84.6, 3, 78.0, 0.91, 'app-c-1042'],
  },
  candidate_label: 'Candidate #C-1042',
  executive_summary:
    'The candidate demonstrates strong alignment with the Senior BI & Data Analyst role, supported by verified SQL, Power BI, and Python experience.',
  dimension_scores_json: makeSixDimensions('ZERO_TO_100'),
  strengths_json: [
    {
      text: '4.5 years of complex SQL window functions and CTEs.',
      evidence_refs: ['ev-sql'],
    },
  ],
  risks_and_flags_json: {
    risks: [
      {
        text: 'Advanced DAX Row-Level Security not evidenced in CV.',
        severity: 'MODERATE',
        evidence_refs: [],
      },
    ],
    verification_flags: [
      {
        flag_type: 'PROFICIENCY_PROBE',
        text: 'Verify DAX filter context depth during technical interview.',
        evidence_refs: [],
      },
    ],
  },
  proficiency_inferences_json: [
    {
      skill_id: 'skill-azure-synapse',
      skill_name: 'Azure Synapse Analytics',
      target_level: 'INTERMEDIATE_WORKING',
      inferred_level: null,
      recency_tag: 'UNKNOWN',
      evidence_status: 'NOT_EVIDENCED_IN_CV',
      justification: 'Not evidenced in CV; Snowflake transferable experience present.',
      confidence: 'HIGH',
    },
  ],
  suggested_questions_json: [
    {
      id: 'q-c-1042-1',
      question: 'Explain how CALCULATE context transition works in Power BI DAX models.',
      target_skill: 'DAX Advanced Modeling',
      rationale: 'Probe moderate DAX proficiency deficit.',
      strong_answer_indicators: ['Distinguishes row vs filter context accurately'],
      status: 'SUGGESTED',
    },
  ],
  evaluation_confidence: 0.92,
  confidence_band: 'HIGH',
  low_confidence_alert_flag: false,
  confidence_reasons: ['Rich verified CV narrative'],
  comparative_delta_attributes: {
    rank_percentile: 97.0,
    score_vs_job_median: 18.4,
    score_vs_top_candidate: 0.0,
    mandatory_coverage_pct: 75.0,
    critical_gap_count: 0,
    moderate_gap_count: 1,
    minor_gap_count: 2,
    top_differentiators: ['4.5 yrs verified SQL'],
    key_tradeoffs: ['DAX RLS short ramp-up'],
  },
  blind_mode_applied: true,
  blind_policy_version: 'blind-v1.0',
  prompt_model_version: 'gemini-2.5-pro-eval-v1',
  prompt_hash: 'sha256:9f86d081884c7d659a2feaa0c55ad015',
  reranker_version: 'BAAI/bge-reranker-v2-m3',
  schema_version: '1.0.0',
  human_override_flag: false,
  idempotency_key: 'app-c-1042:cv-snap-c-1042-v1:2:policy-v1.0.0',
  locked_at: null,
  created_at: '2026-12-29T09:00:00Z',
  ...overrides,
});

describe('DEV-16 Authoritative Enums', () => {
  it('exposes exact SRS & Python-parity enum values with expected cardinalities', () => {
    expect(MATCH_TIERS).toEqual(['STRONG_FIT', 'GOOD_FIT', 'PARTIAL_FIT', 'LOW_FIT']);
    expect(MATCH_STATUSES).toEqual(EVALUATION_STATUSES);
    expect(ENGINE_MODES).toEqual(['SEMANTIC_AI', 'RULE_FALLBACK']);
    expect(EVIDENCE_MATCH_TYPES).toEqual(['EXACT', 'SEMANTIC', 'PARTIAL']);
    expect(READINESS_TIERS).toEqual([
      'ROLE_READY',
      'NEAR_READY_TRAINABLE',
      'DEVELOPING_FIT',
      'SIGNIFICANT_GAP',
    ]);
    expect(GAP_STATUSES).toEqual([
      'FULLY_MET',
      'TRANSFERABLE_ADJACENT',
      'PROFICIENCY_DEFICIT',
      'MISSING',
    ]);
    expect(GAP_SEVERITY_TIERS).toEqual(['CRITICAL', 'MODERATE', 'MINOR']);
    expect(RAMP_UP_ESTIMATES).toEqual(['SHORT', 'MEDIUM', 'LONG']);
    expect(PROFICIENCY_LEVELS).toEqual([
      'BEGINNER_FAMILIAR',
      'INTERMEDIATE_WORKING',
      'ADVANCED_PROFICIENT',
      'EXPERT_LEAD',
    ]);
    expect(EVIDENCE_STATUSES).toEqual([
      'VERIFIED_IN_CV',
      'NOT_EVIDENCED_IN_CV',
      'CONFIRMED_MISSING',
    ]);
    expect(CONFIDENCE_BANDS).toEqual(['HIGH', 'MEDIUM', 'LOW']);
    expect(OVERRIDE_RATINGS).toEqual(['STRONG_FIT', 'GOOD_FIT', 'HOLD', 'NOT_SUITABLE']);
    expect(QUESTION_STATUSES).toEqual(['SUGGESTED', 'ADOPTED', 'EDITED', 'DISMISSED']);
    expect(DIMENSION_KEYS).toHaveLength(6);
    expect(SCORE_SCALES).toEqual(['ZERO_TO_100', 'ONE_TO_FIVE']);
    expect(ACTOR_ROLES).toEqual([
      'CANDIDATE',
      'RECRUITER',
      'HIRING_MANAGER',
      'INTERVIEWER',
      'COMPANY_ADMIN',
      'SUPER_ADMIN',
    ]);
    expect(STANDARD_REASON_CODES).toContain('OTHER_DOCUMENTED_RATIONALE');
    expect(STANDARD_REASON_CODES).toHaveLength(9);
  });
});

describe('Upstream DTO Schemas (DEV-15, DEV-17, DEV-06, DEV-14, DEV-21)', () => {
  it('validates Candidate #C-1042 SemanticMatchResult with exact SRS 84.6 math', () => {
    const match = makeC1042SemanticMatch();
    const parsed = SemanticMatchResultSchema.parse(match);
    const weighted =
      (parsed.score_skills * parsed.applied_weights_json.skills +
        parsed.score_exp * parsed.applied_weights_json.experience +
        parsed.score_domain * parsed.applied_weights_json.domain +
        parsed.score_edu * parsed.applied_weights_json.education) /
      100;
    expect(weighted).toBeCloseTo(84.6, 2);
    expect(parsed.composite_score).toBe(84.6);
  });

  it('rejects AppliedWeights that do not sum to 100 or are non-integers', () => {
    expect(
      AppliedWeightsSchema.safeParse({ skills: 50, experience: 25, domain: 15, education: 5 })
        .success,
    ).toBe(false);
    expect(
      AppliedWeightsSchema.safeParse({ skills: 50.5, experience: 24.5, domain: 15, education: 10 })
        .success,
    ).toBe(false);
    expect(
      AppliedWeightsSchema.safeParse({ skills: -10, experience: 60, domain: 30, education: 20 })
        .success,
    ).toBe(false);
  });

  it('rejects SemanticMatchResult when mandatory_met_count exceeds mandatory_total_count', () => {
    const bad = { ...makeC1042SemanticMatch(), mandatory_met_count: 5, mandatory_total_count: 4 };
    expect(SemanticMatchResultSchema.safeParse(bad).success).toBe(false);
  });

  it('validates Candidate #C-1042 SkillGapReport and nullable application_id for self-checks', () => {
    const gap = makeC1042SkillGap();
    expect(SkillGapReportSchema.parse(gap).readiness_index_score).toBe(78.0);
    expect(SkillGapReportSchema.parse({ ...gap, application_id: null }).application_id).toBeNull();
  });

  it('validates TenantPolicyConfig with optional ModelRegistryConfig', () => {
    const validPolicy = {
      tenant_id: 'tenant-acme-001',
      policy_version: 'policy-v1.0.0',
      blind_mode_enabled: true,
      blind_policy_version: 'blind-v1.0',
      unmask_stage: 'SHORTLISTED',
      strict_academic_anonymization: true,
      confidence_alert_threshold: 0.7,
      dimension_score_scale: 'ZERO_TO_100',
      mandatory_penalty_cap_enabled: true,
      mandatory_penalty_cap_score: 69.0,
      interview_questions_enabled: true,
      hiring_manager_override_allowed: true,
      model_registry: {
        llm_provider: 'fake',
        llm_model_version: 'gemini-2.5-pro-eval-v1',
        reranker_model_version: 'BAAI/bge-reranker-v2-m3',
        prompt_template_version: 'v1.0.0',
        kill_switch_active: false,
        ranking_enabled: true,
        evaluation_enabled: true,
        zero_retention_approved: true,
      },
    };
    expect(TenantPolicyConfigSchema.safeParse(validPolicy).success).toBe(true);
    expect(
      TenantPolicyConfigSchema.safeParse({
        ...validPolicy,
        confidence_alert_threshold: 1.5,
      }).success,
    ).toBe(false);
  });

  it('validates ApplicationStageContext and PanelScorecardSummary bounds', () => {
    expect(
      ApplicationStageContextSchema.safeParse({
        tenant_id: 'tenant-acme-001',
        application_id: 'app-c-1042',
        job_id: 'job-bi-001',
        candidate_id: 'cand-1042',
        current_stage: 'SHORTLISTED',
        is_final_decision: false,
        finalized_at: null,
        assigned_recruiter_ids: ['user-rec-1'],
        assigned_hiring_manager_ids: ['user-hm-1'],
        assigned_interviewer_ids: ['user-int-1'],
      }).success,
    ).toBe(true);

    const validPanel = {
      tenant_id: 'tenant-acme-001',
      application_id: 'app-c-1042',
      completed_interviews_count: 2,
      average_rating: 4.4,
      recommendation_summary: 'Strong Hire (1), Hire (1)',
      dimension_averages: { sql_depth: 4.8, bi_modeling: 4.0 },
      last_submitted_at: '2026-12-29T14:00:00Z',
    };
    expect(PanelScorecardSummarySchema.safeParse(validPanel).success).toBe(true);
    expect(
      PanelScorecardSummarySchema.safeParse({ ...validPanel, average_rating: 5.5 }).success,
    ).toBe(false);
    expect(
      PanelScorecardSummarySchema.safeParse({ ...validPanel, average_rating: 0.5 }).success,
    ).toBe(false);
  });
});

describe('DEV-16 Core DTO Schemas', () => {
  it('validates COMPLETED CandidateEvaluation and enforces 6 distinct dimensions', () => {
    const valid = makeC1042Evaluation();
    expect(CandidateEvaluationSchema.safeParse(valid).success).toBe(true);

    // Missing 1 dimension on COMPLETED must fail
    const missingDim = makeC1042Evaluation({
      dimension_scores_json: makeSixDimensions().slice(0, 5),
    });
    expect(CandidateEvaluationSchema.safeParse(missingDim).success).toBe(false);

    // Duplicate dimension on COMPLETED must fail
    const dims = makeSixDimensions();
    dims[5] = { ...dims[0] };
    const dupDim = makeC1042Evaluation({ dimension_scores_json: dims });
    expect(CandidateEvaluationSchema.safeParse(dupDim).success).toBe(false);

    // Empty summary on COMPLETED must fail
    expect(
      CandidateEvaluationSchema.safeParse(makeC1042Evaluation({ executive_summary: '   ' })).success,
    ).toBe(false);
  });

  it('allows empty dimensions and empty summary on FALLBACK_COMPLETED and PENDING', () => {
    const fallback = makeC1042Evaluation({
      status: 'FALLBACK_COMPLETED',
      executive_summary: '',
      dimension_scores_json: [],
      strengths_json: [],
      suggested_questions_json: [],
    });
    expect(CandidateEvaluationSchema.safeParse(fallback).success).toBe(true);
  });

  it('enforces max 5 strengths, scale bounds, and AC-015 blind-mode name omission', () => {
    const sixStrengths = Array.from({ length: 6 }, (_, i) => ({
      text: `Strength ${i + 1}`,
      evidence_refs: [],
    }));
    expect(
      CandidateEvaluationSchema.safeParse(makeC1042Evaluation({ strengths_json: sixStrengths }))
        .success,
    ).toBe(false);

    expect(
      DimensionScoreSchema.safeParse({
        dimension: 'CORE_TECHNICAL_COMPETENCE',
        score: 5.5,
        scale: 'ONE_TO_FIVE',
        explanation: 'Out of range on 1-5 scale',
        evidence_refs: [],
      }).success,
    ).toBe(false);

    // Blind mode leak check (AC-015)
    const blindLeak = makeC1042Evaluation({
      blind_mode_applied: true,
      candidate_display_name: 'Nimali Perera',
    });
    expect(CandidateEvaluationSchema.safeParse(blindLeak).success).toBe(false);

    // Unmasked when blind_mode_applied is false is allowed
    const unmasked = makeC1042Evaluation({
      blind_mode_applied: false,
      candidate_display_name: 'Nimali Perera',
    });
    expect(CandidateEvaluationSchema.safeParse(unmasked).success).toBe(true);
  });

  it('enforces strict separation in AssessmentSummaryResponse (no blended score allowed)', () => {
    const summary = {
      application_id: 'app-c-1042',
      tenant_id: 'tenant-acme-001',
      job_id: 'job-bi-001',
      candidate_label: 'Candidate #C-1042',
      current_stage: 'AI_SCREENING',
      blind_mode_applied: true,
      unmask_stage: 'SHORTLISTED',
      advisory_disclaimer: 'AI scores and human panel ratings are never blended.',
      ai_semantic_match: null,
      ai_evaluation_summary: null,
      ai_skill_gap_readiness: null,
      human_panel_assessment: null,
    };
    expect(AssessmentSummaryResponseSchema.safeParse(summary).success).toBe(true);

    // Attempting to inject a blended_score must fail strict validation
    expect(
      AssessmentSummaryResponseSchema.safeParse({ ...summary, blended_score: 88.2 }).success,
    ).toBe(false);

    // Attempting to include display name while blind_mode_applied is true must fail
    expect(
      AssessmentSummaryResponseSchema.safeParse({
        ...summary,
        candidate_display_name: 'Leaked Name',
      }).success,
    ).toBe(false);
  });

  it('validates EvaluationOverride, RankedCandidate, RoleCapabilities, and ApiErrorResponse', () => {
    expect(
      EvaluationOverrideSchema.safeParse({
        override_id: 'ovr-1',
        evaluation_id: 'eval-c-1042-v1',
        tenant_id: 'tenant-acme-001',
        override_rating: 'STRONG_FIT',
        reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI',
        commentary: 'Strong retail BI leadership demonstrated in screening call.',
        overridden_by: 'user-rec-1',
        actor_role: 'RECRUITER',
        overridden_at: '2026-12-29T09:30:00Z',
        audit_log_id: 'audit-1',
      }).success,
    ).toBe(true);

    expect(
      ApiErrorResponseSchema.safeParse({
        error: {
          code: 'EVALUATION_LOCKED',
          message: 'Locked after final decision',
          referenceId: 'ref-123',
        },
      }).success,
    ).toBe(true);

    expect(
      RoleCapabilitiesSchema.safeParse({
        can_view_scorecard: true,
        can_view_questions: false,
        can_edit_questions: false,
        can_override: false,
        can_view_history: true,
        can_rescore: false,
        can_view_unmasked_pii: false,
        is_audit_only: true,
      }).success,
    ).toBe(true);

    expect(
      RankedCandidateSchema.safeParse({
        rank_position: 1,
        evaluation_id: 'eval-c-1042-v1',
        application_id: 'app-c-1042',
        candidate_label: 'Candidate #C-1042',
        candidate_display_name: 'Leak Attempt',
        status: 'COMPLETED',
        composite_compatibility_score: 84.6,
        match_tier: 'STRONG_FIT',
        mandatory_met_count: 3,
        mandatory_total_count: 4,
        critical_cnt: 0,
        moderate_cnt: 1,
        minor_cnt: 2,
        readiness_index_score: 78.0,
        readiness_tier: 'NEAR_READY_TRAINABLE',
        years_relevant_experience: 3.5,
        current_stage: 'AI_SCREENING',
        evaluation_confidence: 0.92,
        confidence_band: 'HIGH',
        low_confidence_alert_flag: false,
        human_override_flag: false,
        latest_override_rating: null,
        outdated_benchmark: false,
        blind_mode_applied: true,
        locked_at: null,
        evaluated_at: '2026-12-29T09:00:00Z',
      }).success,
    ).toBe(false);
  });

  it('validates InternalRankedLeaderboardSchema and InternalRankJobResponseSchema (Python RankJobResponse parity)', () => {
    const validCandidate = {
      rank_position: 1,
      evaluation_id: 'eval-c-1042-v1',
      application_id: 'app-c-1042',
      candidate_label: 'Candidate #C-1042',
      composite_compatibility_score: 84.19,
      match_tier: 'STRONG_FIT' as const,
      readiness_index_score: 78.0,
      readiness_tier: 'NEAR_READY_TRAINABLE' as const,
      mandatory_met_count: 3,
      mandatory_total_count: 4,
      critical_cnt: 0,
      moderate_cnt: 1,
      minor_cnt: 2,
      evaluation_confidence: 0.92,
      confidence_band: 'HIGH' as const,
      low_confidence_alert_flag: false,
      status: 'COMPLETED' as const,
      human_override_flag: false,
      blind_mode_applied: false,
      rank_components_json: {
        semantic_composite_score: 84.6,
        mandatory_coverage_ratio: 0.75,
        readiness_index_score: 78.0,
        proficiency_depth_score: 87.5,
        rerank_score: 0.8185,
        rerank_alpha: 0.15,
        penalty_cap_applied: false,
        penalty_cap_value: null,
        tiebreak_version: '1.0.0',
        tiebreak_keys: [84.19, 3, 78.0, 0.8185, 'app-c-1042'],
      },
      comparative_delta_attributes: {
        rank_percentile: 96.7,
        score_vs_job_median: 14.2,
        score_vs_top_candidate: 0.0,
        mandatory_coverage_pct: 75.0,
        critical_gap_count: 0,
        moderate_gap_count: 1,
        minor_gap_count: 2,
        top_differentiators: ['Strong SQL & Power BI'],
        key_tradeoffs: ['DAX moderate gap'],
      },
    };

    const validInternalResponse = {
      leaderboard: {
        tenant_id: 'tenant-acme-001',
        job_id: 'job-bi-001',
        requirement_version: 2,
        scoring_policy_version: '1.0.0',
        reranker_version: 'deterministic-cross-encoder-v1.0.0',
        tiebreak_version: '1.0.0',
        blind_mode_applied: false,
        total_candidates: 1,
        ranked_candidates: [validCandidate],
        computed_at: '2026-12-30T08:50:00Z',
      },
      reranker_applied: true,
      processing_ms: 12,
    };

    expect(InternalRankJobResponseSchema.safeParse(validInternalResponse).success).toBe(true);

    // Non-increasing rank positions must fail
    expect(
      InternalRankedLeaderboardSchema.safeParse({
        ...validInternalResponse.leaderboard,
        total_candidates: 2,
        ranked_candidates: [validCandidate, { ...validCandidate, rank_position: 1 }],
      }).success,
    ).toBe(false);

    // ranked_candidates.length > total_candidates must fail
    expect(
      InternalRankedLeaderboardSchema.safeParse({
        ...validInternalResponse.leaderboard,
        total_candidates: 0,
      }).success,
    ).toBe(false);
  });
});

describe('Route Request Validation Schemas (§4.3 & §4.4)', () => {
  it('validates GET /api/jobs/:id/rankings query defaults and safe boolean parsing', () => {
    const defaults = GetJobRankingsRequestSchema.parse({
      params: { id: 'job-bi-001' },
      query: {},
    });
    expect(defaults.query.page).toBe(1);
    expect(defaults.query.pageSize).toBe(25);
    expect(defaults.query.sort).toBe('rank');

    // Critical check: "false" string must parse to boolean false (NOT true)
    const falseFlag = JobRankingsQuerySchema.parse({
      page: '2',
      pageSize: '50',
      sort: 'score',
      tier: 'STRONG_FIT',
      minScore: '80',
      maxCriticalGaps: '1',
      confidence: 'HIGH',
      stage: 'SHORTLISTED',
      lowConfidenceOnly: 'false',
    });
    expect(falseFlag.lowConfidenceOnly).toBe(false);
    expect(falseFlag.page).toBe(2);
    expect(falseFlag.minScore).toBe(80);

    expect(JobRankingsQuerySchema.parse({ lowConfidenceOnly: 'true' }).lowConfidenceOnly).toBe(
      true,
    );
    expect(JobRankingsQuerySchema.safeParse({ lowConfidenceOnly: 'maybe' }).success).toBe(false);
    expect(JobRankingsQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(JobRankingsQuerySchema.safeParse({ minScore: '105' }).success).toBe(false);
  });

  it('validates GET evaluation, history, assessment-summary, and reason-codes requests', () => {
    expect(GetEvaluationRequestSchema.safeParse({ params: { id: 'eval-1' } }).success).toBe(true);
    expect(
      GetEvaluationRequestSchema.safeParse({ params: { id: '507f1f77bcf86cd799439011' } }).success,
    ).toBe(true);
    expect(
      GetEvaluationRequestSchema.safeParse({
        params: { id: '550e8400-e29b-41d4-a716-446655440000' },
      }).success,
    ).toBe(true);
    expect(GetEvaluationRequestSchema.safeParse({ params: { id: '' } }).success).toBe(false);
    expect(GetEvaluationHistoryRequestSchema.safeParse({ params: { id: 'eval-1' } }).success).toBe(
      true,
    );
    expect(
      GetAssessmentSummaryRequestSchema.safeParse({ params: { id: 'app-c-1042' } }).success,
    ).toBe(true);
    expect(GetReasonCodesRequestSchema.safeParse({}).success).toBe(true);
  });

  it('validates POST /api/evaluations/:id/override body rules including mandatory OTHER commentary', () => {
    expect(
      PostEvaluationOverrideRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1' },
        body: {
          override_rating: 'HOLD',
          reason_code: 'CV_OVERSTATED_ACTUAL_SKILL',
          commentary: 'Needs live SQL whiteboard check.',
        },
      }).success,
    ).toBe(true);

    // OTHER_DOCUMENTED_RATIONALE requires non-empty commentary
    expect(
      PostEvaluationOverrideRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1' },
        body: {
          override_rating: 'HOLD',
          reason_code: 'OTHER_DOCUMENTED_RATIONALE',
        },
      }).success,
    ).toBe(false);

    expect(
      PostEvaluationOverrideRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1' },
        body: {
          override_rating: 'HOLD',
          reason_code: 'OTHER_DOCUMENTED_RATIONALE',
          commentary: 'Verified work sample outside standard taxonomy.',
        },
      }).success,
    ).toBe(true);

    // Lowercase reason_code rejected
    expect(
      PostEvaluationOverrideRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1' },
        body: {
          override_rating: 'HOLD',
          reason_code: 'invalid_lowercase',
        },
      }).success,
    ).toBe(false);

    // Commentary > 2000 chars rejected
    expect(
      PostEvaluationOverrideRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1' },
        body: {
          override_rating: 'HOLD',
          reason_code: 'OTHER_DOCUMENTED_RATIONALE',
          commentary: 'a'.repeat(2001),
        },
      }).success,
    ).toBe(false);
  });

  it('validates PATCH /api/evaluations/:id/questions/:qid (requires question text when EDITED)', () => {
    expect(
      PatchEvaluationQuestionRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1', qid: 'q-1' },
        body: { status: 'ADOPTED' },
      }).success,
    ).toBe(true);

    expect(
      PatchEvaluationQuestionRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1', qid: 'q-1' },
        body: { status: 'DISMISSED' },
      }).success,
    ).toBe(true);

    expect(
      PatchEvaluationQuestionRequestSchema.safeParse({
        params: { id: 'eval-c-1042-v1', qid: 'q-1' },
        body: {
          status: 'EDITED',
          question: 'Describe your production DAX Row-Level Security implementation.',
        },
      }).success,
    ).toBe(true);

    // EDITED without question text must fail
    expect(PatchQuestionBodySchema.safeParse({ status: 'EDITED' }).success).toBe(false);

    // Cannot patch back to SUGGESTED
    expect(PatchQuestionBodySchema.safeParse({ status: 'SUGGESTED' }).success).toBe(false);
  });

  it('validates POST /api/jobs/:id/rankings/rescore and POST /internal/v1/evaluations/result', () => {
    expect(
      PostJobRankingsRescoreRequestSchema.safeParse({
        params: { id: 'job-bi-001' },
        body: {},
      }).success,
    ).toBe(true);

    expect(
      PostJobRankingsRescoreRequestSchema.safeParse({
        params: { id: 'job-bi-001' },
        body: { reason: 'Updated job skill weights' },
      }).success,
    ).toBe(true);

    const evaluation = makeC1042Evaluation();
    expect(
      PostInternalEvaluationResultRequestSchema.safeParse({
        body: {
          correlation_id: 'corr-1',
          job_id: 'job-bi-001',
          trigger: 'INITIAL_EVALUATION',
          evaluation,
          produced_at: '2026-12-29T09:00:00Z',
        },
      }).success,
    ).toBe(true);

    // Mismatched leaderboard_entry.evaluation_id must fail
    expect(
      InternalEvaluationResultBodySchema.safeParse({
        correlation_id: 'corr-1',
        job_id: 'job-bi-001',
        evaluation,
        leaderboard_entry: {
          rank_position: 1,
          evaluation_id: 'eval-different',
          application_id: 'app-c-1042',
          candidate_label: 'Candidate #C-1042',
          status: 'COMPLETED',
          composite_compatibility_score: 84.6,
          match_tier: 'STRONG_FIT',
          mandatory_met_count: 3,
          mandatory_total_count: 4,
          critical_cnt: 0,
          moderate_cnt: 1,
          minor_cnt: 2,
          readiness_index_score: 78.0,
          readiness_tier: 'NEAR_READY_TRAINABLE',
          years_relevant_experience: 3.5,
          current_stage: 'AI_SCREENING',
          evaluation_confidence: 0.92,
          confidence_band: 'HIGH',
          low_confidence_alert_flag: false,
          human_override_flag: false,
          latest_override_rating: null,
          outdated_benchmark: false,
          blind_mode_applied: true,
          locked_at: null,
          evaluated_at: '2026-12-29T09:00:00Z',
        },
        produced_at: '2026-12-29T09:00:00Z',
      }).success,
    ).toBe(false);
  });
});

describe('Domain Event Payload Schemas (IDs & versions only — ZERO PII)', () => {
  it('validates all four domain events via Dev16DomainEventSchema with Python wire parity', () => {
    const events = [
      {
        event_type: 'skill_gap.completed',
        event_id: 'evt-1',
        tenant_id: 'tenant-acme-001',
        application_id: 'app-c-1042',
        job_id: 'job-bi-001',
        match_id: 'match-c-1042-v1',
        gap_report_id: 'gap-c-1042-v1',
        cv_snapshot_id: 'cv-snap-c-1042-v1',
        requirement_version: 2,
        correlation_id: 'corr-1',
        occurred_at: '2026-12-29T08:57:00Z',
      },
      {
        event_type: 'evaluation.completed',
        event_id: 'evt-2',
        tenant_id: 'tenant-acme-001',
        evaluation_id: 'eval-c-1042-v1',
        application_id: 'app-c-1042',
        job_id: 'job-bi-001',
        match_id: 'match-c-1042-v1',
        gap_report_id: 'gap-c-1042-v1',
        cv_snapshot_id: 'cv-snap-c-1042-v1',
        requirement_version: 2,
        scoring_policy_version: 'policy-v1.0.0',
        evaluation_version: 1,
        status: 'COMPLETED',
        match_tier: 'STRONG_FIT',
        confidence_band: 'HIGH',
        low_confidence_alert_flag: false,
        schema_version: '1.0.0',
        correlation_id: 'corr-1',
        occurred_at: '2026-12-29T09:00:00Z',
      },
      {
        event_type: 'evaluation.low_confidence',
        event_id: 'evt-3',
        tenant_id: 'tenant-acme-001',
        evaluation_id: 'eval-sparse-001',
        application_id: 'app-sparse-001',
        job_id: 'job-bi-001',
        cv_snapshot_id: 'cv-snap-sparse-001',
        requirement_version: 2,
        evaluation_version: 1,
        evaluation_confidence: 0.54,
        confidence_band: 'LOW',
        alert_threshold: 0.7,
        prompt_model_version: 'gemini-2.5-pro-eval-v1',
        correlation_id: 'corr-2',
        occurred_at: '2026-12-29T09:01:00Z',
      },
      {
        event_type: 'evaluation.overridden',
        event_id: 'evt-4',
        tenant_id: 'tenant-acme-001',
        override_id: 'ovr-1',
        evaluation_id: 'eval-c-1042-v1',
        application_id: 'app-c-1042',
        job_id: 'job-bi-001',
        evaluation_version: 1,
        override_rating: 'STRONG_FIT',
        reason_code: 'PORTFOLIO_STRONGER_THAN_CV',
        overridden_by: 'user-rec-001',
        actor_role: 'RECRUITER',
        audit_log_id: 'audit-1',
        correlation_id: 'corr-3',
        occurred_at: '2026-12-29T09:30:00Z',
      },
    ];

    for (const evt of events) {
      expect(Dev16DomainEventSchema.safeParse(evt).success).toBe(true);
    }

    // Strict zero-PII enforcement: adding candidate_name / email / cv_text / phone fails
    expect(
      SkillGapCompletedEventSchema.safeParse({
        ...events[0],
        candidate_name: 'John Doe',
      }).success,
    ).toBe(false);
    expect(
      EvaluationCompletedEventSchema.safeParse({
        ...events[1],
        email: 'candidate@example.com',
      }).success,
    ).toBe(false);
    expect(
      EvaluationLowConfidenceEventSchema.safeParse({
        ...events[2],
        cv_text: 'Raw resume content',
      }).success,
    ).toBe(false);
    expect(
      EvaluationOverriddenEventSchema.safeParse({
        ...events[3],
        phone: '+94771234567',
      }).success,
    ).toBe(false);
  });
});

describe('OpenAPI 3.1.0 Contract Synchronization', () => {
  it('parses dev16-evaluations-openapi.json cleanly and validates every embedded example against Zod schemas', () => {
    const specPath = path.resolve(
      __dirname,
      '../../docs/api/dev16-evaluations-openapi.json',
    );
    const raw = fs.readFileSync(specPath, 'utf-8');
    const spec = JSON.parse(raw) as {
      openapi: string;
      components: {
        securitySchemes: Record<string, unknown>;
        responses: Record<string, { content: { 'application/json': { example: unknown } } }>;
      };
      paths: Record<
        string,
        Record<
          string,
          {
            requestBody?: { content: { 'application/json': { example: unknown } } };
            responses: Record<
              string,
              { content?: { 'application/json': { example?: unknown } } }
            >;
          }
        >
      >;
    };

    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.components.securitySchemes)).toEqual(
      expect.arrayContaining(['BearerAuth', 'ServiceJWT']),
    );

    const expectedPaths = [
      '/api/jobs/{id}/rankings',
      '/api/evaluations/{id}',
      '/api/evaluations/{id}/history',
      '/api/evaluations/{id}/override',
      '/api/evaluations/{id}/questions/{qid}',
      '/api/applications/{id}/assessment-summary',
      '/api/jobs/{id}/rankings/rescore',
      '/api/evaluations/meta/reason-codes',
      '/internal/v1/evaluations/result',
    ];
    expect(Object.keys(spec.paths)).toEqual(expect.arrayContaining(expectedPaths));

    // Validate all reusable error response examples
    for (const resp of Object.values(spec.components.responses)) {
      expect(
        ApiErrorResponseSchema.safeParse(resp.content['application/json'].example).success,
      ).toBe(true);
    }

    // Validate every endpoint example against its exact Zod schema
    const rankingsEx =
      spec.paths['/api/jobs/{id}/rankings'].get.responses['200'].content?.['application/json']
        .example;
    const parsedRankings = RankedLeaderboardSchema.parse(rankingsEx);
    expect(parsedRankings.items[0].candidate_label).toBe('Candidate #C-1042');
    expect(parsedRankings.items[0].composite_compatibility_score).toBe(84.6);

    const evalEx =
      spec.paths['/api/evaluations/{id}'].get.responses['200'].content?.['application/json']
        .example;
    const parsedEval = CandidateEvaluationSchema.parse(evalEx);
    expect(parsedEval.composite_compatibility_score).toBe(84.6);
    expect(parsedEval.dimension_scores_json).toHaveLength(6);

    const historyEx =
      spec.paths['/api/evaluations/{id}/history'].get.responses['200'].content?.[
        'application/json'
      ].example;
    expect(EvaluationHistoryResponseSchema.safeParse(historyEx).success).toBe(true);

    const overrideRespEx =
      spec.paths['/api/evaluations/{id}/override'].post.responses['201'].content?.[
        'application/json'
      ].example;
    expect(EvaluationOverrideSchema.safeParse(overrideRespEx).success).toBe(true);

    const patchBodyEx =
      spec.paths['/api/evaluations/{id}/questions/{qid}'].patch.requestBody?.content[
        'application/json'
      ].example;
    expect(PatchQuestionBodySchema.safeParse(patchBodyEx).success).toBe(true);

    const summaryEx =
      spec.paths['/api/applications/{id}/assessment-summary'].get.responses['200'].content?.[
        'application/json'
      ].example;
    const parsedSummary = AssessmentSummaryResponseSchema.parse(summaryEx);
    expect(parsedSummary.ai_semantic_match?.composite_score).toBe(84.6);
    expect(parsedSummary.human_panel_assessment?.average_rating).toBe(4.4);

    const rescoreEx =
      spec.paths['/api/jobs/{id}/rankings/rescore'].post.responses['202'].content?.[
        'application/json'
      ].example;
    expect(RescoreJobRankingsResponseSchema.safeParse(rescoreEx).success).toBe(true);

    const reasonCodesEx =
      spec.paths['/api/evaluations/meta/reason-codes'].get.responses['200'].content?.[
        'application/json'
      ].example;
    expect(ReasonCodesResponseSchema.safeParse(reasonCodesEx).success).toBe(true);

    const internalReqEx =
      spec.paths['/internal/v1/evaluations/result'].post.requestBody?.content['application/json']
        .example;
    expect(InternalEvaluationResultBodySchema.safeParse(internalReqEx).success).toBe(true);

    const internalAckEx =
      spec.paths['/internal/v1/evaluations/result'].post.responses['201'].content?.[
        'application/json'
      ].example;
    expect(InternalEvaluationResultAckSchema.safeParse(internalAckEx).success).toBe(true);
  });
});
