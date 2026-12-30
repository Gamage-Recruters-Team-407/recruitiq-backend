// DEV-16 | evaluations | Repository Layer (MongoDB Atlas + Mongoose 9 & In-Memory Port)
// SRS §12.5, §12.7, §24.3, BR-001, BR-007, BR-016, NFR-PERF-003
// Every query is tenant-scoped; cross-tenant IDs return null / 404 (never 403).
// BR-016 Immutability: ZERO generic updateEvaluation() and ZERO delete*() methods are exported.
import crypto from 'node:crypto';
import mongoose, { type ClientSession, type Model } from 'mongoose';
import {
  CandidateEvaluationModel,
  EvaluationOverrideModel,
  type CandidateEvaluationRecord,
  type EvaluationOverrideRecord,
} from './evaluations.model';
import type {
  ActorRole,
  CandidateEvaluation,
  EvaluationOverride,
  OverrideRating,
  PatchQuestionBody,
  SuggestedQuestion,
} from './evaluations.types';

// ============================================================================
// Typed Repository Error Classes (SRS §24.3 Error Matrix)
// ============================================================================

export class RepositoryError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class EvaluationNotFoundError extends RepositoryError {
  constructor(message = 'Evaluation not found') {
    super(404, 'NOT_FOUND', message);
  }
}

export class QuestionNotFoundError extends RepositoryError {
  constructor(message = 'Suggested interview question not found') {
    super(404, 'QUESTION_NOT_FOUND', message);
  }
}

export class EvaluationLockedError extends RepositoryError {
  constructor(
    message = 'Evaluation is permanently locked after a finalized hiring decision (SRS §12.7)',
  ) {
    super(409, 'EVALUATION_LOCKED', message);
  }
}

export class EvaluationConflictError extends RepositoryError {
  constructor(message = 'Evaluation conflict detected') {
    super(409, 'CONFLICT', message);
  }
}

// ============================================================================
// Audit Logger Port & In-Memory Implementation (DEV-04 Seam — Zero PII)
// ============================================================================

export type AuditMetadataPrimitive = string | number | boolean | null;

export interface AuditLogEntryInput {
  tenant_id: string;
  actor_id: string;
  actor_role: ActorRole;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata?: Record<string, AuditMetadataPrimitive>;
  occurred_at?: string;
  audit_log_id?: string;
}

export interface AuditLogRecord {
  audit_log_id: string;
  tenant_id: string;
  actor_id: string;
  actor_role: ActorRole;
  action: string;
  entity_type: string;
  entity_id: string;
  metadata: Record<string, AuditMetadataPrimitive>;
  occurred_at: string;
}

export interface AuditLoggerPort {
  record(
    entry: AuditLogEntryInput,
    options?: { session?: ClientSession },
  ): Promise<AuditLogRecord>;
  listByTenant(tenantId: string): Promise<AuditLogRecord[]>;
  clear?(): void;
}

const FORBIDDEN_AUDIT_PII_KEYS: ReadonlySet<string> = new Set([
  'candidate_name',
  'candidate_display_name',
  'full_name',
  'email',
  'phone',
  'address',
  'cv_text',
  'raw_cv',
  'commentary',
  'dob',
  'date_of_birth',
  'national_id',
]);

function sanitizeAuditMetadata(
  metadata: Record<string, AuditMetadataPrimitive> | undefined,
): Record<string, AuditMetadataPrimitive> {
  if (!metadata) {
    return {};
  }
  const clean: Record<string, AuditMetadataPrimitive> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (FORBIDDEN_AUDIT_PII_KEYS.has(key.toLowerCase())) {
      throw new EvaluationConflictError(
        `Forbidden PII key '${key}' cannot be written to audit log metadata`,
      );
    }
    clean[key] = value;
  }
  return clean;
}

export class InMemoryAuditLogger implements AuditLoggerPort {
  private readonly records: AuditLogRecord[] = [];

  public async record(
    entry: AuditLogEntryInput,
    _options?: { session?: ClientSession },
  ): Promise<AuditLogRecord> {
    const cleanMetadata = sanitizeAuditMetadata(entry.metadata);
    const saved: AuditLogRecord = {
      audit_log_id: entry.audit_log_id ?? crypto.randomUUID(),
      tenant_id: entry.tenant_id,
      actor_id: entry.actor_id,
      actor_role: entry.actor_role,
      action: entry.action,
      entity_type: entry.entity_type,
      entity_id: entry.entity_id,
      metadata: cleanMetadata,
      occurred_at: entry.occurred_at ?? new Date().toISOString(),
    };
    this.records.push(structuredClone(saved));
    return structuredClone(saved);
  }

  public async listByTenant(tenantId: string): Promise<AuditLogRecord[]> {
    const normalized = normalizeTenantId(tenantId);
    if (!normalized) {
      return [];
    }
    return this.records
      .filter((item) => item.tenant_id === normalized)
      .map((item) => structuredClone(item));
  }

  public clear(): void {
    this.records.length = 0;
  }
}

// ============================================================================
// Repository Input / Output Contracts & Port Interface
// ============================================================================

export type CreateEvaluationInput = CandidateEvaluation;

export interface CreateEvaluationResult {
  evaluation: CandidateEvaluation;
  deduplicated: boolean;
  persisted_at: string;
}

export interface CreateOverrideTransactionInput {
  evaluation_id: string;
  override_rating: OverrideRating;
  reason_code: string;
  commentary: string | null;
  overridden_by: string;
  actor_role: ActorRole;
  override_id?: string;
  overridden_at?: string | Date;
}

export interface CreateOverrideTransactionResult {
  override: EvaluationOverride;
  evaluation: CandidateEvaluation;
  auditRecord: AuditLogRecord;
}

export interface MarkJobOutdatedResult {
  markedCount: number;
  affectedEvaluationIds: string[];
  affectedApplicationIds: string[];
  maxRequirementVersion: number | null;
}

/**
 * Strictly tenant-scoped, BR-016 immutable persistence port for DEV-16.
 * Notice: NO generic `updateEvaluation` and NO `delete*` methods exist.
 */
export interface EvaluationsRepositoryPort {
  createEvaluationVersion(
    tenantId: string,
    input: CreateEvaluationInput,
  ): Promise<CreateEvaluationResult>;

  findEvaluationById(
    tenantId: string,
    evaluationId: string,
  ): Promise<CandidateEvaluation | null>;

  findLatestEvaluationByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation | null>;

  listEvaluationsByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation[]>;

  listLatestEvaluationsByJob(
    tenantId: string,
    jobId: string,
  ): Promise<CandidateEvaluation[]>;

  createOverrideTransaction(
    tenantId: string,
    input: CreateOverrideTransactionInput,
  ): Promise<CreateOverrideTransactionResult>;

  listOverridesByEvaluation(
    tenantId: string,
    evaluationId: string,
  ): Promise<EvaluationOverride[]>;

  listOverridesByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<EvaluationOverride[]>;

  patchSuggestedQuestion(
    tenantId: string,
    evaluationId: string,
    questionId: string,
    patch: PatchQuestionBody,
  ): Promise<SuggestedQuestion>;

  markJobEvaluationsOutdated(
    tenantId: string,
    jobId: string,
  ): Promise<MarkJobOutdatedResult>;

  lockEvaluation(
    tenantId: string,
    evaluationId: string,
    lockedAt?: Date,
  ): Promise<CandidateEvaluation>;
}

// ============================================================================
// Pure Conversion, Cloning & Error-Classification Helpers
// ============================================================================

function normalizeTenantId(tenantId: string): string {
  return typeof tenantId === 'string' ? tenantId.trim() : '';
}

function toValidDate(value: string | Date, fieldName: string): Date {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new EvaluationConflictError(`Invalid timestamp value for '${fieldName}'`);
  }
  return date;
}

/**
 * Strips non-storage view/PII fields (`candidate_display_name`, `latest_override`,
 * `capabilities`, `unmask_stage`, `academic_masked`) so PII is NEVER persisted
 * and Mongoose `strict: 'throw'` validates cleanly.
 */
function toPersistenceEvaluationRecord(
  input: CreateEvaluationInput,
): CandidateEvaluationRecord {
  const {
    candidate_display_name: _ignoredDisplayName,
    latest_override: _ignoredLatestOverride,
    capabilities: _ignoredCapabilities,
    unmask_stage: _ignoredUnmaskStage,
    academic_masked: _ignoredAcademicMasked,
    locked_at,
    created_at,
    job_id,
    ...rest
  } = input;

  const base: CandidateEvaluationRecord = {
    ...structuredClone(rest),
    locked_at: locked_at === null ? null : toValidDate(locked_at, 'locked_at'),
    created_at: toValidDate(created_at, 'created_at'),
  };

  if (job_id !== undefined) {
    base.job_id = job_id;
  }

  return base;
}

function fromPersistenceEvaluationRecord(
  record: CandidateEvaluationRecord,
): CandidateEvaluation {
  const lockedAtIso =
    record.locked_at === null || record.locked_at === undefined
      ? null
      : record.locked_at instanceof Date
        ? record.locked_at.toISOString()
        : new Date(record.locked_at).toISOString();

  const createdAtIso =
    record.created_at instanceof Date
      ? record.created_at.toISOString()
      : new Date(record.created_at).toISOString();

  const dto: CandidateEvaluation = {
    evaluation_id: record.evaluation_id,
    tenant_id: record.tenant_id,
    application_id: record.application_id,
    match_id: record.match_id,
    gap_report_id: record.gap_report_id,
    cv_snapshot_id: record.cv_snapshot_id,
    requirement_version: record.requirement_version,
    scoring_policy_version: record.scoring_policy_version,
    evaluation_version: record.evaluation_version,
    status: record.status,
    rank_position: record.rank_position ?? null,
    composite_compatibility_score: record.composite_compatibility_score,
    match_tier: record.match_tier,
    rank_components_json: structuredClone(record.rank_components_json),
    candidate_label: record.candidate_label,
    executive_summary: record.executive_summary,
    dimension_scores_json: structuredClone(record.dimension_scores_json),
    strengths_json: structuredClone(record.strengths_json),
    risks_and_flags_json: structuredClone(record.risks_and_flags_json),
    proficiency_inferences_json: structuredClone(record.proficiency_inferences_json),
    suggested_questions_json: structuredClone(record.suggested_questions_json),
    evaluation_confidence: record.evaluation_confidence,
    confidence_band: record.confidence_band,
    low_confidence_alert_flag: record.low_confidence_alert_flag,
    confidence_reasons: [...record.confidence_reasons],
    comparative_delta_attributes: structuredClone(record.comparative_delta_attributes),
    blind_mode_applied: record.blind_mode_applied,
    blind_policy_version: record.blind_policy_version ?? null,
    prompt_model_version: record.prompt_model_version,
    prompt_hash: record.prompt_hash,
    reranker_version: record.reranker_version,
    schema_version: record.schema_version,
    human_override_flag: record.human_override_flag,
    idempotency_key: record.idempotency_key,
    locked_at: lockedAtIso,
    created_at: createdAtIso,
  };

  if (record.job_id !== undefined) {
    dto.job_id = record.job_id;
  }

  return dto;
}

function fromPersistenceOverrideRecord(
  record: EvaluationOverrideRecord,
): EvaluationOverride {
  const overriddenAtIso =
    record.overridden_at instanceof Date
      ? record.overridden_at.toISOString()
      : new Date(record.overridden_at).toISOString();

  return {
    override_id: record.override_id,
    evaluation_id: record.evaluation_id,
    tenant_id: record.tenant_id,
    override_rating: record.override_rating,
    reason_code: record.reason_code,
    commentary: record.commentary ?? null,
    overridden_by: record.overridden_by,
    actor_role: record.actor_role,
    overridden_at: overriddenAtIso,
    audit_log_id: record.audit_log_id,
  };
}

function compareEvaluationsByVersionDesc(
  a: CandidateEvaluationRecord,
  b: CandidateEvaluationRecord,
): number {
  if (b.evaluation_version !== a.evaluation_version) {
    return b.evaluation_version - a.evaluation_version;
  }
  return b.created_at.getTime() - a.created_at.getTime();
}

function compareEvaluationsForJobList(
  a: CandidateEvaluationRecord,
  b: CandidateEvaluationRecord,
): number {
  const rankA = a.rank_position ?? Number.MAX_SAFE_INTEGER;
  const rankB = b.rank_position ?? Number.MAX_SAFE_INTEGER;
  if (rankA !== rankB) {
    return rankA - rankB;
  }
  if (b.composite_compatibility_score !== a.composite_compatibility_score) {
    return b.composite_compatibility_score - a.composite_compatibility_score;
  }
  return a.application_id.localeCompare(b.application_id);
}

function isMongoDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function isTransactionUnsupportedError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const code = 'code' in err ? (err as { code?: unknown }).code : undefined;
  const codeName = 'codeName' in err ? (err as { codeName?: unknown }).codeName : undefined;
  const message = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return (
    code === 20 ||
    codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(message)
  );
}

function applyQuestionPatchToList(
  questions: readonly SuggestedQuestion[],
  questionId: string,
  patch: PatchQuestionBody,
): { updatedList: SuggestedQuestion[]; updatedItem: SuggestedQuestion } {
  let foundIndex = -1;
  const updatedList = questions.map((item, idx) => {
    const cloned = structuredClone(item);
    if (cloned.id === questionId) {
      foundIndex = idx;
      cloned.status = patch.status;
      if (patch.status === 'EDITED' && patch.question !== undefined) {
        cloned.question = patch.question;
      }
    }
    return cloned;
  });

  if (foundIndex === -1) {
    throw new QuestionNotFoundError(
      `Suggested interview question '${questionId}' not found on evaluation`,
    );
  }

  return {
    updatedList,
    updatedItem: structuredClone(updatedList[foundIndex]!),
  };
}

// ============================================================================
// In-Memory Repository Implementation (Unit / Supertest / Offline Dev)
// ============================================================================

export class InMemoryEvaluationsRepository implements EvaluationsRepositoryPort {
  private readonly evaluationsById = new Map<string, CandidateEvaluationRecord>();
  private readonly evaluationIdByIdempotencyKey = new Map<string, string>();
  private readonly evaluationIdByTenantAppVersion = new Map<string, string>();
  private readonly overridesById = new Map<string, EvaluationOverrideRecord>();
  private readonly auditLogger: AuditLoggerPort;

  constructor(auditLogger: AuditLoggerPort = new InMemoryAuditLogger()) {
    this.auditLogger = auditLogger;
  }

  public getAuditLogger(): AuditLoggerPort {
    return this.auditLogger;
  }

  public clear(): void {
    this.evaluationsById.clear();
    this.evaluationIdByIdempotencyKey.clear();
    this.evaluationIdByTenantAppVersion.clear();
    this.overridesById.clear();
    this.auditLogger.clear?.();
  }

  public async seedEvaluation(
    input: CreateEvaluationInput,
  ): Promise<CandidateEvaluation> {
    const res = await this.createEvaluationVersion(input.tenant_id, input);
    return res.evaluation;
  }

  private buildVersionCompositeKey(
    tenantId: string,
    applicationId: string,
    version: number,
  ): string {
    return `${tenantId}::${applicationId}::${version}`;
  }

  public async createEvaluationVersion(
    tenantId: string,
    input: CreateEvaluationInput,
  ): Promise<CreateEvaluationResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant || input.tenant_id !== normalizedTenant) {
      throw new EvaluationConflictError(
        'Evaluation tenant_id does not match the scoped tenantId',
      );
    }

    const existingIdForIdempotency = this.evaluationIdByIdempotencyKey.get(
      input.idempotency_key,
    );
    if (existingIdForIdempotency !== undefined) {
      const existing = this.evaluationsById.get(existingIdForIdempotency);
      if (!existing) {
        throw new EvaluationConflictError('Idempotency key index mismatch');
      }
      if (existing.tenant_id !== normalizedTenant) {
        throw new EvaluationConflictError(
          'Idempotency key collision across tenants is prohibited',
        );
      }
      const dto = fromPersistenceEvaluationRecord(existing);
      return {
        evaluation: dto,
        deduplicated: true,
        persisted_at: dto.created_at,
      };
    }

    if (this.evaluationsById.has(input.evaluation_id)) {
      throw new EvaluationConflictError(
        `Evaluation '${input.evaluation_id}' already exists with a different idempotency key`,
      );
    }

    const versionKey = this.buildVersionCompositeKey(
      normalizedTenant,
      input.application_id,
      input.evaluation_version,
    );
    if (this.evaluationIdByTenantAppVersion.has(versionKey)) {
      throw new EvaluationConflictError(
        `Evaluation version ${input.evaluation_version} already exists for application '${input.application_id}'`,
      );
    }

    const record = toPersistenceEvaluationRecord(input);
    // Validate with exact Mongoose 9 schema validators in-memory (no DB connection required)
    await new CandidateEvaluationModel(record).validate();

    const stored = structuredClone(record);
    this.evaluationsById.set(stored.evaluation_id, stored);
    this.evaluationIdByIdempotencyKey.set(stored.idempotency_key, stored.evaluation_id);
    this.evaluationIdByTenantAppVersion.set(versionKey, stored.evaluation_id);

    const dto = fromPersistenceEvaluationRecord(stored);
    return {
      evaluation: dto,
      deduplicated: false,
      persisted_at: dto.created_at,
    };
  }

  public async findEvaluationById(
    tenantId: string,
    evaluationId: string,
  ): Promise<CandidateEvaluation | null> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return null;
    }
    const found = this.evaluationsById.get(evaluationId);
    if (!found || found.tenant_id !== normalizedTenant) {
      return null;
    }
    return fromPersistenceEvaluationRecord(found);
  }

  public async findLatestEvaluationByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation | null> {
    const versions = await this.listEvaluationsByApplication(tenantId, applicationId);
    return versions[0] ?? null;
  }

  public async listEvaluationsByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const matches: CandidateEvaluationRecord[] = [];
    for (const record of this.evaluationsById.values()) {
      if (
        record.tenant_id === normalizedTenant &&
        record.application_id === applicationId
      ) {
        matches.push(record);
      }
    }
    matches.sort(compareEvaluationsByVersionDesc);
    return matches.map(fromPersistenceEvaluationRecord);
  }

  public async listLatestEvaluationsByJob(
    tenantId: string,
    jobId: string,
  ): Promise<CandidateEvaluation[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const latestByApp = new Map<string, CandidateEvaluationRecord>();
    for (const record of this.evaluationsById.values()) {
      if (record.tenant_id !== normalizedTenant || record.job_id !== jobId) {
        continue;
      }
      const prev = latestByApp.get(record.application_id);
      if (!prev || compareEvaluationsByVersionDesc(record, prev) < 0) {
        latestByApp.set(record.application_id, record);
      }
    }
    return Array.from(latestByApp.values())
      .sort(compareEvaluationsForJobList)
      .map(fromPersistenceEvaluationRecord);
  }

  public async createOverrideTransaction(
    tenantId: string,
    input: CreateOverrideTransactionInput,
  ): Promise<CreateOverrideTransactionResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const existing = this.evaluationsById.get(input.evaluation_id);
    if (!existing || existing.tenant_id !== normalizedTenant) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    const overrideId = input.override_id ?? crypto.randomUUID();
    if (this.overridesById.has(overrideId)) {
      throw new EvaluationConflictError(
        `Override '${overrideId}' already exists`,
      );
    }

    const overriddenAtDate = toValidDate(
      input.overridden_at ?? new Date(),
      'overridden_at',
    );
    const provisionalAuditLogId = crypto.randomUUID();

    const overrideRecord: EvaluationOverrideRecord = {
      override_id: overrideId,
      evaluation_id: existing.evaluation_id,
      tenant_id: normalizedTenant,
      override_rating: input.override_rating,
      reason_code: input.reason_code,
      commentary: input.commentary,
      overridden_by: input.overridden_by,
      actor_role: input.actor_role,
      overridden_at: overriddenAtDate,
      audit_log_id: provisionalAuditLogId,
    };

    // Validate override BEFORE mutating state or appending audit entry
    await new EvaluationOverrideModel(overrideRecord).validate();

    const auditRecord = await this.auditLogger.record({
      audit_log_id: provisionalAuditLogId,
      tenant_id: normalizedTenant,
      actor_id: input.overridden_by,
      actor_role: input.actor_role,
      action: 'EVALUATION_OVERRIDDEN',
      entity_type: 'CandidateEvaluation',
      entity_id: existing.evaluation_id,
      metadata: {
        override_id: overrideId,
        application_id: existing.application_id,
        evaluation_version: existing.evaluation_version,
        override_rating: input.override_rating,
        reason_code: input.reason_code,
      },
      occurred_at: overriddenAtDate.toISOString(),
    });

    overrideRecord.audit_log_id = auditRecord.audit_log_id;
    this.overridesById.set(overrideRecord.override_id, structuredClone(overrideRecord));

    // Only flip denormalized read cache flag; AI baseline scores/narratives remain untouched
    existing.human_override_flag = true;

    return {
      override: fromPersistenceOverrideRecord(overrideRecord),
      evaluation: fromPersistenceEvaluationRecord(existing),
      auditRecord,
    };
  }

  public async listOverridesByEvaluation(
    tenantId: string,
    evaluationId: string,
  ): Promise<EvaluationOverride[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const matches: EvaluationOverrideRecord[] = [];
    for (const override of this.overridesById.values()) {
      if (
        override.tenant_id === normalizedTenant &&
        override.evaluation_id === evaluationId
      ) {
        matches.push(override);
      }
    }
    matches.sort((a, b) => b.overridden_at.getTime() - a.overridden_at.getTime());
    return matches.map(fromPersistenceOverrideRecord);
  }

  public async listOverridesByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<EvaluationOverride[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const evalIds = new Set<string>();
    for (const record of this.evaluationsById.values()) {
      if (
        record.tenant_id === normalizedTenant &&
        record.application_id === applicationId
      ) {
        evalIds.add(record.evaluation_id);
      }
    }
    if (evalIds.size === 0) {
      return [];
    }

    const matches: EvaluationOverrideRecord[] = [];
    for (const override of this.overridesById.values()) {
      if (
        override.tenant_id === normalizedTenant &&
        evalIds.has(override.evaluation_id)
      ) {
        matches.push(override);
      }
    }
    matches.sort((a, b) => b.overridden_at.getTime() - a.overridden_at.getTime());
    return matches.map(fromPersistenceOverrideRecord);
  }

  public async patchSuggestedQuestion(
    tenantId: string,
    evaluationId: string,
    questionId: string,
    patch: PatchQuestionBody,
  ): Promise<SuggestedQuestion> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const existing = this.evaluationsById.get(evaluationId);
    if (!existing || existing.tenant_id !== normalizedTenant) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    const { updatedList, updatedItem } = applyQuestionPatchToList(
      existing.suggested_questions_json,
      questionId,
      patch,
    );

    // Validate updated record shape via Mongoose before committing
    await new CandidateEvaluationModel({
      ...structuredClone(existing),
      suggested_questions_json: updatedList,
    }).validate();

    existing.suggested_questions_json = updatedList;
    return updatedItem;
  }

  public async markJobEvaluationsOutdated(
    tenantId: string,
    jobId: string,
  ): Promise<MarkJobOutdatedResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return {
        markedCount: 0,
        affectedEvaluationIds: [],
        affectedApplicationIds: [],
        maxRequirementVersion: null,
      };
    }

    let maxRequirementVersion: number | null = null;
    const affectedEvaluationIds: string[] = [];
    const affectedApplicationIdSet = new Set<string>();

    for (const record of this.evaluationsById.values()) {
      if (record.tenant_id !== normalizedTenant || record.job_id !== jobId) {
        continue;
      }
      if (
        maxRequirementVersion === null ||
        record.requirement_version > maxRequirementVersion
      ) {
        maxRequirementVersion = record.requirement_version;
      }
      if (record.locked_at !== null) {
        continue;
      }
      affectedApplicationIdSet.add(record.application_id);
      if (record.status !== 'OUTDATED_BENCHMARK') {
        record.status = 'OUTDATED_BENCHMARK';
        affectedEvaluationIds.push(record.evaluation_id);
      }
    }

    return {
      markedCount: affectedEvaluationIds.length,
      affectedEvaluationIds,
      affectedApplicationIds: Array.from(affectedApplicationIdSet),
      maxRequirementVersion,
    };
  }

  public async lockEvaluation(
    tenantId: string,
    evaluationId: string,
    lockedAt: Date = new Date(),
  ): Promise<CandidateEvaluation> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const existing = this.evaluationsById.get(evaluationId);
    if (!existing || existing.tenant_id !== normalizedTenant) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    existing.locked_at = toValidDate(lockedAt, 'locked_at');
    return fromPersistenceEvaluationRecord(existing);
  }
}

// ============================================================================
// Mongoose 9 Repository Implementation (MongoDB Atlas Production Persistence)
// ============================================================================

export interface MongooseEvaluationsRepositoryOptions {
  evaluationModel?: Model<CandidateEvaluationRecord>;
  overrideModel?: Model<EvaluationOverrideRecord>;
  auditLogger?: AuditLoggerPort;
}

export class MongooseEvaluationsRepository implements EvaluationsRepositoryPort {
  private readonly evaluationModel: Model<CandidateEvaluationRecord>;
  private readonly overrideModel: Model<EvaluationOverrideRecord>;
  private readonly auditLogger: AuditLoggerPort;

  constructor(options: MongooseEvaluationsRepositoryOptions = {}) {
    this.evaluationModel = options.evaluationModel ?? CandidateEvaluationModel;
    this.overrideModel = options.overrideModel ?? EvaluationOverrideModel;
    this.auditLogger = options.auditLogger ?? new InMemoryAuditLogger();
  }

  public async createEvaluationVersion(
    tenantId: string,
    input: CreateEvaluationInput,
  ): Promise<CreateEvaluationResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant || input.tenant_id !== normalizedTenant) {
      throw new EvaluationConflictError(
        'Evaluation tenant_id does not match the scoped tenantId',
      );
    }

    const existingByIdempotency = await this.evaluationModel
      .findOne({ idempotency_key: input.idempotency_key })
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (existingByIdempotency) {
      if (existingByIdempotency.tenant_id !== normalizedTenant) {
        throw new EvaluationConflictError(
          'Idempotency key collision across tenants is prohibited',
        );
      }
      const dto = fromPersistenceEvaluationRecord(existingByIdempotency);
      return {
        evaluation: dto,
        deduplicated: true,
        persisted_at: dto.created_at,
      };
    }

    const record = toPersistenceEvaluationRecord(input);

    try {
      const created = await this.evaluationModel.create(record);
      const dto = fromPersistenceEvaluationRecord(created.toObject());
      return {
        evaluation: dto,
        deduplicated: false,
        persisted_at: dto.created_at,
      };
    } catch (err: unknown) {
      if (isMongoDuplicateKeyError(err)) {
        const concurrent = await this.evaluationModel
          .findOne({ idempotency_key: input.idempotency_key })
          .lean<CandidateEvaluationRecord>()
          .exec();
        if (concurrent) {
          if (concurrent.tenant_id !== normalizedTenant) {
            throw new EvaluationConflictError(
              'Idempotency key collision across tenants is prohibited',
            );
          }
          const dto = fromPersistenceEvaluationRecord(concurrent);
          return {
            evaluation: dto,
            deduplicated: true,
            persisted_at: dto.created_at,
          };
        }
        throw new EvaluationConflictError(
          `Duplicate evaluation_id or (tenant_id, application_id, evaluation_version) conflict for '${input.evaluation_id}'`,
        );
      }
      throw err;
    }
  }

  public async findEvaluationById(
    tenantId: string,
    evaluationId: string,
  ): Promise<CandidateEvaluation | null> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return null;
    }
    const found = await this.evaluationModel
      .findOne({ tenant_id: normalizedTenant, evaluation_id: evaluationId })
      .lean<CandidateEvaluationRecord>()
      .exec();
    return found ? fromPersistenceEvaluationRecord(found) : null;
  }

  public async findLatestEvaluationByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation | null> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return null;
    }
    const found = await this.evaluationModel
      .findOne({ tenant_id: normalizedTenant, application_id: applicationId })
      .sort({ evaluation_version: -1, created_at: -1 })
      .lean<CandidateEvaluationRecord>()
      .exec();
    return found ? fromPersistenceEvaluationRecord(found) : null;
  }

  public async listEvaluationsByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<CandidateEvaluation[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const rows = await this.evaluationModel
      .find({ tenant_id: normalizedTenant, application_id: applicationId })
      .sort({ evaluation_version: -1, created_at: -1 })
      .lean<CandidateEvaluationRecord[]>()
      .exec();
    return rows.map(fromPersistenceEvaluationRecord);
  }

  public async listLatestEvaluationsByJob(
    tenantId: string,
    jobId: string,
  ): Promise<CandidateEvaluation[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const rows = await this.evaluationModel
      .aggregate<CandidateEvaluationRecord>([
        { $match: { tenant_id: normalizedTenant, job_id: jobId } },
        { $sort: { evaluation_version: -1, created_at: -1 } },
        { $group: { _id: '$application_id', latest: { $first: '$$ROOT' } } },
        { $replaceRoot: { newRoot: '$latest' } },
      ])
      .exec();

    rows.sort(compareEvaluationsForJobList);
    return rows.map(fromPersistenceEvaluationRecord);
  }

  private async executeOverrideSteps(
    normalizedTenant: string,
    input: CreateOverrideTransactionInput,
    session?: ClientSession,
  ): Promise<CreateOverrideTransactionResult> {
    const queryOptions = session ? { session } : {};
    const existing = await this.evaluationModel
      .findOne(
        { tenant_id: normalizedTenant, evaluation_id: input.evaluation_id },
        undefined,
        queryOptions,
      )
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (!existing) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    const overrideId = input.override_id ?? crypto.randomUUID();
    const overriddenAtDate = toValidDate(
      input.overridden_at ?? new Date(),
      'overridden_at',
    );
    const provisionalAuditLogId = crypto.randomUUID();

    const auditRecord = await this.auditLogger.record(
      {
        audit_log_id: provisionalAuditLogId,
        tenant_id: normalizedTenant,
        actor_id: input.overridden_by,
        actor_role: input.actor_role,
        action: 'EVALUATION_OVERRIDDEN',
        entity_type: 'CandidateEvaluation',
        entity_id: existing.evaluation_id,
        metadata: {
          override_id: overrideId,
          application_id: existing.application_id,
          evaluation_version: existing.evaluation_version,
          override_rating: input.override_rating,
          reason_code: input.reason_code,
        },
        occurred_at: overriddenAtDate.toISOString(),
      },
      session ? { session } : undefined,
    );

    const overrideRecord: EvaluationOverrideRecord = {
      override_id: overrideId,
      evaluation_id: existing.evaluation_id,
      tenant_id: normalizedTenant,
      override_rating: input.override_rating,
      reason_code: input.reason_code,
      commentary: input.commentary,
      overridden_by: input.overridden_by,
      actor_role: input.actor_role,
      overridden_at: overriddenAtDate,
      audit_log_id: auditRecord.audit_log_id,
    };

    try {
      await this.overrideModel.create(
        [overrideRecord],
        session ? { session } : undefined,
      );
    } catch (err: unknown) {
      if (isMongoDuplicateKeyError(err)) {
        throw new EvaluationConflictError(
          `Override '${overrideId}' already exists`,
        );
      }
      throw err;
    }

    const updated = await this.evaluationModel
      .findOneAndUpdate(
        {
          tenant_id: normalizedTenant,
          evaluation_id: existing.evaluation_id,
          locked_at: null,
        },
        { $set: { human_override_flag: true } },
        { returnDocument: 'after', ...queryOptions },
      )
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (!updated) {
      throw new EvaluationLockedError();
    }

    return {
      override: fromPersistenceOverrideRecord(overrideRecord),
      evaluation: fromPersistenceEvaluationRecord(updated),
      auditRecord,
    };
  }

  public async createOverrideTransaction(
    tenantId: string,
    input: CreateOverrideTransactionInput,
  ): Promise<CreateOverrideTransactionResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const session = await mongoose.startSession();
    try {
      let txResult: CreateOverrideTransactionResult | undefined;
      try {
        await session.withTransaction(async () => {
          txResult = await this.executeOverrideSteps(normalizedTenant, input, session);
        });
      } catch (err: unknown) {
        if (isTransactionUnsupportedError(err)) {
          // Clean fallback for standalone local MongoDB instances without replica set
          return await this.executeOverrideSteps(normalizedTenant, input);
        }
        throw err;
      }

      if (!txResult) {
        throw new EvaluationConflictError('Override transaction did not return a result');
      }
      return txResult;
    } finally {
      await session.endSession();
    }
  }

  public async listOverridesByEvaluation(
    tenantId: string,
    evaluationId: string,
  ): Promise<EvaluationOverride[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const rows = await this.overrideModel
      .find({ tenant_id: normalizedTenant, evaluation_id: evaluationId })
      .sort({ overridden_at: -1 })
      .lean<EvaluationOverrideRecord[]>()
      .exec();
    return rows.map(fromPersistenceOverrideRecord);
  }

  public async listOverridesByApplication(
    tenantId: string,
    applicationId: string,
  ): Promise<EvaluationOverride[]> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return [];
    }
    const evalDocs = await this.evaluationModel
      .find(
        { tenant_id: normalizedTenant, application_id: applicationId },
        { evaluation_id: 1, _id: 0 },
      )
      .lean<Array<{ evaluation_id: string }>>()
      .exec();

    if (evalDocs.length === 0) {
      return [];
    }

    const evalIds = evalDocs.map((doc) => doc.evaluation_id);
    const rows = await this.overrideModel
      .find({
        tenant_id: normalizedTenant,
        evaluation_id: { $in: evalIds },
      })
      .sort({ overridden_at: -1 })
      .lean<EvaluationOverrideRecord[]>()
      .exec();

    return rows.map(fromPersistenceOverrideRecord);
  }

  public async patchSuggestedQuestion(
    tenantId: string,
    evaluationId: string,
    questionId: string,
    patch: PatchQuestionBody,
  ): Promise<SuggestedQuestion> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const existing = await this.evaluationModel
      .findOne({ tenant_id: normalizedTenant, evaluation_id: evaluationId })
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (!existing) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    const { updatedList, updatedItem } = applyQuestionPatchToList(
      existing.suggested_questions_json,
      questionId,
      patch,
    );

    const updateRes = await this.evaluationModel
      .updateOne(
        {
          tenant_id: normalizedTenant,
          evaluation_id: evaluationId,
          locked_at: null,
        },
        { $set: { suggested_questions_json: updatedList } },
      )
      .exec();

    if (updateRes.matchedCount !== 1) {
      throw new EvaluationLockedError();
    }

    return updatedItem;
  }

  public async markJobEvaluationsOutdated(
    tenantId: string,
    jobId: string,
  ): Promise<MarkJobOutdatedResult> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      return {
        markedCount: 0,
        affectedEvaluationIds: [],
        affectedApplicationIds: [],
        maxRequirementVersion: null,
      };
    }

    const allJobDocs = await this.evaluationModel
      .find(
        { tenant_id: normalizedTenant, job_id: jobId },
        {
          evaluation_id: 1,
          application_id: 1,
          requirement_version: 1,
          status: 1,
          locked_at: 1,
          _id: 0,
        },
      )
      .lean<
        Array<{
          evaluation_id: string;
          application_id: string;
          requirement_version: number;
          status: CandidateEvaluationRecord['status'];
          locked_at: Date | null;
        }>
      >()
      .exec();

    if (allJobDocs.length === 0) {
      return {
        markedCount: 0,
        affectedEvaluationIds: [],
        affectedApplicationIds: [],
        maxRequirementVersion: null,
      };
    }

    let maxRequirementVersion: number | null = null;
    const toMarkIds: string[] = [];
    const affectedApplicationIdSet = new Set<string>();

    for (const doc of allJobDocs) {
      if (
        maxRequirementVersion === null ||
        doc.requirement_version > maxRequirementVersion
      ) {
        maxRequirementVersion = doc.requirement_version;
      }
      if (doc.locked_at !== null) {
        continue;
      }
      affectedApplicationIdSet.add(doc.application_id);
      if (doc.status !== 'OUTDATED_BENCHMARK') {
        toMarkIds.push(doc.evaluation_id);
      }
    }

    if (toMarkIds.length > 0) {
      await this.evaluationModel
        .updateMany(
          {
            tenant_id: normalizedTenant,
            job_id: jobId,
            evaluation_id: { $in: toMarkIds },
            locked_at: null,
          },
          { $set: { status: 'OUTDATED_BENCHMARK' } },
        )
        .exec();
    }

    return {
      markedCount: toMarkIds.length,
      affectedEvaluationIds: toMarkIds,
      affectedApplicationIds: Array.from(affectedApplicationIdSet),
      maxRequirementVersion,
    };
  }

  public async lockEvaluation(
    tenantId: string,
    evaluationId: string,
    lockedAt: Date = new Date(),
  ): Promise<CandidateEvaluation> {
    const normalizedTenant = normalizeTenantId(tenantId);
    if (!normalizedTenant) {
      throw new EvaluationNotFoundError();
    }

    const existing = await this.evaluationModel
      .findOne({ tenant_id: normalizedTenant, evaluation_id: evaluationId })
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (!existing) {
      throw new EvaluationNotFoundError();
    }
    if (existing.locked_at !== null) {
      throw new EvaluationLockedError();
    }

    const lockDate = toValidDate(lockedAt, 'locked_at');
    const updated = await this.evaluationModel
      .findOneAndUpdate(
        {
          tenant_id: normalizedTenant,
          evaluation_id: evaluationId,
          locked_at: null,
        },
        { $set: { locked_at: lockDate } },
        { returnDocument: 'after' },
      )
      .lean<CandidateEvaluationRecord>()
      .exec();

    if (!updated) {
      throw new EvaluationLockedError();
    }

    return fromPersistenceEvaluationRecord(updated);
  }
}

// ============================================================================
// Factory Helper
// ============================================================================

export interface CreateEvaluationsRepositoryOptions {
  mode?: 'auto' | 'mongoose' | 'memory';
  auditLogger?: AuditLoggerPort;
}

export function createEvaluationsRepository(
  options: CreateEvaluationsRepositoryOptions = {},
): EvaluationsRepositoryPort {
  const mode = options.mode ?? 'auto';
  const auditLogger = options.auditLogger ?? new InMemoryAuditLogger();

  if (mode === 'memory') {
    return new InMemoryEvaluationsRepository(auditLogger);
  }

  if (mode === 'mongoose') {
    return new MongooseEvaluationsRepository({ auditLogger });
  }

  const isMongoConnected = mongoose.connection.readyState === 1;
  if (isMongoConnected && process.env.NODE_ENV !== 'test') {
    return new MongooseEvaluationsRepository({ auditLogger });
  }

  return new InMemoryEvaluationsRepository(auditLogger);
}
