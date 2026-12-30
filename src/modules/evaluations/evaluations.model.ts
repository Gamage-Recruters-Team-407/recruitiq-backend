// DEV-16 | evaluations | MongoDB Atlas + Mongoose 9 Schemas & Models
// SRS §12.5, §12.7, AI-SPEC-05, BR-001, BR-007, BR-016, NFR-PERF-003
// Single-writer persistence layer: FastAPI never writes to MongoDB; Express owns all persistence.
import mongoose, {
  Schema,
  model,
  type HydratedDocument,
  type Model,
  type UpdateQuery,
} from 'mongoose';
import {
  ACTOR_ROLES,
  CONFIDENCE_BANDS,
  DIMENSION_KEYS,
  EVALUATION_STATUSES,
  EVIDENCE_STATUSES,
  GAP_SEVERITY_TIERS,
  MATCH_TIERS,
  OVERRIDE_RATINGS,
  PROFICIENCY_LEVELS,
  QUESTION_STATUSES,
  SCORE_SCALES,
  type ActorRole,
  type ComparativeDeltaAttributes,
  type ConfidenceBand,
  type DimensionScore,
  type EvaluationStatus,
  type MatchTier,
  type OverrideRating,
  type ProficiencyInference,
  type RankComponents,
  type RisksAndFlags,
  type StrengthItem,
  type SuggestedQuestion,
} from './evaluations.types';

// ============================================================================
// Constants & Custom Immutability Error
// ============================================================================

export const CANDIDATE_EVALUATIONS_COLLECTION = 'candidate_evaluations' as const;
export const EVALUATION_OVERRIDES_COLLECTION = 'evaluation_overrides' as const;

/**
 * The ONLY four root fields on `candidate_evaluations` permitted to change
 * after initial persistence — and ONLY while `locked_at` is `null`:
 *   1. `status`                   -> `'OUTDATED_BENCHMARK'` only (BR-008)
 *   2. `human_override_flag`      -> `true` only (Decision B5 denormalized cache)
 *   3. `suggested_questions_json` -> Recruiter/HM question adopt/edit/dismiss (FR-EVL-004)
 *   4. `locked_at`                -> one-time `null -> Date` lock on final decision (SRS §12.7)
 */
export const PERMITTED_EVALUATION_MUTABLE_FIELDS = [
  'status',
  'human_override_flag',
  'suggested_questions_json',
  'locked_at',
] as const;

export type PermittedEvaluationMutableField =
  (typeof PERMITTED_EVALUATION_MUTABLE_FIELDS)[number];

const PERMITTED_MUTABLE_FIELD_SET: ReadonlySet<string> = new Set(
  PERMITTED_EVALUATION_MUTABLE_FIELDS,
);

const ENTITY_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;
const REASON_CODE_REGEX = /^[A-Z][A-Z0-9_]*$/;

export class EvaluationImmutabilityError extends Error {
  public readonly code = 'IMMUTABILITY_VIOLATION' as const;

  constructor(message: string) {
    super(message);
    this.name = 'EvaluationImmutabilityError';
  }
}

// ============================================================================
// Document TypeScript Interfaces (Native MongoDB Date Timestamps, Zero `any`)
// ============================================================================

export interface CandidateEvaluationRecord {
  evaluation_id: string;
  tenant_id: string;
  application_id: string;
  job_id?: string;
  match_id: string;
  gap_report_id: string;
  cv_snapshot_id: string;
  requirement_version: number;
  scoring_policy_version: string;
  evaluation_version: number;
  status: EvaluationStatus;
  rank_position: number | null;
  composite_compatibility_score: number;
  match_tier: MatchTier;
  rank_components_json: RankComponents;
  candidate_label: string;
  executive_summary: string;
  dimension_scores_json: DimensionScore[];
  strengths_json: StrengthItem[];
  risks_and_flags_json: RisksAndFlags;
  proficiency_inferences_json: ProficiencyInference[];
  suggested_questions_json: SuggestedQuestion[];
  evaluation_confidence: number;
  confidence_band: ConfidenceBand;
  low_confidence_alert_flag: boolean;
  confidence_reasons: string[];
  comparative_delta_attributes: ComparativeDeltaAttributes;
  blind_mode_applied: boolean;
  blind_policy_version: string | null;
  prompt_model_version: string;
  prompt_hash: string;
  reranker_version: string;
  schema_version: string;
  human_override_flag: boolean;
  idempotency_key: string;
  locked_at: Date | null;
  created_at: Date;
}

export type CandidateEvaluationDocument = HydratedDocument<CandidateEvaluationRecord>;

export interface EvaluationOverrideRecord {
  override_id: string;
  evaluation_id: string;
  tenant_id: string;
  override_rating: OverrideRating;
  reason_code: string;
  commentary: string | null;
  overridden_by: string;
  actor_role: ActorRole;
  overridden_at: Date;
  audit_log_id: string;
}

export type EvaluationOverrideDocument = HydratedDocument<EvaluationOverrideRecord>;

// ============================================================================
// Reusable Field & Subdocument Validators (Zero `any`)
// ============================================================================

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerOrNull(value: number | null | undefined): boolean {
  return value === null || value === undefined || Number.isInteger(value);
}

function isValidEntityId(value: string): boolean {
  return value.length >= 1 && value.length <= 128 && ENTITY_ID_REGEX.test(value);
}

function isValidEvidenceRefItem(item: unknown): boolean {
  if (typeof item === 'string') {
    const trimmed = item.trim();
    return trimmed.length >= 1 && trimmed.length <= 200;
  }
  if (!isPlainRecord(item)) {
    return false;
  }
  const allowedKeys = new Set([
    'evidence_id',
    'cv_section',
    'verbatim_snippet',
    'source_label',
  ]);
  for (const key of Object.keys(item)) {
    if (!allowedKeys.has(key)) {
      return false;
    }
  }
  if (typeof item.evidence_id !== 'string' || !isValidEntityId(item.evidence_id.trim())) {
    return false;
  }
  if (
    typeof item.cv_section !== 'string' ||
    item.cv_section.trim().length < 1 ||
    item.cv_section.trim().length > 120
  ) {
    return false;
  }
  if (
    typeof item.verbatim_snippet !== 'string' ||
    item.verbatim_snippet.trim().length < 1 ||
    item.verbatim_snippet.trim().length > 1000
  ) {
    return false;
  }
  if (item.source_label !== undefined) {
    if (
      typeof item.source_label !== 'string' ||
      item.source_label.trim().length < 1 ||
      item.source_label.trim().length > 120
    ) {
      return false;
    }
  }
  return true;
}

function isValidEvidenceRefArray(value: unknown): boolean {
  return Array.isArray(value) && value.every(isValidEvidenceRefItem);
}

function isValidTiebreakKeyArray(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        typeof item === 'string' ||
        (typeof item === 'number' && Number.isFinite(item)),
    )
  );
}

function isValidDateValue(value: unknown): boolean {
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime());
  }
  if (typeof value === 'string') {
    const parsed = new Date(value);
    return !Number.isNaN(parsed.getTime());
  }
  return false;
}

// ============================================================================
// Pure Immutability Validators (Exported for Direct Unit Testing without Mongo)
// ============================================================================

/**
 * Unconditionally rejects any update or delete attempt on `evaluation_overrides`.
 * BR-016 / Decision B5: Overrides are a strictly add-only audit ledger.
 */
export function assertEvaluationOverrideImmutable(operation: string): never {
  throw new EvaluationImmutabilityError(
    `evaluation_overrides is strictly add-only (BR-016): '${operation}' is prohibited.`,
  );
}

/**
 * Unconditionally rejects delete and replace operations on `candidate_evaluations`.
 * BR-016 / SRS §12.7: AI baseline evaluations are immutable historical artifacts.
 */
export function assertCandidateEvaluationDeleteOrReplaceBlocked(operation: string): never {
  throw new EvaluationImmutabilityError(
    `candidate_evaluations rows are immutable audit artifacts (BR-016): '${operation}' is prohibited.`,
  );
}

function assertPermittedFieldMutation(path: string, value: unknown): void {
  const rootField = path.split('.')[0] ?? '';

  if (!PERMITTED_MUTABLE_FIELD_SET.has(rootField)) {
    throw new EvaluationImmutabilityError(
      `Immutable field '${path}' on candidate_evaluations cannot be modified (BR-016). Permitted mutable fields: ${PERMITTED_EVALUATION_MUTABLE_FIELDS.join(', ')}.`,
    );
  }

  if (rootField === 'status') {
    if (path !== 'status' || value !== 'OUTDATED_BENCHMARK') {
      throw new EvaluationImmutabilityError(
        `Invalid status transition on candidate_evaluations: only status -> 'OUTDATED_BENCHMARK' is permitted (received '${String(value)}').`,
      );
    }
    return;
  }

  if (rootField === 'human_override_flag') {
    if (path !== 'human_override_flag' || value !== true) {
      throw new EvaluationImmutabilityError(
        `Invalid human_override_flag mutation on candidate_evaluations: only one-way transition to true is permitted (Decision B5).`,
      );
    }
    return;
  }

  if (rootField === 'locked_at') {
    if (path !== 'locked_at' || !isValidDateValue(value)) {
      throw new EvaluationImmutabilityError(
        `Invalid locked_at mutation on candidate_evaluations: locked_at may only be set once to a valid Date timestamp and can never be cleared (SRS §12.7).`,
      );
    }
    return;
  }

  // rootField === 'suggested_questions_json' (full array or positional sub-path patch)
  if (path === 'suggested_questions_json' && !Array.isArray(value)) {
    throw new EvaluationImmutabilityError(
      'suggested_questions_json must be an array when replaced wholesale.',
    );
  }
}

/**
 * Validates a Mongoose update payload against `candidate_evaluations` immutability rules.
 * Exported as a pure function so unit tests can verify immutability without a live MongoDB server.
 */
export function validateCandidateEvaluationUpdate(
  update: UpdateQuery<CandidateEvaluationRecord> | readonly Record<string, unknown>[] | null | undefined,
): void {
  if (!update || Array.isArray(update)) {
    throw new EvaluationImmutabilityError(
      'Aggregation pipeline or empty updates are prohibited on candidate_evaluations (BR-016).',
    );
  }

  if (!isPlainRecord(update)) {
    throw new EvaluationImmutabilityError(
      'Update payload on candidate_evaluations must be a plain update object.',
    );
  }

  const keys = Object.keys(update);
  if (keys.length === 0) {
    throw new EvaluationImmutabilityError(
      'Empty update payload is prohibited on candidate_evaluations.',
    );
  }

  let validatedFieldCount = 0;

  for (const key of keys) {
    if (key.startsWith('$')) {
      if (key !== '$set') {
        throw new EvaluationImmutabilityError(
          `MongoDB update operator '${key}' is prohibited on candidate_evaluations (BR-016). Only '$set' on permitted lifecycle fields is allowed.`,
        );
      }

      const setPayload = update.$set;
      if (!isPlainRecord(setPayload) || Object.keys(setPayload).length === 0) {
        throw new EvaluationImmutabilityError(
          `'$set' payload on candidate_evaluations must be a non-empty object.`,
        );
      }

      for (const [fieldPath, fieldValue] of Object.entries(setPayload)) {
        assertPermittedFieldMutation(fieldPath, fieldValue);
        validatedFieldCount += 1;
      }
    } else {
      assertPermittedFieldMutation(key, update[key]);
      validatedFieldCount += 1;
    }
  }

  if (validatedFieldCount === 0) {
    throw new EvaluationImmutabilityError(
      'Update on candidate_evaluations did not specify any permitted mutable field.',
    );
  }
}

// ============================================================================
// Explicit Nested Subdocument Schemas (All `_id: false`, `strict: 'throw'`)
// ============================================================================

const RankComponentsSubSchema = new Schema<RankComponents>(
  {
    semantic_composite_score: { type: Number, required: true, min: 0, max: 100 },
    mandatory_coverage_ratio: { type: Number, required: true, min: 0, max: 1 },
    readiness_index_score: { type: Number, required: true, min: 0, max: 100 },
    proficiency_depth_score: { type: Number, default: null, min: 0, max: 100 },
    rerank_score: { type: Number, default: null, min: 0, max: 1 },
    rerank_alpha: { type: Number, required: true, default: 0.15, min: 0, max: 1 },
    penalty_cap_applied: { type: Boolean, required: true, default: false },
    penalty_cap_value: { type: Number, default: null, min: 0, max: 100 },
    tiebreak_version: {
      type: String,
      required: true,
      default: '1.0.0',
      trim: true,
      minlength: 1,
      maxlength: 32,
    },
    tiebreak_keys: {
      type: [Schema.Types.Mixed],
      required: true,
      default: [],
      validate: {
        validator: isValidTiebreakKeyArray,
        message: 'tiebreak_keys must contain only strings or finite numbers',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const DimensionScoreSubSchema = new Schema<DimensionScore>(
  {
    dimension: {
      type: String,
      required: true,
      enum: DIMENSION_KEYS,
    },
    label: {
      type: String,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      validate: {
        validator(this: unknown, value: number): boolean {
          if (isPlainRecord(this) && this.scale === 'ONE_TO_FIVE') {
            return value >= 1 && value <= 5;
          }
          return value >= 0 && value <= 100;
        },
        message: 'Dimension score must be between 1 and 5 when scale is ONE_TO_FIVE',
      },
    },
    scale: {
      type: String,
      required: true,
      enum: SCORE_SCALES,
      default: 'ZERO_TO_100',
    },
    explanation: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 1000,
    },
    evidence_refs: {
      type: [Schema.Types.Mixed],
      required: true,
      default: [],
      validate: {
        validator: isValidEvidenceRefArray,
        message: 'evidence_refs must contain valid evidence chunk IDs or reference objects',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const StrengthItemSubSchema = new Schema<StrengthItem>(
  {
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    evidence_refs: {
      type: [Schema.Types.Mixed],
      required: true,
      default: [],
      validate: {
        validator: isValidEvidenceRefArray,
        message: 'evidence_refs must contain valid evidence chunk IDs or reference objects',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const RiskItemSubSchema = new Schema(
  {
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    severity: {
      type: String,
      required: true,
      enum: GAP_SEVERITY_TIERS,
      default: 'MODERATE',
    },
    evidence_refs: {
      type: [Schema.Types.Mixed],
      required: true,
      default: [],
      validate: {
        validator: isValidEvidenceRefArray,
        message: 'evidence_refs must contain valid evidence chunk IDs or reference objects',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const VerificationFlagSubSchema = new Schema(
  {
    flag_type: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    text: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    evidence_refs: {
      type: [Schema.Types.Mixed],
      required: true,
      default: [],
      validate: {
        validator: isValidEvidenceRefArray,
        message: 'evidence_refs must contain valid evidence chunk IDs or reference objects',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const RisksAndFlagsSubSchema = new Schema<RisksAndFlags>(
  {
    risks: { type: [RiskItemSubSchema], required: true, default: [] },
    verification_flags: {
      type: [VerificationFlagSubSchema],
      required: true,
      default: [],
    },
  },
  { _id: false, strict: 'throw' },
);

const ProficiencyInferenceSubSchema = new Schema<ProficiencyInference>(
  {
    skill_id: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isValidEntityId,
        message: 'skill_id must be a valid non-empty identifier',
      },
    },
    skill_name: {
      type: String,
      default: null,
      trim: true,
      maxlength: 200,
    },
    target_level: {
      type: String,
      required: true,
      enum: PROFICIENCY_LEVELS,
    },
    inferred_level: {
      type: String,
      default: null,
      enum: PROFICIENCY_LEVELS,
    },
    recency_tag: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 64,
    },
    evidence_status: {
      type: String,
      required: true,
      enum: EVIDENCE_STATUSES,
    },
    justification: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 1000,
    },
    confidence: {
      type: String,
      required: true,
      enum: CONFIDENCE_BANDS,
    },
    evidence_refs: {
      type: [Schema.Types.Mixed],
      default: undefined,
      validate: {
        validator: (value: unknown): boolean =>
          value === undefined || isValidEvidenceRefArray(value),
        message: 'evidence_refs must contain valid evidence chunk IDs or reference objects',
      },
    },
  },
  { _id: false, strict: 'throw' },
);

const SuggestedQuestionSubSchema = new Schema<SuggestedQuestion>(
  {
    id: {
      type: String,
      required: true,
      trim: true,
      validate: {
        validator: isValidEntityId,
        message: 'question id must be a valid non-empty identifier',
      },
    },
    question: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 1000,
    },
    target_skill: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 200,
    },
    rationale: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
    },
    strong_answer_indicators: {
      type: [String],
      required: true,
      default: [],
    },
    status: {
      type: String,
      required: true,
      enum: QUESTION_STATUSES,
      default: 'SUGGESTED',
    },
  },
  { _id: false, strict: 'throw' },
);

const ComparativeDeltaAttributesSubSchema = new Schema<ComparativeDeltaAttributes>(
  {
    rank_percentile: { type: Number, default: null, min: 0, max: 100 },
    score_vs_job_median: { type: Number, default: null, min: -100, max: 100 },
    score_vs_top_candidate: { type: Number, default: null, min: -100, max: 0 },
    mandatory_coverage_pct: { type: Number, required: true, default: 0, min: 0, max: 100 },
    critical_gap_count: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'critical_gap_count must be a non-negative integer',
      },
    },
    moderate_gap_count: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'moderate_gap_count must be a non-negative integer',
      },
    },
    minor_gap_count: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: Number.isInteger,
        message: 'minor_gap_count must be a non-negative integer',
      },
    },
    top_differentiators: { type: [String], required: true, default: [] },
    key_tradeoffs: { type: [String], required: true, default: [] },
  },
  { _id: false, strict: 'throw' },
);

// ============================================================================
// CandidateEvaluation Schema (`candidate_evaluations` collection)
// ============================================================================

export const CandidateEvaluationSchema = new Schema<CandidateEvaluationRecord>(
  {
    // Primary domain identifier (UUID, 24-hex ObjectId string, or deterministic ID)
    evaluation_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'evaluation_id must be a valid identifier',
      },
    },

    // Tenant & upstream cross-module references (tenant_id REQUIRED on every query)
    tenant_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'tenant_id must be a valid identifier',
      },
    },
    application_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'application_id must be a valid identifier',
      },
    },
    job_id: {
      type: String,
      trim: true,
      immutable: true,
      validate: {
        validator: (value: string | undefined): boolean =>
          value === undefined || isValidEntityId(value),
        message: 'job_id must be a valid identifier when provided',
      },
    },
    match_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'match_id must be a valid identifier',
      },
    },
    gap_report_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'gap_report_id must be a valid identifier',
      },
    },

    // Version & provenance snapshot (BR-007)
    cv_snapshot_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'cv_snapshot_id must be a valid identifier',
      },
    },
    requirement_version: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isInteger,
        message: 'requirement_version must be an integer >= 1',
      },
    },
    scoring_policy_version: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 64,
      immutable: true,
    },
    evaluation_version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
      immutable: true,
      validate: {
        validator: Number.isInteger,
        message: 'evaluation_version must be an integer >= 1',
      },
    },

    // Lifecycle & deterministic ranking outputs (AI-SPEC-05)
    // NOTE: `status` is intentionally mutable ONLY to `'OUTDATED_BENCHMARK'` (guarded in pre-hooks).
    status: {
      type: String,
      required: true,
      enum: EVALUATION_STATUSES,
      default: 'PENDING',
    },
    rank_position: {
      type: Number,
      default: null,
      min: 1,
      immutable: true,
      validate: {
        validator: isIntegerOrNull,
        message: 'rank_position must be null or an integer >= 1',
      },
    },
    composite_compatibility_score: {
      type: Number,
      required: true,
      min: 0,
      max: 100,
      immutable: true,
    },
    match_tier: {
      type: String,
      required: true,
      enum: MATCH_TIERS,
      immutable: true,
    },
    rank_components_json: {
      type: RankComponentsSubSchema,
      required: true,
      immutable: true,
    },

    // Blind-safe qualitative scorecard artifacts (FR-EVL-001..004, FR-EVL-006)
    // Stored strictly separate from PII presentation fields (no PII columns exist here).
    candidate_label: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 128,
      immutable: true,
    },
    executive_summary: {
      type: String,
      default: '',
      maxlength: 3000,
      immutable: true,
      validate: {
        validator(this: unknown, value: string): boolean {
          if (isPlainRecord(this) && this.status === 'COMPLETED') {
            return typeof value === 'string' && value.trim().length > 0;
          }
          return typeof value === 'string';
        },
        message: 'executive_summary must be non-empty when status is COMPLETED',
      },
    },
    dimension_scores_json: {
      type: [DimensionScoreSubSchema],
      required: true,
      default: [],
      immutable: true,
      validate: {
        validator(this: unknown, value: DimensionScore[]): boolean {
          const seen = new Set<string>();
          for (const item of value) {
            if (seen.has(item.dimension)) {
              return false;
            }
            seen.add(item.dimension);
          }
          if (isPlainRecord(this) && this.status === 'COMPLETED') {
            return seen.size === DIMENSION_KEYS.length;
          }
          return true;
        },
        message:
          'dimension_scores_json must have unique rubric dimensions and all 6 dimensions when status is COMPLETED',
      },
    },
    strengths_json: {
      type: [StrengthItemSubSchema],
      required: true,
      default: [],
      immutable: true,
      validate: {
        validator: (value: StrengthItem[]): boolean => value.length <= 5,
        message: 'strengths_json may contain at most 5 verified strengths (FR-EVL-002)',
      },
    },
    risks_and_flags_json: {
      type: RisksAndFlagsSubSchema,
      required: true,
      immutable: true,
    },
    proficiency_inferences_json: {
      type: [ProficiencyInferenceSubSchema],
      required: true,
      default: [],
      immutable: true,
    },
    // NOTE: `suggested_questions_json` allows question status patches (ADOPTED/EDITED/DISMISSED)
    // while `locked_at` is null (FR-EVL-004).
    suggested_questions_json: {
      type: [SuggestedQuestionSubSchema],
      required: true,
      default: [],
    },

    // Confidence & low-confidence escalation (FR-EVL-005)
    evaluation_confidence: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
      immutable: true,
    },
    confidence_band: {
      type: String,
      required: true,
      enum: CONFIDENCE_BANDS,
      immutable: true,
    },
    low_confidence_alert_flag: {
      type: Boolean,
      required: true,
      default: false,
      immutable: true,
    },
    confidence_reasons: {
      type: [String],
      required: true,
      default: [],
      immutable: true,
    },

    // Comparative delta payload for DEV-19 (AI-SPEC-05)
    comparative_delta_attributes: {
      type: ComparativeDeltaAttributesSubSchema,
      required: true,
      immutable: true,
    },

    // Blind mode governance metadata (FR-EVL-006)
    blind_mode_applied: {
      type: Boolean,
      required: true,
      default: false,
      immutable: true,
    },
    blind_policy_version: {
      type: String,
      default: null,
      trim: true,
      maxlength: 64,
      immutable: true,
    },

    // AI reproducibility & model governance metadata (SRS §12.5, BR-007)
    prompt_model_version: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 128,
      immutable: true,
    },
    prompt_hash: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 128,
      immutable: true,
    },
    reranker_version: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 128,
      immutable: true,
    },
    schema_version: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 32,
      immutable: true,
    },

    // Denormalized override cache only — authoritative history lives in EvaluationOverride (Decision B5)
    human_override_flag: {
      type: Boolean,
      required: true,
      default: false,
    },

    // Deterministic idempotency key: "<application_id>:<cv_snapshot_id>:<requirement_version>:<policy_version>"
    idempotency_key: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 256,
      immutable: true,
    },

    // One-time lock upon finalized hiring decision (SRS §12.7) & creation timestamp
    locked_at: {
      type: Date,
      default: null,
    },
    created_at: {
      type: Date,
      required: true,
      default: (): Date => new Date(),
      immutable: true,
    },
  },
  {
    collection: CANDIDATE_EVALUATIONS_COLLECTION,
    strict: 'throw',
    versionKey: false,
  },
);

// Compound & unique indexes for tenant isolation & NFR-PERF-003 (2,000 applicants P95 <= 1.0 s)
CandidateEvaluationSchema.index(
  { evaluation_id: 1 },
  { unique: true, name: 'uq_candidate_evaluations_evaluation_id' },
);
CandidateEvaluationSchema.index(
  { idempotency_key: 1 },
  { unique: true, name: 'uq_candidate_evaluations_idempotency_key' },
);
CandidateEvaluationSchema.index(
  { tenant_id: 1, application_id: 1, evaluation_version: -1 },
  { unique: true, name: 'uq_candidate_evaluations_tenant_app_version_desc' },
);
CandidateEvaluationSchema.index(
  { tenant_id: 1, status: 1 },
  { name: 'idx_candidate_evaluations_tenant_status' },
);
CandidateEvaluationSchema.index(
  { tenant_id: 1, match_tier: 1, composite_compatibility_score: -1 },
  { name: 'idx_candidate_evaluations_tenant_tier_score_desc' },
);
CandidateEvaluationSchema.index(
  { tenant_id: 1, low_confidence_alert_flag: 1 },
  { name: 'idx_candidate_evaluations_tenant_low_confidence' },
);
CandidateEvaluationSchema.index(
  { tenant_id: 1, job_id: 1, evaluation_version: -1 },
  { name: 'idx_candidate_evaluations_tenant_job_version_desc' },
);

// Mongoose 9 Immutability Middleware on CandidateEvaluationSchema
CandidateEvaluationSchema.pre('save', function () {
  if (this.isNew) {
    return;
  }

  const modifiedPaths = this.modifiedPaths();
  for (const path of modifiedPaths) {
    const rootField = path.split('.')[0] ?? '';
    if (!PERMITTED_MUTABLE_FIELD_SET.has(rootField)) {
      throw new EvaluationImmutabilityError(
        `Immutable field '${path}' on candidate_evaluations cannot be modified on save (BR-016).`,
      );
    }
    if (rootField === 'status' && this.get('status') !== 'OUTDATED_BENCHMARK') {
      throw new EvaluationImmutabilityError(
        `Invalid status transition on save: only 'OUTDATED_BENCHMARK' is permitted.`,
      );
    }
    if (rootField === 'human_override_flag' && this.get('human_override_flag') !== true) {
      throw new EvaluationImmutabilityError(
        'human_override_flag cannot be reverted to false on save (Decision B5).',
      );
    }
    if (rootField === 'locked_at' && !isValidDateValue(this.get('locked_at'))) {
      throw new EvaluationImmutabilityError(
        'locked_at cannot be cleared once set on save (SRS §12.7).',
      );
    }
  }
});

CandidateEvaluationSchema.pre('deleteOne', { document: true, query: true }, function () {
  assertCandidateEvaluationDeleteOrReplaceBlocked('deleteOne');
});

for (const blockedOp of [
  'deleteMany',
  'findOneAndDelete',
  'replaceOne',
  'findOneAndReplace',
] as const) {
  CandidateEvaluationSchema.pre(blockedOp, function () {
    assertCandidateEvaluationDeleteOrReplaceBlocked(blockedOp);
  });
}

CandidateEvaluationSchema.pre('updateOne', { document: false, query: true }, function () {
  validateCandidateEvaluationUpdate(
    this.getUpdate() as UpdateQuery<CandidateEvaluationRecord> | readonly Record<string, unknown>[] | null,
  );
});

CandidateEvaluationSchema.pre(
  'updateOne',
  { document: true, query: false },
  function (_doc, update) {
    validateCandidateEvaluationUpdate(
      update as UpdateQuery<CandidateEvaluationRecord> | readonly Record<string, unknown>[] | null,
    );
  },
);

CandidateEvaluationSchema.pre(['updateMany', 'findOneAndUpdate'], function () {
  validateCandidateEvaluationUpdate(
    this.getUpdate() as UpdateQuery<CandidateEvaluationRecord> | readonly Record<string, unknown>[] | null,
  );
});

// ============================================================================
// EvaluationOverride Schema (`evaluation_overrides` collection — Add-Only)
// ============================================================================

export const EvaluationOverrideSchema = new Schema<EvaluationOverrideRecord>(
  {
    override_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'override_id must be a valid identifier',
      },
    },
    evaluation_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'evaluation_id must be a valid identifier',
      },
    },
    tenant_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'tenant_id must be a valid identifier',
      },
    },
    override_rating: {
      type: String,
      required: true,
      enum: OVERRIDE_RATINGS,
      immutable: true,
    },
    reason_code: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 64,
      match: [REASON_CODE_REGEX, 'reason_code must be UPPER_SNAKE_CASE'],
      immutable: true,
    },
    commentary: {
      type: String,
      default: null,
      trim: true,
      maxlength: 2000,
      immutable: true,
    },
    overridden_by: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'overridden_by must be a valid identifier',
      },
    },
    actor_role: {
      type: String,
      required: true,
      enum: ACTOR_ROLES,
      immutable: true,
    },
    overridden_at: {
      type: Date,
      required: true,
      default: (): Date => new Date(),
      immutable: true,
    },
    audit_log_id: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
      validate: {
        validator: isValidEntityId,
        message: 'audit_log_id must be a valid identifier',
      },
    },
  },
  {
    collection: EVALUATION_OVERRIDES_COLLECTION,
    strict: 'throw',
    versionKey: false,
  },
);

// Compound & unique indexes for tenant-scoped override history & calibration analytics
EvaluationOverrideSchema.index(
  { override_id: 1 },
  { unique: true, name: 'uq_evaluation_overrides_override_id' },
);
EvaluationOverrideSchema.index(
  { tenant_id: 1, evaluation_id: 1, overridden_at: -1 },
  { name: 'idx_evaluation_overrides_tenant_eval_time_desc' },
);
EvaluationOverrideSchema.index(
  { tenant_id: 1, overridden_by: 1 },
  { name: 'idx_evaluation_overrides_tenant_reviewer' },
);

// Mongoose 9 Add-Only Middleware on EvaluationOverrideSchema (Blocks ALL updates & deletes)
EvaluationOverrideSchema.pre('save', function () {
  if (!this.isNew) {
    assertEvaluationOverrideImmutable('save(update)');
  }
});

EvaluationOverrideSchema.pre('updateOne', { document: true, query: true }, function () {
  assertEvaluationOverrideImmutable('updateOne');
});

EvaluationOverrideSchema.pre('deleteOne', { document: true, query: true }, function () {
  assertEvaluationOverrideImmutable('deleteOne');
});

for (const blockedOp of [
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteMany',
  'findOneAndDelete',
] as const) {
  EvaluationOverrideSchema.pre(blockedOp, function () {
    assertEvaluationOverrideImmutable(blockedOp);
  });
}

// ============================================================================
// Hot-Reload / Vitest Safe Model Registration
// ============================================================================

export const CandidateEvaluationModel: Model<CandidateEvaluationRecord> =
  (mongoose.models.CandidateEvaluation as Model<CandidateEvaluationRecord> | undefined) ??
  model<CandidateEvaluationRecord>(
    'CandidateEvaluation',
    CandidateEvaluationSchema,
    CANDIDATE_EVALUATIONS_COLLECTION,
  );

export const EvaluationOverrideModel: Model<EvaluationOverrideRecord> =
  (mongoose.models.EvaluationOverride as Model<EvaluationOverrideRecord> | undefined) ??
  model<EvaluationOverrideRecord>(
    'EvaluationOverride',
    EvaluationOverrideSchema,
    EVALUATION_OVERRIDES_COLLECTION,
  );
