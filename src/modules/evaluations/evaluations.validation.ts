// DEV-16 | evaluations | Zod v4 validation schemas (SRS §11.6, §12, §12.5, §12.6, §13.5, AI-SPEC-05)
// 100% wire-format parity with ai-service/app/modules/candidate_ranking/schemas/
import { z } from 'zod';

// ============================================================================
// Primitive & Common Validators
// ============================================================================

/**
 * Accepts MongoDB 24-hex ObjectId strings (e.g., 507f1f77bcf86cd799439011),
 * RFC 4122 UUIDs, and deterministic non-empty entity identifiers used in tests
 * and synthetic fixtures (e.g., job-bi-001, app-c-1042, tenant-acme-001).
 */
export const EntityIdSchema = z
  .string()
  .trim()
  .min(1, 'Identifier must not be empty')
  .max(128, 'Identifier exceeds maximum length of 128')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/,
    'Identifier contains invalid characters',
  );

export const UuidSchema = z.uuid();

/**
 * Accepts ISO-8601 timestamps with either `Z` or explicit UTC offsets (`+00:00`),
 * matching Python Pydantic `datetime.isoformat()` and MongoDB ISODate / ISO-8601 UTC timestamps.
 */
export const IsoDateTimeSchema = z.iso.datetime({ offset: true });

export const Score0To100Schema = z.number().min(0).max(100);

export const Confidence0To1Schema = z.number().min(0).max(1);

export const CosineScoreSchema = z.number().min(0).max(1);

/**
 * Safe boolean query-parameter parser.
 * Avoids `z.coerce.boolean()` pitfall where `"false"` coerces to `true`.
 */
export const QueryBooleanSchema = z.union([
  z.boolean(),
  z.enum(['true', 'false', '1', '0']).transform((val) => val === 'true' || val === '1'),
]);

export const ReasonCodeValueSchema = z
  .string()
  .trim()
  .min(2, 'Reason code must be at least 2 characters')
  .max(64, 'Reason code exceeds maximum length of 64')
  .regex(/^[A-Z][A-Z0-9_]*$/, 'Reason code must be UPPER_SNAKE_CASE');

// ============================================================================
// Authoritative Enums (Exact parity with Python schemas/enums.py & SRS)
// ============================================================================

export const MATCH_TIERS = [
  'STRONG_FIT',
  'GOOD_FIT',
  'PARTIAL_FIT',
  'LOW_FIT',
] as const;
export const MatchTierSchema = z.enum(MATCH_TIERS);

export const MATCH_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'FALLBACK_COMPLETED',
  'OUTDATED_BENCHMARK',
  'FAILED',
] as const;
export const MatchStatusSchema = z.enum(MATCH_STATUSES);

export const EVALUATION_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'COMPLETED',
  'FALLBACK_COMPLETED',
  'OUTDATED_BENCHMARK',
  'FAILED',
] as const;
export const EvaluationStatusSchema = z.enum(EVALUATION_STATUSES);

export const ENGINE_MODES = ['SEMANTIC_AI', 'RULE_FALLBACK'] as const;
export const EngineModeSchema = z.enum(ENGINE_MODES);

export const EVIDENCE_MATCH_TYPES = ['EXACT', 'SEMANTIC', 'PARTIAL'] as const;
export const EvidenceMatchTypeSchema = z.enum(EVIDENCE_MATCH_TYPES);

export const READINESS_TIERS = [
  'ROLE_READY',
  'NEAR_READY_TRAINABLE',
  'DEVELOPING_FIT',
  'SIGNIFICANT_GAP',
] as const;
export const ReadinessTierSchema = z.enum(READINESS_TIERS);

export const GAP_STATUSES = [
  'FULLY_MET',
  'TRANSFERABLE_ADJACENT',
  'PROFICIENCY_DEFICIT',
  'MISSING',
] as const;
export const GapStatusSchema = z.enum(GAP_STATUSES);

export const GAP_SEVERITY_TIERS = ['CRITICAL', 'MODERATE', 'MINOR'] as const;
export const GapSeverityTierSchema = z.enum(GAP_SEVERITY_TIERS);

export const RAMP_UP_ESTIMATES = ['SHORT', 'MEDIUM', 'LONG'] as const;
export const RampUpEstimateSchema = z.enum(RAMP_UP_ESTIMATES);

export const PROFICIENCY_LEVELS = [
  'BEGINNER_FAMILIAR',
  'INTERMEDIATE_WORKING',
  'ADVANCED_PROFICIENT',
  'EXPERT_LEAD',
] as const;
export const ProficiencyLevelSchema = z.enum(PROFICIENCY_LEVELS);

export const EVIDENCE_STATUSES = [
  'VERIFIED_IN_CV',
  'NOT_EVIDENCED_IN_CV',
  'CONFIRMED_MISSING',
] as const;
export const EvidenceStatusSchema = z.enum(EVIDENCE_STATUSES);

export const CONFIDENCE_BANDS = ['HIGH', 'MEDIUM', 'LOW'] as const;
export const ConfidenceBandSchema = z.enum(CONFIDENCE_BANDS);

export const OVERRIDE_RATINGS = [
  'STRONG_FIT',
  'GOOD_FIT',
  'HOLD',
  'NOT_SUITABLE',
] as const;
export const OverrideRatingSchema = z.enum(OVERRIDE_RATINGS);

export const QUESTION_STATUSES = [
  'SUGGESTED',
  'ADOPTED',
  'EDITED',
  'DISMISSED',
] as const;
export const QuestionStatusSchema = z.enum(QUESTION_STATUSES);

export const QUESTION_PATCH_STATUSES = [
  'ADOPTED',
  'EDITED',
  'DISMISSED',
] as const;
export const QuestionPatchStatusSchema = z.enum(QUESTION_PATCH_STATUSES);

export const DIMENSION_KEYS = [
  'CORE_TECHNICAL_COMPETENCE',
  'PRACTICAL_EXPERIENCE_DEPTH',
  'SENIORITY_LEADERSHIP_FIT',
  'DOMAIN_INDUSTRY_ALIGNMENT',
  'ACADEMIC_CERTIFICATION_READINESS',
  'CAREER_PROGRESSION_CONSISTENCY',
] as const;
export const DimensionKeySchema = z.enum(DIMENSION_KEYS);

export const SCORE_SCALES = ['ZERO_TO_100', 'ONE_TO_FIVE'] as const;
export const ScoreScaleSchema = z.enum(SCORE_SCALES);

export const ACTOR_ROLES = [
  'CANDIDATE',
  'RECRUITER',
  'HIRING_MANAGER',
  'INTERVIEWER',
  'COMPANY_ADMIN',
  'SUPER_ADMIN',
] as const;
export const ActorRoleSchema = z.enum(ACTOR_ROLES);

export const LEADERBOARD_SORT_FIELDS = [
  'rank',
  'score',
  'confidence',
  'readiness',
] as const;
export const LeaderboardSortFieldSchema = z.enum(LEADERBOARD_SORT_FIELDS);

export const SORT_ORDERS = ['asc', 'desc'] as const;
export const SortOrderSchema = z.enum(SORT_ORDERS);

export const EVALUATION_TRIGGERS = [
  'INITIAL_EVALUATION',
  'NEW_CV_SNAPSHOT',
  'REQUIREMENT_CHANGED',
  'POLICY_CHANGED',
  'MANUAL_RESCORE',
] as const;
export const EvaluationTriggerSchema = z.enum(EVALUATION_TRIGGERS);

export const STANDARD_REASON_CODES = [
  'DOMAIN_NUANCE_MISSED_BY_AI',
  'PORTFOLIO_STRONGER_THAN_CV',
  'CV_OVERSTATED_ACTUAL_SKILL',
  'NON_STANDARD_CAREER_PATH',
  'SCREENING_CALL_CLARIFICATION',
  'TRANSFERABLE_EXPERIENCE_RELEVANT',
  'INTERNAL_REFERRAL_CONTEXT',
  'OCR_OR_PARSING_DEFECT',
  'OTHER_DOCUMENTED_RATIONALE',
] as const;
export const StandardReasonCodeSchema = z.enum(STANDARD_REASON_CODES);

// ============================================================================
// Upstream DTO Schemas (DEV-15, DEV-17, DEV-06, DEV-14, DEV-21)
// ============================================================================

export const AppliedWeightsSchema = z
  .object({
    skills: z.number().int().min(0).max(100),
    experience: z.number().int().min(0).max(100),
    domain: z.number().int().min(0).max(100),
    education: z.number().int().min(0).max(100),
  })
  .strict()
  .refine((w) => w.skills + w.experience + w.domain + w.education === 100, {
    message: 'Applied pillar weights must be non-negative integers summing to 100',
  });

export const EvidenceItemSchema = z
  .object({
    evidence_id: EntityIdSchema.nullable().optional(),
    job_skill: z.string().trim().min(1).max(200),
    match_type: EvidenceMatchTypeSchema,
    cv_section: z.string().trim().min(1).max(120),
    verbatim_snippet: z.string().trim().min(1).max(1000),
    source_label: z.string().trim().min(1).max(120).optional(),
    similarity_score: CosineScoreSchema.nullable().optional(),
  })
  .strict();

export const SemanticMatchResultSchema = z
  .object({
    match_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    cv_snapshot_id: EntityIdSchema,
    composite_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    score_skills: Score0To100Schema,
    score_exp: Score0To100Schema,
    score_domain: Score0To100Schema,
    score_edu: Score0To100Schema,
    applied_weights_json: AppliedWeightsSchema,
    semantic_cosine_score: CosineScoreSchema,
    mandatory_met_count: z.number().int().min(0),
    mandatory_total_count: z.number().int().min(0),
    confidence_score: Confidence0To1Schema,
    evidence_items_json: z.array(EvidenceItemSchema),
    model_version: z.string().trim().min(1).max(128),
    engine_mode: EngineModeSchema,
    match_status: MatchStatusSchema,
    computed_at: IsoDateTimeSchema,
  })
  .strict()
  .refine((data) => data.mandatory_met_count <= data.mandatory_total_count, {
    message: 'mandatory_met_count cannot exceed mandatory_total_count',
    path: ['mandatory_met_count'],
  });

export const UpskillingPlanSchema = z.object({
  learning_topics: z.array(z.string().trim().min(1).max(300)).optional(),
  practical_projects: z.array(z.string().trim().min(1).max(300)).optional(),
  certification_targets: z.array(z.string().trim().min(1).max(200)).optional(),
  recommended_pathway: z.string().trim().min(1).max(1000).optional(),
});

export const SkillGapItemSchema = z
  .object({
    gap_item_id: EntityIdSchema,
    canonical_skill_id: EntityIdSchema,
    skill_name: z.string().trim().min(1).max(200).nullable().optional(),
    is_mandatory: z.boolean().default(false),
    gap_status: GapStatusSchema,
    target_level: ProficiencyLevelSchema,
    actual_level: ProficiencyLevelSchema.nullable(),
    severity_tier: GapSeverityTierSchema.nullable(),
    ramp_up_est: RampUpEstimateSchema.nullable(),
    transferable_from_skill: z.string().trim().min(1).max(200).nullable().optional(),
    upskilling_plan_json: UpskillingPlanSchema.nullable().optional(),
  })
  .strict();

export const SkillGapReportSchema = z
  .object({
    gap_report_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema.nullable(),
    candidate_id: EntityIdSchema,
    job_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    readiness_index_score: Score0To100Schema,
    readiness_tier: ReadinessTierSchema,
    mandatory_coverage_pct: Score0To100Schema,
    critical_cnt: z.number().int().min(0),
    moderate_cnt: z.number().int().min(0),
    minor_cnt: z.number().int().min(0),
    candidate_visible_at: IsoDateTimeSchema.nullable(),
    gap_items: z.array(SkillGapItemSchema),
    computed_at: IsoDateTimeSchema,
  })
  .strict();

export const ModelRegistryConfigSchema = z
  .object({
    llm_provider: z.string().trim().min(1).max(64),
    llm_model_version: z.string().trim().min(1).max(128),
    reranker_model_version: z.string().trim().min(1).max(128),
    prompt_template_version: z.string().trim().min(1).max(64),
    kill_switch_active: z.boolean().default(false),
    ranking_enabled: z.boolean().default(true),
    evaluation_enabled: z.boolean().default(true),
    zero_retention_approved: z.boolean().default(false),
  })
  .strict();

export const TenantPolicyConfigSchema = z
  .object({
    tenant_id: EntityIdSchema,
    policy_version: z.string().trim().min(1).max(64),
    blind_mode_enabled: z.boolean().default(false),
    blind_policy_version: z.string().trim().min(1).max(64).nullable().optional(),
    unmask_stage: z.string().trim().min(1).max(64).default('SHORTLISTED'),
    strict_academic_anonymization: z.boolean().default(false),
    confidence_alert_threshold: Confidence0To1Schema.default(0.7),
    dimension_score_scale: ScoreScaleSchema.default('ZERO_TO_100'),
    mandatory_penalty_cap_enabled: z.boolean().default(true),
    mandatory_penalty_cap_score: Score0To100Schema.default(69),
    interview_questions_enabled: z.boolean().default(true),
    hiring_manager_override_allowed: z.boolean().default(true),
    model_registry: ModelRegistryConfigSchema.nullable().optional(),
  })
  .strict();

export const ApplicationStageContextSchema = z
  .object({
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    candidate_id: EntityIdSchema,
    current_stage: z.string().trim().min(1).max(64),
    is_final_decision: z.boolean().default(false),
    finalized_at: IsoDateTimeSchema.nullable(),
    assigned_recruiter_ids: z.array(EntityIdSchema).default([]),
    assigned_hiring_manager_ids: z.array(EntityIdSchema).default([]),
    assigned_interviewer_ids: z.array(EntityIdSchema).default([]),
  })
  .strict();

export const PanelScorecardSummarySchema = z
  .object({
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema,
    completed_interviews_count: z.number().int().min(0),
    average_rating: z.number().min(1).max(5).nullable(),
    recommendation_summary: z.string().trim().max(500).nullable().optional(),
    dimension_averages: z.record(z.string(), z.number().min(1).max(5)).default({}),
    last_submitted_at: IsoDateTimeSchema.nullable(),
  })
  .strict();

// ============================================================================
// DEV-16 Core Domain DTO Schemas (SRS §12.5 & AI-SPEC-05)
// ============================================================================

export const RoleCapabilitiesSchema = z
  .object({
    can_view_scorecard: z.boolean(),
    can_view_questions: z.boolean(),
    can_edit_questions: z.boolean(),
    can_override: z.boolean(),
    can_view_history: z.boolean(),
    can_rescore: z.boolean(),
    can_view_unmasked_pii: z.boolean(),
    is_audit_only: z.boolean(),
  })
  .strict();

export const EvidenceReferenceSchema = z
  .object({
    evidence_id: EntityIdSchema,
    cv_section: z.string().trim().min(1).max(120),
    verbatim_snippet: z.string().trim().min(1).max(1000),
    source_label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

/**
 * Supports either raw evidence chunk IDs emitted by the Python AI service (`list[str]`)
 * or hydrated verbatim evidence reference objects returned to the UI EvidenceDrawer.
 */
export const EvidenceRefItemSchema = z.union([
  z.string().trim().min(1).max(200),
  EvidenceReferenceSchema,
]);

export const RankComponentsSchema = z
  .object({
    semantic_composite_score: Score0To100Schema,
    mandatory_coverage_ratio: CosineScoreSchema,
    readiness_index_score: Score0To100Schema,
    proficiency_depth_score: Score0To100Schema.nullable().optional(),
    rerank_score: CosineScoreSchema.nullable().optional(),
    rerank_alpha: Confidence0To1Schema.default(0.15),
    penalty_cap_applied: z.boolean().default(false),
    penalty_cap_value: Score0To100Schema.nullable().optional(),
    tiebreak_version: z.string().trim().min(1).max(32).default('1.0.0'),
    tiebreak_keys: z.array(z.union([z.number(), z.string()])).default([]),
  })
  .strict();

export const DimensionScoreSchema = z
  .object({
    dimension: DimensionKeySchema,
    label: z.string().trim().min(1).max(120).optional(),
    score: Score0To100Schema,
    scale: ScoreScaleSchema.default('ZERO_TO_100'),
    explanation: z.string().trim().min(1).max(1000),
    evidence_refs: z.array(EvidenceRefItemSchema).default([]),
  })
  .strict()
  .superRefine((dim, ctx) => {
    if (dim.scale === 'ONE_TO_FIVE' && (dim.score < 1 || dim.score > 5)) {
      ctx.addIssue({
        code: 'custom',
        path: ['score'],
        message: 'Dimension score must be between 1 and 5 when scale is ONE_TO_FIVE',
      });
    }
  });

export const StrengthItemSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
    evidence_refs: z.array(EvidenceRefItemSchema).default([]),
  })
  .strict();

export const RiskItemSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
    severity: GapSeverityTierSchema.default('MODERATE'),
    evidence_refs: z.array(EvidenceRefItemSchema).default([]),
  })
  .strict();

export const VerificationFlagSchema = z
  .object({
    flag_type: z.string().trim().min(1).max(100),
    text: z.string().trim().min(1).max(500),
    evidence_refs: z.array(EvidenceRefItemSchema).default([]),
  })
  .strict();

export const RisksAndFlagsSchema = z
  .object({
    risks: z.array(RiskItemSchema).default([]),
    verification_flags: z.array(VerificationFlagSchema).default([]),
  })
  .strict();

export const ProficiencyInferenceSchema = z
  .object({
    skill_id: EntityIdSchema,
    skill_name: z.string().trim().min(1).max(200).nullable().optional(),
    target_level: ProficiencyLevelSchema,
    inferred_level: ProficiencyLevelSchema.nullable(),
    recency_tag: z.string().trim().min(1).max(64),
    evidence_status: EvidenceStatusSchema,
    justification: z.string().trim().min(1).max(1000),
    confidence: ConfidenceBandSchema,
    evidence_refs: z.array(EvidenceRefItemSchema).optional(),
  })
  .strict();

export const SuggestedQuestionSchema = z
  .object({
    id: EntityIdSchema,
    question: z.string().trim().min(1).max(1000),
    target_skill: z.string().trim().min(1).max(200),
    rationale: z.string().trim().min(1).max(500),
    strong_answer_indicators: z.array(z.string().trim().min(1).max(400)).default([]),
    status: QuestionStatusSchema.default('SUGGESTED'),
  })
  .strict();

export const ComparativeDeltaAttributesSchema = z
  .object({
    rank_percentile: Score0To100Schema.nullable().optional(),
    score_vs_job_median: z.number().min(-100).max(100).nullable().optional(),
    score_vs_top_candidate: z.number().min(-100).max(0).nullable().optional(),
    mandatory_coverage_pct: Score0To100Schema.default(0),
    critical_gap_count: z.number().int().min(0).default(0),
    moderate_gap_count: z.number().int().min(0).default(0),
    minor_gap_count: z.number().int().min(0).default(0),
    top_differentiators: z.array(z.string().trim().min(1).max(300)).default([]),
    key_tradeoffs: z.array(z.string().trim().min(1).max(300)).default([]),
  })
  .strict();

export const EvaluationOverrideSchema = z
  .object({
    override_id: EntityIdSchema,
    evaluation_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    override_rating: OverrideRatingSchema,
    reason_code: ReasonCodeValueSchema,
    commentary: z.string().trim().max(2000).nullable(),
    overridden_by: EntityIdSchema,
    actor_role: ActorRoleSchema,
    overridden_at: IsoDateTimeSchema,
    audit_log_id: EntityIdSchema,
  })
  .strict();

export const CandidateEvaluationSchema = z
  .object({
    evaluation_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema.optional(),
    match_id: EntityIdSchema,
    gap_report_id: EntityIdSchema,
    cv_snapshot_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    scoring_policy_version: z.string().trim().min(1).max(64),
    evaluation_version: z.number().int().min(1),
    status: EvaluationStatusSchema,
    rank_position: z.number().int().min(1).nullable(),
    composite_compatibility_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    rank_components_json: RankComponentsSchema,
    candidate_label: z.string().trim().min(1).max(128),
    candidate_display_name: z.string().trim().min(1).max(200).optional(),
    executive_summary: z.string().max(3000),
    dimension_scores_json: z.array(DimensionScoreSchema),
    strengths_json: z.array(StrengthItemSchema).max(5),
    risks_and_flags_json: RisksAndFlagsSchema,
    proficiency_inferences_json: z.array(ProficiencyInferenceSchema),
    suggested_questions_json: z.array(SuggestedQuestionSchema),
    evaluation_confidence: Confidence0To1Schema,
    confidence_band: ConfidenceBandSchema,
    low_confidence_alert_flag: z.boolean(),
    confidence_reasons: z.array(z.string().trim().min(1).max(300)),
    comparative_delta_attributes: ComparativeDeltaAttributesSchema,
    blind_mode_applied: z.boolean(),
    blind_policy_version: z.string().trim().min(1).max(64).nullable(),
    unmask_stage: z.string().trim().min(1).max(64).nullable().optional(),
    academic_masked: z.boolean().optional(),
    prompt_model_version: z.string().trim().min(1).max(128),
    prompt_hash: z.string().trim().min(1).max(128),
    reranker_version: z.string().trim().min(1).max(128),
    schema_version: z.string().trim().min(1).max(32),
    human_override_flag: z.boolean(),
    latest_override: EvaluationOverrideSchema.nullable().optional(),
    capabilities: RoleCapabilitiesSchema.optional(),
    idempotency_key: z.string().trim().min(1).max(256),
    locked_at: IsoDateTimeSchema.nullable(),
    created_at: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((ev, ctx) => {
    const seen = new Set<string>();
    for (const dim of ev.dimension_scores_json) {
      if (seen.has(dim.dimension)) {
        ctx.addIssue({
          code: 'custom',
          path: ['dimension_scores_json'],
          message: `Duplicate rubric dimension key: ${dim.dimension}`,
        });
      }
      seen.add(dim.dimension);
    }

    if (ev.status === 'COMPLETED') {
      if (ev.executive_summary.trim().length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['executive_summary'],
          message: 'executive_summary must be non-empty when status is COMPLETED',
        });
      }
      if (seen.size !== DIMENSION_KEYS.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['dimension_scores_json'],
          message: `COMPLETED evaluation must include all ${DIMENSION_KEYS.length} distinct rubric dimensions`,
        });
      }
    }

    if (ev.blind_mode_applied && ev.candidate_display_name !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['candidate_display_name'],
        message: 'candidate_display_name must be omitted when blind_mode_applied is true (AC-015)',
      });
    }
  });

// ============================================================================
// Leaderboard, History, Assessment Summary, Reason Codes & Error DTO Schemas
// ============================================================================

export const RankedCandidateSchema = z
  .object({
    rank_position: z.number().int().min(1).nullable(),
    evaluation_id: EntityIdSchema,
    application_id: EntityIdSchema,
    candidate_label: z.string().trim().min(1).max(128),
    candidate_display_name: z.string().trim().min(1).max(200).optional(),
    status: EvaluationStatusSchema,
    composite_compatibility_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    mandatory_met_count: z.number().int().min(0),
    mandatory_total_count: z.number().int().min(0),
    critical_cnt: z.number().int().min(0),
    moderate_cnt: z.number().int().min(0).default(0),
    minor_cnt: z.number().int().min(0).default(0),
    readiness_index_score: Score0To100Schema,
    readiness_tier: ReadinessTierSchema,
    years_relevant_experience: z.number().min(0).max(80).nullable().optional(),
    current_stage: z.string().trim().min(1).max(64).optional(),
    evaluation_confidence: Confidence0To1Schema,
    confidence_band: ConfidenceBandSchema,
    low_confidence_alert_flag: z.boolean(),
    human_override_flag: z.boolean(),
    latest_override_rating: OverrideRatingSchema.nullable().optional(),
    outdated_benchmark: z.boolean().default(false),
    blind_mode_applied: z.boolean(),
    rank_components_json: RankComponentsSchema.optional(),
    comparative_delta_attributes: ComparativeDeltaAttributesSchema.optional(),
    locked_at: IsoDateTimeSchema.nullable().optional(),
    evaluated_at: IsoDateTimeSchema.optional(),
  })
  .strict()
  .superRefine((row, ctx) => {
    if (row.mandatory_met_count > row.mandatory_total_count) {
      ctx.addIssue({
        code: 'custom',
        path: ['mandatory_met_count'],
        message: 'mandatory_met_count cannot exceed mandatory_total_count',
      });
    }
    if (row.blind_mode_applied && row.candidate_display_name !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['candidate_display_name'],
        message: 'candidate_display_name must be omitted when blind_mode_applied is true (AC-015)',
      });
    }
  });

export const LeaderboardPaginationSchema = z
  .object({
    page: z.number().int().min(1),
    page_size: z.number().int().min(1).max(100),
    total_items: z.number().int().min(0),
    total_pages: z.number().int().min(0),
  })
  .strict();

export const LeaderboardAppliedFiltersSchema = z
  .object({
    sort: LeaderboardSortFieldSchema,
    order: SortOrderSchema,
    tier: MatchTierSchema.optional(),
    min_score: Score0To100Schema.optional(),
    max_critical_gaps: z.number().int().min(0).optional(),
    confidence: ConfidenceBandSchema.optional(),
    stage: z.string().trim().min(1).max(64).optional(),
    low_confidence_only: z.boolean().optional(),
  })
  .strict();

export const RankedLeaderboardSchema = z
  .object({
    job_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    scoring_policy_version: z.string().trim().min(1).max(64),
    reranker_version: z.string().trim().min(1).max(128).optional(),
    tiebreak_version: z.string().trim().min(1).max(32).optional(),
    blind_mode_applied: z.boolean(),
    unmask_stage: z.string().trim().min(1).max(64).nullable(),
    advisory_disclaimer: z.string().trim().min(1).max(300),
    pagination: LeaderboardPaginationSchema,
    applied_filters: LeaderboardAppliedFiltersSchema,
    items: z.array(RankedCandidateSchema),
    capabilities: RoleCapabilitiesSchema.optional(),
    computed_at: IsoDateTimeSchema,
  })
  .strict();

/**
 * Unpaginated internal leaderboard produced by FastAPI `POST /internal/v1/jobs/{job_id}/rank`.
 * Matches `ai-service/app/modules/candidate_ranking/schemas/ranking.py` `RankedLeaderboard` 1:1.
 */
export const InternalRankedLeaderboardSchema = z
  .object({
    tenant_id: EntityIdSchema,
    job_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    scoring_policy_version: z.string().trim().min(1).max(64),
    reranker_version: z.string().trim().min(1).max(128),
    tiebreak_version: z.string().trim().min(1).max(32).default('1.0.0'),
    blind_mode_applied: z.boolean().default(false),
    total_candidates: z.number().int().min(0),
    ranked_candidates: z.array(RankedCandidateSchema).default([]),
    computed_at: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((lb, ctx) => {
    let previousRank = 0;
    for (let i = 0; i < lb.ranked_candidates.length; i += 1) {
      const rank = lb.ranked_candidates[i].rank_position;
      if (rank === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['ranked_candidates', i, 'rank_position'],
          message: 'Internal RankedLeaderboard candidates must have non-null rank_position',
        });
        return;
      }
      if (rank <= previousRank) {
        ctx.addIssue({
          code: 'custom',
          path: ['ranked_candidates'],
          message: 'ranked_candidates must have strictly increasing unique rank_position values',
        });
        return;
      }
      previousRank = rank;
    }
    if (lb.ranked_candidates.length > lb.total_candidates) {
      ctx.addIssue({
        code: 'custom',
        path: ['ranked_candidates'],
        message: 'ranked_candidates length cannot exceed total_candidates',
      });
    }
  });

/**
 * Internal FastAPI response for `POST /internal/v1/jobs/{job_id}/rank`.
 * Matches `ai-service/app/modules/candidate_ranking/schemas/ranking.py` `RankJobResponse` 1:1.
 */
export const InternalRankJobResponseSchema = z
  .object({
    leaderboard: InternalRankedLeaderboardSchema,
    reranker_applied: z.boolean().default(false),
    processing_ms: z.number().int().min(0),
  })
  .strict();

export const EvaluationVersionSummarySchema = z
  .object({
    evaluation_id: EntityIdSchema,
    evaluation_version: z.number().int().min(1),
    trigger: EvaluationTriggerSchema,
    status: EvaluationStatusSchema,
    cv_snapshot_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    scoring_policy_version: z.string().trim().min(1).max(64),
    prompt_model_version: z.string().trim().min(1).max(128),
    reranker_version: z.string().trim().min(1).max(128),
    composite_compatibility_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    evaluation_confidence: Confidence0To1Schema,
    confidence_band: ConfidenceBandSchema,
    created_at: IsoDateTimeSchema,
  })
  .strict();

export const EvaluationHistoryResponseSchema = z
  .object({
    evaluation_id: EntityIdSchema,
    application_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    candidate_label: z.string().trim().min(1).max(128),
    is_locked: z.boolean(),
    locked_at: IsoDateTimeSchema.nullable(),
    versions: z.array(EvaluationVersionSummarySchema),
    overrides: z.array(EvaluationOverrideSchema),
  })
  .strict();

// FR-EVL-008: 4 strictly separated blocks — AI scores & Human panel scores NEVER blended!
export const AssessmentSemanticMatchBlockSchema = z
  .object({
    origin: z.literal('AI_GENERATED'),
    source_module: z.literal('DEV-15'),
    match_id: EntityIdSchema,
    composite_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    score_skills: Score0To100Schema,
    score_exp: Score0To100Schema,
    score_domain: Score0To100Schema,
    score_edu: Score0To100Schema,
    mandatory_met_count: z.number().int().min(0),
    mandatory_total_count: z.number().int().min(0),
    confidence_score: Confidence0To1Schema,
    engine_mode: EngineModeSchema,
    match_status: MatchStatusSchema,
    computed_at: IsoDateTimeSchema,
  })
  .strict();

export const AssessmentEvaluationSummaryBlockSchema = z
  .object({
    origin: z.literal('AI_GENERATED'),
    source_module: z.literal('DEV-16'),
    evaluation_id: EntityIdSchema,
    evaluation_version: z.number().int().min(1),
    status: EvaluationStatusSchema,
    rank_position: z.number().int().min(1).nullable(),
    composite_compatibility_score: Score0To100Schema,
    match_tier: MatchTierSchema,
    executive_summary: z.string().max(3000),
    evaluation_confidence: Confidence0To1Schema,
    confidence_band: ConfidenceBandSchema,
    low_confidence_alert_flag: z.boolean(),
    dimension_scores_json: z.array(DimensionScoreSchema),
    human_override_flag: z.boolean(),
    latest_override: EvaluationOverrideSchema.nullable(),
    override_count: z.number().int().min(0).default(0),
    locked_at: IsoDateTimeSchema.nullable(),
    created_at: IsoDateTimeSchema,
  })
  .strict();

export const AssessmentSkillGapReadinessBlockSchema = z
  .object({
    origin: z.literal('AI_GENERATED'),
    source_module: z.literal('DEV-17'),
    gap_report_id: EntityIdSchema,
    readiness_index_score: Score0To100Schema,
    readiness_tier: ReadinessTierSchema,
    mandatory_coverage_pct: Score0To100Schema,
    critical_cnt: z.number().int().min(0),
    moderate_cnt: z.number().int().min(0),
    minor_cnt: z.number().int().min(0),
    computed_at: IsoDateTimeSchema,
  })
  .strict();

export const AssessmentHumanPanelBlockSchema = z
  .object({
    origin: z.literal('HUMAN_PANEL'),
    source_module: z.literal('DEV-21'),
    completed_interviews_count: z.number().int().min(0),
    average_rating: z.number().min(1).max(5).nullable(),
    score_scale_min: z.literal(1),
    score_scale_max: z.literal(5),
    recommendation_summary: z.string().trim().max(500).nullable().optional(),
    dimension_averages: z.record(z.string(), z.number().min(1).max(5)).default({}),
    last_submitted_at: IsoDateTimeSchema.nullable(),
  })
  .strict();

export const AssessmentSummaryResponseSchema = z
  .object({
    application_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    job_id: EntityIdSchema,
    candidate_label: z.string().trim().min(1).max(128),
    candidate_display_name: z.string().trim().min(1).max(200).optional(),
    current_stage: z.string().trim().min(1).max(64),
    blind_mode_applied: z.boolean(),
    unmask_stage: z.string().trim().min(1).max(64).nullable(),
    advisory_disclaimer: z.string().trim().min(1).max(300),
    ai_semantic_match: AssessmentSemanticMatchBlockSchema.nullable(),
    ai_evaluation_summary: AssessmentEvaluationSummaryBlockSchema.nullable(),
    ai_skill_gap_readiness: AssessmentSkillGapReadinessBlockSchema.nullable(),
    human_panel_assessment: AssessmentHumanPanelBlockSchema.nullable(),
  })
  .strict()
  .superRefine((summary, ctx) => {
    if (summary.blind_mode_applied && summary.candidate_display_name !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['candidate_display_name'],
        message: 'candidate_display_name must be omitted when blind_mode_applied is true (AC-015)',
      });
    }
  });

export const ReasonCodeItemSchema = z
  .object({
    code: ReasonCodeValueSchema,
    label: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(500),
    requires_commentary: z.boolean().default(false),
    active: z.boolean(),
  })
  .strict();

export const ReasonCodesResponseSchema = z
  .object({
    version: z.string().trim().min(1).max(64),
    items: z.array(ReasonCodeItemSchema),
  })
  .strict();

export const ApiErrorBodySchema = z
  .object({
    code: z.string().trim().min(1).max(80),
    message: z.string().trim().min(1).max(500),
    referenceId: z.string().trim().min(1).max(128),
  })
  .strict();

export const ApiErrorResponseSchema = z
  .object({
    error: ApiErrorBodySchema,
  })
  .strict();

export const RescoreJobRankingsResponseSchema = z
  .object({
    job_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    marked_outdated_count: z.number().int().min(0),
    enqueued_count: z.number().int().min(0),
    reason: z.string().trim().min(1).max(500).nullable(),
    requested_by: EntityIdSchema,
    requested_at: IsoDateTimeSchema,
  })
  .strict();

export const InternalEvaluationResultAckSchema = z
  .object({
    accepted: z.literal(true),
    evaluation_id: EntityIdSchema,
    evaluation_version: z.number().int().min(1),
    idempotency_key: z.string().trim().min(1).max(256),
    deduplicated: z.boolean(),
    persisted_at: IsoDateTimeSchema,
  })
  .strict();

// ============================================================================
// Route Request Validation Schemas (§4.3 Public API & §4.4 Internal Callback)
// ============================================================================

// 1. GET /api/jobs/:id/rankings
export const JobRankingsParamsSchema = z
  .object({
    id: EntityIdSchema,
  })
  .strict();

export const JobRankingsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(25),
    sort: LeaderboardSortFieldSchema.default('rank'),
    order: SortOrderSchema.optional(),
    tier: MatchTierSchema.optional(),
    minScore: z.coerce.number().min(0).max(100).optional(),
    maxCriticalGaps: z.coerce.number().int().min(0).max(100).optional(),
    confidence: ConfidenceBandSchema.optional(),
    stage: z.string().trim().min(1).max(64).optional(),
    lowConfidenceOnly: QueryBooleanSchema.optional(),
  })
  .strict();

export const GetJobRankingsRequestSchema = z
  .object({
    params: JobRankingsParamsSchema,
    query: JobRankingsQuerySchema,
  })
  .strict();

// 2. GET /api/evaluations/:id
export const EvaluationIdParamsSchema = z
  .object({
    id: EntityIdSchema,
  })
  .strict();

export const GetEvaluationRequestSchema = z
  .object({
    params: EvaluationIdParamsSchema,
  })
  .strict();

// 3. GET /api/evaluations/:id/history
export const GetEvaluationHistoryRequestSchema = z
  .object({
    params: EvaluationIdParamsSchema,
  })
  .strict();

// 4. POST /api/evaluations/:id/override
export const OverrideEvaluationBodySchema = z
  .object({
    override_rating: OverrideRatingSchema,
    reason_code: ReasonCodeValueSchema,
    commentary: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (
      body.reason_code === 'OTHER_DOCUMENTED_RATIONALE' &&
      (!body.commentary || body.commentary.trim().length === 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['commentary'],
        message: 'commentary is required when reason_code is OTHER_DOCUMENTED_RATIONALE',
      });
    }
  });

export const PostEvaluationOverrideRequestSchema = z
  .object({
    params: EvaluationIdParamsSchema,
    body: OverrideEvaluationBodySchema,
  })
  .strict();

// 5. PATCH /api/evaluations/:id/questions/:qid
export const PatchQuestionParamsSchema = z
  .object({
    id: EntityIdSchema,
    qid: EntityIdSchema,
  })
  .strict();

export const PatchQuestionBodySchema = z
  .object({
    status: QuestionPatchStatusSchema,
    question: z.string().trim().min(5).max(1000).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    if (body.status === 'EDITED' && !body.question) {
      ctx.addIssue({
        code: 'custom',
        path: ['question'],
        message: 'question text is required when status is EDITED',
      });
    }
  });

export const PatchEvaluationQuestionRequestSchema = z
  .object({
    params: PatchQuestionParamsSchema,
    body: PatchQuestionBodySchema,
  })
  .strict();

// 6. GET /api/applications/:id/assessment-summary
export const ApplicationIdParamsSchema = z
  .object({
    id: EntityIdSchema,
  })
  .strict();

export const GetAssessmentSummaryRequestSchema = z
  .object({
    params: ApplicationIdParamsSchema,
  })
  .strict();

// 7. POST /api/jobs/:id/rankings/rescore
export const RescoreJobRankingsBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const PostJobRankingsRescoreRequestSchema = z
  .object({
    params: JobRankingsParamsSchema,
    body: RescoreJobRankingsBodySchema.default({}),
  })
  .strict();

// 8. GET /api/evaluations/meta/reason-codes
export const GetReasonCodesQuerySchema = z.object({}).strict();

export const GetReasonCodesRequestSchema = z
  .object({
    query: GetReasonCodesQuerySchema.default({}),
  })
  .strict();

// 9. POST /internal/v1/evaluations/result (FastAPI -> Express internal callback)
export const InternalEvaluationResultBodySchema = z
  .object({
    correlation_id: z.string().trim().min(1).max(128),
    job_id: EntityIdSchema,
    trigger: EvaluationTriggerSchema.default('INITIAL_EVALUATION'),
    evaluation: CandidateEvaluationSchema,
    leaderboard_entry: RankedCandidateSchema.optional(),
    processing_ms: z.number().int().min(0).optional(),
    produced_at: IsoDateTimeSchema,
  })
  .strict()
  .superRefine((payload, ctx) => {
    if (
      payload.leaderboard_entry &&
      payload.leaderboard_entry.evaluation_id !== payload.evaluation.evaluation_id
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['leaderboard_entry', 'evaluation_id'],
        message: 'leaderboard_entry.evaluation_id must match evaluation.evaluation_id',
      });
    }
    if (
      payload.leaderboard_entry &&
      payload.leaderboard_entry.application_id !== payload.evaluation.application_id
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['leaderboard_entry', 'application_id'],
        message: 'leaderboard_entry.application_id must match evaluation.application_id',
      });
    }
  });

export const PostInternalEvaluationResultRequestSchema = z
  .object({
    body: InternalEvaluationResultBodySchema,
  })
  .strict();

// ============================================================================
// Domain Event Payload Schemas (IDs and versions ONLY — ZERO PII!)
// Exact parity with ai-service/app/modules/candidate_ranking/schemas/events.py
// ============================================================================

export const SkillGapCompletedEventSchema = z
  .object({
    event_type: z.literal('skill_gap.completed'),
    event_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    match_id: EntityIdSchema,
    gap_report_id: EntityIdSchema,
    cv_snapshot_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    correlation_id: z.string().trim().min(1).max(128).nullable().optional(),
    occurred_at: IsoDateTimeSchema,
  })
  .strict();

export const EvaluationCompletedEventSchema = z
  .object({
    event_type: z.literal('evaluation.completed'),
    event_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    evaluation_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    match_id: EntityIdSchema,
    gap_report_id: EntityIdSchema,
    cv_snapshot_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    scoring_policy_version: z.string().trim().min(1).max(64),
    evaluation_version: z.number().int().min(1),
    status: EvaluationStatusSchema,
    match_tier: MatchTierSchema,
    confidence_band: ConfidenceBandSchema,
    low_confidence_alert_flag: z.boolean(),
    schema_version: z.string().trim().min(1).max(32).default('1.0.0'),
    correlation_id: z.string().trim().min(1).max(128).nullable().optional(),
    occurred_at: IsoDateTimeSchema,
  })
  .strict();

export const EvaluationLowConfidenceEventSchema = z
  .object({
    event_type: z.literal('evaluation.low_confidence'),
    event_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    evaluation_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    cv_snapshot_id: EntityIdSchema,
    requirement_version: z.number().int().min(1),
    evaluation_version: z.number().int().min(1),
    evaluation_confidence: Confidence0To1Schema,
    confidence_band: ConfidenceBandSchema,
    alert_threshold: Confidence0To1Schema,
    prompt_model_version: z.string().trim().min(1).max(128),
    correlation_id: z.string().trim().min(1).max(128).nullable().optional(),
    occurred_at: IsoDateTimeSchema,
  })
  .strict();

export const EvaluationOverriddenEventSchema = z
  .object({
    event_type: z.literal('evaluation.overridden'),
    event_id: EntityIdSchema,
    tenant_id: EntityIdSchema,
    override_id: EntityIdSchema,
    evaluation_id: EntityIdSchema,
    application_id: EntityIdSchema,
    job_id: EntityIdSchema,
    evaluation_version: z.number().int().min(1),
    override_rating: OverrideRatingSchema,
    reason_code: ReasonCodeValueSchema,
    overridden_by: EntityIdSchema,
    actor_role: ActorRoleSchema,
    audit_log_id: EntityIdSchema,
    correlation_id: z.string().trim().min(1).max(128).nullable().optional(),
    occurred_at: IsoDateTimeSchema,
  })
  .strict();

export const Dev16DomainEventSchema = z.discriminatedUnion('event_type', [
  SkillGapCompletedEventSchema,
  EvaluationCompletedEventSchema,
  EvaluationLowConfidenceEventSchema,
  EvaluationOverriddenEventSchema,
]);
