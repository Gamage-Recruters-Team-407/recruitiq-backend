import { describe, expect, it } from 'vitest';
import {
  applyBlindFilterToAssessmentSummary,
  applyBlindFilterToEvaluation,
  applyBlindFilterToHistory,
  applyBlindFilterToLeaderboardItem,
  isUnmaskStageReached,
  resolveBlindVisibility,
  sanitizeBlindFreeText,
  STAGE_PROGRESSION,
  type CandidateIdentityMetadata,
} from '../../src/modules/evaluations/evaluations.blind-filter';
import type {
  AssessmentSummaryResponse,
  CandidateEvaluation,
  EvaluationHistoryResponse,
  RankedCandidate,
  TenantPolicyConfig,
} from '../../src/modules/evaluations/evaluations.types';
import { DIMENSION_KEYS } from '../../src/modules/evaluations/evaluations.validation';

const BLIND_STRICT_POLICY: TenantPolicyConfig = {
  tenant_id: 'tenant-medcore-002',
  policy_version: '1.0.0',
  blind_mode_enabled: true,
  blind_policy_version: 'blind-v1.0',
  unmask_stage: 'SHORTLISTED',
  strict_academic_anonymization: true,
  confidence_alert_threshold: 0.7,
  dimension_score_scale: 'ZERO_TO_100',
  mandatory_penalty_cap_enabled: true,
  mandatory_penalty_cap_score: 69,
  interview_questions_enabled: true,
  hiring_manager_override_allowed: true,
  model_registry: null,
};

const OPEN_POLICY: TenantPolicyConfig = {
  ...BLIND_STRICT_POLICY,
  tenant_id: 'tenant-acme-001',
  blind_mode_enabled: false,
  blind_policy_version: null,
  strict_academic_anonymization: false,
};

const CANDIDATE_IDENTITY: CandidateIdentityMetadata = {
  displayName: 'Dr. Ananya Fernando',
  email: 'ananya.fernando@medcore.org',
  phone: '+94 77-888-9900',
  academicInstitutions: ['University of Colombo', 'Harvard Medical School'],
  graduationYears: [2016, '2019'],
};

function makeLeakyEvaluation(): CandidateEvaluation {
  return {
    evaluation_id: 'eval-blind-1',
    tenant_id: 'tenant-medcore-002',
    application_id: 'app-hc-001',
    job_id: 'job-hc-003',
    match_id: 'match-hc-001',
    gap_report_id: 'gap-hc-001',
    cv_snapshot_id: 'cv-hc-001',
    requirement_version: 1,
    scoring_policy_version: '1.0.0',
    evaluation_version: 1,
    status: 'COMPLETED',
    rank_position: 1,
    composite_compatibility_score: 87.9,
    match_tier: 'STRONG_FIT',
    rank_components_json: {
      semantic_composite_score: 87.9,
      mandatory_coverage_ratio: 1,
      readiness_index_score: 91,
      proficiency_depth_score: 90,
      rerank_score: 0.91,
      rerank_alpha: 0.15,
      penalty_cap_applied: false,
      penalty_cap_value: null,
      tiebreak_version: '1.0.0',
      tiebreak_keys: [87.9, 4, 91, 0.91, 'app-hc-001'],
    },
    candidate_label: 'Candidate #A-8492',
    candidate_display_name: 'Dr. Ananya Fernando',
    executive_summary:
      'Dr. Ananya Fernando (ananya.fernando@medcore.org, +94 77-888-9900) graduated from University of Colombo in 2016 and Harvard Medical School (2019). Strong CDISC SDTM track record.',
    dimension_scores_json: DIMENSION_KEYS.map((dimension) => ({
      dimension,
      score: 88,
      scale: 'ZERO_TO_100',
      explanation: `Ananya Fernando demonstrated excellence from University of Colombo (2016) in ${dimension}.`,
      evidence_refs: [
        {
          evidence_id: 'ev-1',
          cv_section: 'education',
          verbatim_snippet: 'Graduated from University of Colombo in 2016; contact ananya.fernando@medcore.org',
        },
      ],
    })),
    strengths_json: [
      {
        text: 'Fernando led Medidata Rave EDC trials after graduating in 2019.',
        evidence_refs: ['ev-1'],
      },
    ],
    risks_and_flags_json: {
      risks: [{ text: 'Minor certification gap for Ananya.', severity: 'MINOR', evidence_refs: [] }],
      verification_flags: [
        {
          flag_type: 'VERIFY',
          text: 'Confirm University of Colombo thesis scope via +94 77-888-9900.',
          evidence_refs: [],
        },
      ],
    },
    proficiency_inferences_json: [
      {
        skill_id: 'skill-cdisc',
        skill_name: 'CDISC SDTM',
        target_level: 'EXPERT_LEAD',
        inferred_level: 'EXPERT_LEAD',
        recency_tag: 'RECENT_<=2Y',
        evidence_status: 'VERIFIED_IN_CV',
        justification: 'Ananya led SDTM mapping after 2016.',
        confidence: 'HIGH',
      },
    ],
    suggested_questions_json: [
      {
        id: 'q-hc-1',
        question: 'Ask Fernando about Pinnacle 21 validation at Harvard Medical School.',
        target_skill: 'CDISC SDTM',
        rationale: 'Verify technical depth.',
        strong_answer_indicators: ['Explains CDISC SDTM rules clearly'],
        status: 'SUGGESTED',
      },
    ],
    evaluation_confidence: 0.94,
    confidence_band: 'HIGH',
    low_confidence_alert_flag: false,
    confidence_reasons: ['Rich verified CV narrative.'],
    comparative_delta_attributes: {
      rank_percentile: 100,
      score_vs_job_median: 14.2,
      score_vs_top_candidate: 0,
      mandatory_coverage_pct: 100,
      critical_gap_count: 0,
      moderate_gap_count: 0,
      minor_gap_count: 1,
      top_differentiators: ['Ananya brings strong clinical leadership'],
      key_tradeoffs: ['Graduated in 2019 from Harvard Medical School'],
    },
    blind_mode_applied: true,
    blind_policy_version: 'blind-v1.0',
    prompt_model_version: 'fake-eval-llm-v1.0@1.0.0',
    prompt_hash: 'a'.repeat(64),
    reranker_version: 'cross-encoder/ms-marco-MiniLM-L-6-v2',
    schema_version: '1.0.0',
    human_override_flag: false,
    latest_override: {
      override_id: 'ovr-1',
      evaluation_id: 'eval-blind-1',
      tenant_id: 'tenant-medcore-002',
      override_rating: 'STRONG_FIT',
      reason_code: 'DOMAIN_NUANCE_MISSED_BY_AI',
      commentary: 'Spoke with Ananya Fernando at ananya.fernando@medcore.org about University of Colombo research.',
      overridden_by: 'rec-1',
      actor_role: 'RECRUITER',
      overridden_at: '2026-12-30T08:00:00Z',
      audit_log_id: 'audit-1',
    },
    idempotency_key: 'app-hc-001:cv-hc-001:1:1.0.0',
    locked_at: null,
    created_at: '2026-12-30T07:00:00Z',
  };
}

describe('DEV-16 Server-Side Blind Screening Filter (FR-EVL-006, AC-015)', () => {
  it('evaluates isUnmaskStageReached accurately across STAGE_PROGRESSION and fails closed on unknown/missing stages', () => {
    expect(STAGE_PROGRESSION).toContain('SHORTLISTED');
    expect(isUnmaskStageReached('APPLIED', 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached('SCREENING', 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached('AI_REVIEW', 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached('SHORTLISTED', 'SHORTLISTED')).toBe(true);
    expect(isUnmaskStageReached('shortlisted', 'SHORTLISTED')).toBe(true);
    expect(isUnmaskStageReached('  interview_panel  ', 'shortlisted')).toBe(true);
    expect(isUnmaskStageReached('HIRED', 'OFFER')).toBe(true);

    // Fail closed on missing or unrecognized stages
    expect(isUnmaskStageReached(null, 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached(undefined, 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached('SHORTLISTED', null)).toBe(false);
    expect(isUnmaskStageReached('CUSTOM_UNKNOWN_STAGE', 'SHORTLISTED')).toBe(false);
    expect(isUnmaskStageReached('SHORTLISTED', 'NON_EXISTENT_STAGE')).toBe(false);
  });

  it('resolves blind visibility strictly by role, stage, and policy (SUPER_ADMIN & CANDIDATE never unmasked)', () => {
    // Blind enabled, pre-unmask stage
    expect(resolveBlindVisibility('RECRUITER', 'SCREENING', BLIND_STRICT_POLICY)).toEqual({
      blindActive: true,
      academicMasked: true,
      canViewUnmaskedPii: false,
      unmaskStage: 'SHORTLISTED',
    });

    // Blind enabled, post-unmask stage -> staff unmasked, SUPER_ADMIN & CANDIDATE still blocked
    for (const staffRole of ['RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'COMPANY_ADMIN'] as const) {
      expect(resolveBlindVisibility(staffRole, 'SHORTLISTED', BLIND_STRICT_POLICY)).toEqual({
        blindActive: false,
        academicMasked: false,
        canViewUnmaskedPii: true,
        unmaskStage: 'SHORTLISTED',
      });
    }

    for (const restricted of ['SUPER_ADMIN', 'CANDIDATE'] as const) {
      expect(resolveBlindVisibility(restricted, 'HIRED', BLIND_STRICT_POLICY)).toEqual({
        blindActive: true,
        academicMasked: true,
        canViewUnmaskedPii: false,
        unmaskStage: 'SHORTLISTED',
      });
      // Even when blind_mode_enabled is false, SUPER_ADMIN & CANDIDATE never get canViewUnmaskedPii
      expect(resolveBlindVisibility(restricted, 'HIRED', OPEN_POLICY).canViewUnmaskedPii).toBe(
        false,
      );
    }
  });

  it('physically omits candidate_display_name, scrubs PII & strict academic info, and strips SUPER_ADMIN questions', () => {
    const raw = makeLeakyEvaluation();

    // 1. Pre-unmask blind evaluation for RECRUITER
    const blindRec = applyBlindFilterToEvaluation(raw, {
      actorRole: 'RECRUITER',
      currentStage: 'SCREENING',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });

    expect('candidate_display_name' in blindRec).toBe(false);
    expect(blindRec.blind_mode_applied).toBe(true);
    expect(blindRec.academic_masked).toBe(true);
    expect(blindRec.unmask_stage).toBe('SHORTLISTED');

    const serialized = JSON.stringify(blindRec).toLowerCase();
    for (const leak of [
      'ananya',
      'fernando',
      'ananya.fernando@medcore.org',
      'medcore.org',
      '77-888-9900',
      'university of colombo',
      'harvard medical school',
      '2016',
      '2019',
    ]) {
      expect(serialized, `Unexpected blind leak '${leak}'`).not.toContain(leak);
    }
    expect(blindRec.executive_summary).toContain('Hidden by policy');
    expect(blindRec.suggested_questions_json).toHaveLength(1);

    // 2. Post-unmask stage for RECRUITER -> reveals candidate_display_name
    const unmaskedRec = applyBlindFilterToEvaluation(raw, {
      actorRole: 'RECRUITER',
      currentStage: 'INTERVIEW',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect(unmaskedRec.candidate_display_name).toBe('Dr. Ananya Fernando');
    expect(unmaskedRec.blind_mode_applied).toBe(false);
    expect(unmaskedRec.academic_masked).toBe(false);

    // 3. SUPER_ADMIN at post-unmask stage -> STILL physically omits candidate_display_name AND strips suggested_questions_json to []
    const saEval = applyBlindFilterToEvaluation(raw, {
      actorRole: 'SUPER_ADMIN',
      currentStage: 'HIRED',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect('candidate_display_name' in saEval).toBe(false);
    expect(saEval.suggested_questions_json).toEqual([]);

    const saOpenEval = applyBlindFilterToEvaluation(raw, {
      actorRole: 'SUPER_ADMIN',
      currentStage: 'HIRED',
      policy: OPEN_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect('candidate_display_name' in saOpenEval).toBe(false);
    expect(saOpenEval.suggested_questions_json).toEqual([]);
  });

  it('applies blind filter cleanly to LeaderboardItem, HistoryResponse, and AssessmentSummaryResponse', () => {
    const row: RankedCandidate = {
      rank_position: 1,
      evaluation_id: 'eval-blind-1',
      application_id: 'app-hc-001',
      candidate_label: 'Candidate #A-8492',
      candidate_display_name: 'Dr. Ananya Fernando',
      status: 'COMPLETED',
      composite_compatibility_score: 87.9,
      match_tier: 'STRONG_FIT',
      mandatory_met_count: 4,
      mandatory_total_count: 4,
      critical_cnt: 0,
      moderate_cnt: 0,
      minor_cnt: 1,
      readiness_index_score: 91,
      readiness_tier: 'ROLE_READY',
      current_stage: 'SCREENING',
      evaluation_confidence: 0.94,
      confidence_band: 'HIGH',
      low_confidence_alert_flag: false,
      human_override_flag: false,
      outdated_benchmark: false,
      blind_mode_applied: true,
      comparative_delta_attributes: {
        mandatory_coverage_pct: 100,
        critical_gap_count: 0,
        moderate_gap_count: 0,
        minor_gap_count: 1,
        top_differentiators: ['Ananya excels at University of Colombo'],
        key_tradeoffs: [],
      },
    };

    const blindRow = applyBlindFilterToLeaderboardItem(row, {
      actorRole: 'RECRUITER',
      currentStage: 'SCREENING',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect('candidate_display_name' in blindRow).toBe(false);
    expect(JSON.stringify(blindRow).toLowerCase()).not.toContain('ananya');
    expect(JSON.stringify(blindRow).toLowerCase()).not.toContain('university of colombo');

    const unmaskedRow = applyBlindFilterToLeaderboardItem(row, {
      actorRole: 'HIRING_MANAGER',
      currentStage: 'SHORTLISTED',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect(unmaskedRow.candidate_display_name).toBe('Dr. Ananya Fernando');

    const history: EvaluationHistoryResponse = {
      evaluation_id: 'eval-blind-1',
      application_id: 'app-hc-001',
      tenant_id: 'tenant-medcore-002',
      candidate_label: 'Candidate #A-8492',
      is_locked: false,
      locked_at: null,
      versions: [],
      overrides: [
        {
          override_id: 'ovr-1',
          evaluation_id: 'eval-blind-1',
          tenant_id: 'tenant-medcore-002',
          override_rating: 'STRONG_FIT',
          reason_code: 'SCREENING_CALL_CLARIFICATION',
          commentary: 'Called Ananya Fernando at +94 77-888-9900 regarding University of Colombo.',
          overridden_by: 'rec-1',
          actor_role: 'RECRUITER',
          overridden_at: '2026-12-30T08:00:00Z',
          audit_log_id: 'audit-1',
        },
      ],
    };
    const blindHistory = applyBlindFilterToHistory(history, {
      actorRole: 'RECRUITER',
      currentStage: 'SCREENING',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect(JSON.stringify(blindHistory).toLowerCase()).not.toContain('ananya');
    expect(JSON.stringify(blindHistory).toLowerCase()).not.toContain('77-888-9900');
    expect(JSON.stringify(blindHistory).toLowerCase()).not.toContain('university of colombo');

    const summary: AssessmentSummaryResponse = {
      application_id: 'app-hc-001',
      tenant_id: 'tenant-medcore-002',
      job_id: 'job-hc-003',
      candidate_label: 'Candidate #A-8492',
      candidate_display_name: 'Dr. Ananya Fernando',
      current_stage: 'SCREENING',
      blind_mode_applied: true,
      unmask_stage: 'SHORTLISTED',
      advisory_disclaimer: 'Never blended.',
      ai_semantic_match: null,
      ai_evaluation_summary: null,
      ai_skill_gap_readiness: null,
      human_panel_assessment: {
        origin: 'HUMAN_PANEL',
        source_module: 'DEV-21',
        completed_interviews_count: 1,
        average_rating: 4.5,
        score_scale_min: 1,
        score_scale_max: 5,
        recommendation_summary: 'Ananya Fernando was strong; email ananya.fernando@medcore.org.',
        dimension_averages: { clinical_depth: 4.5 },
        last_submitted_at: '2026-12-30T09:00:00Z',
      },
    };
    const blindSummary = applyBlindFilterToAssessmentSummary(summary, {
      actorRole: 'RECRUITER',
      currentStage: 'SCREENING',
      policy: BLIND_STRICT_POLICY,
      candidateIdentity: CANDIDATE_IDENTITY,
    });
    expect('candidate_display_name' in blindSummary).toBe(false);
    expect(JSON.stringify(blindSummary).toLowerCase()).not.toContain('ananya');
    expect(JSON.stringify(blindSummary).toLowerCase()).not.toContain('medcore.org');

    // sanitizeBlindFreeText handles name-derived email without leaking domain
    const scrubbed = sanitizeBlindFreeText(
      'Contact Ananya Fernando at ananya.fernando@medcore.org (University of Colombo, 2016).',
      { blindActive: true, academicMasked: true, candidateIdentity: CANDIDATE_IDENTITY },
    );
    expect(scrubbed).not.toContain('medcore.org');
    expect(scrubbed).not.toContain('Ananya');
    expect(scrubbed).toContain('Hidden by policy');
  });
});
