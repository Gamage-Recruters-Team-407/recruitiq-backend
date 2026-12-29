# DEV-16 MongoDB Atlas & Mongoose 9 Database Design

**Module:** DEV-16 — AI Candidate Ranking & Evaluation (MOD-007 / AI-SPEC-05)  
**Mongoose Models:** [`src/modules/evaluations/evaluations.model.ts`](../../src/modules/evaluations/evaluations.model.ts)  
**Database Connection:** [`src/config/database.ts`](../../src/config/database.ts) (MongoDB Atlas + Mongoose 9.13.6)  
**Branch:** `Dev-16`  
**Audience:** Backend Lead, DEV-04 (Auth/Audit), DEV-05 (Tenants), DEV-13 (Applications), DEV-15 (AI Matching), DEV-17 (Skill Gap), DEV-23 (Analytics)

---

## 1. Architecture & Ownership Boundaries

- **MongoDB Atlas + Mongoose 9 ODM:** The RecruitIQ backend standardizes on MongoDB Atlas with Mongoose 9 (`mongoose@^9.13.6`). DEV-16 owns two dedicated collections:
  1. `candidate_evaluations` (`CandidateEvaluationModel`) — immutable, versioned AI evaluation scorecards & ranking snapshots.
  2. `evaluation_overrides` (`EvaluationOverrideModel`) — strictly add-only human recruiter / hiring manager override ledger.
- **Single-Writer Architecture (Decision B4):** The Python FastAPI AI service (`ai-service/app/modules/candidate_ranking/`) **never connects to or writes directly to MongoDB**. FastAPI computes deterministic rankings and structured evaluations and posts validated JSON to Express (`POST /internal/v1/evaluations/result`). Express is the sole persistence writer via Mongoose inside `src/modules/evaluations/`.
- **Separate Add-Only Override Collection (Decision B5):** Human overrides are stored as independent, immutable documents in `evaluation_overrides` rather than embedded inside or overwriting `candidate_evaluations`. `CandidateEvaluation.human_override_flag` is strictly a denormalized read cache kept atomically in sync inside a multi-document ACID transaction.

---

## 2. Collection Design & Cross-Module ID Policy

### 2.1 Cross-Module Identifier Policy

RecruitIQ spans multiple independently developed modules (DEV-04 through DEV-23) plus a Python AI service. To avoid brittle coupling between BSON `ObjectId`s and RFC 4122 UUIDs:

- All domain identifier fields (`evaluation_id`, `override_id`, `tenant_id`, `application_id`, `job_id`, `match_id`, `gap_report_id`, `cv_snapshot_id`, `overridden_by`, `audit_log_id`) are stored as **validated trimmed `String`s** matching `EntityIdSchema` (`/^[A-Za-z0-9][A-Za-z0-9._:-]*$/`, 1–128 chars).
- This seamlessly accepts **RFC 4122 UUIDs**, **24-character hex MongoDB ObjectId strings**, and **deterministic fixture IDs** (e.g., `app-c-1042`, `tenant-acme-001`, `job-bi-001`) while keeping 100% wire parity across Express (Zod v4), FastAPI (Pydantic v2), OpenAPI 3.1, and Mongoose 9.
- MongoDB's internal `_id` remains untouched for default BSON storage efficiency, while domain lookups and unique constraints use the explicit indexed business IDs (`evaluation_id`, `override_id`, `idempotency_key`).

### 2.2 Upstream & Cross-Module Collection References

| Referenced Collection | Owner | DEV-16 Reference Field(s) | Purpose | Deletion Policy |
|---|---|---|---|---|
| `tenants` / `companies` | DEV-05 | `tenant_id` (both collections) | Mandatory tenant isolation boundary on every query | Never cascade-delete DEV-16 audit collections |
| `job_applications` | DEV-13 | `application_id`, optional `job_id` | Links evaluation to applicant's requisition & stage | Never cascade-delete; lock upon final hiring decision |
| `semantic_match_results` | DEV-15 | `match_id` | Links exact quantitative semantic match snapshot (SRS §11.6) | Immutable reference |
| `skill_gap_reports` | DEV-17 | `gap_report_id` | Links exact skill gap readiness snapshot (SRS §13.5) | Immutable reference |
| `cv_snapshots` | DEV-08/09 | `cv_snapshot_id` | Exact immutable parsed CV version evaluated (BR-007) | Immutable reference |
| `users` | DEV-04 | `overridden_by` (`evaluation_overrides`) | Auditable identity of overriding Recruiter / HM / Company Admin | Never cascade-delete |
| `audit_logs` | DEV-04 | `audit_log_id` (`evaluation_overrides`) | Immutable platform audit log entry written in same transaction | Mandatory 1:1 linkage |

### 2.3 `candidate_evaluations` Document Shape

All nested scorecard structures are modeled as **explicit, strict Mongoose subdocuments** (`_id: false, strict: 'throw'`) rather than untyped blobs, giving both single-document read locality (zero `$lookup` needed for `GET /api/evaluations/:id`) and strict schema validation:

| Field Group | Fields | MongoDB Type / Constraints |
|---|---|---|
| Identity & Tenancy | `evaluation_id`, `tenant_id`, `application_id`, `job_id?`, `match_id`, `gap_report_id` | `String`, validated ID, `immutable: true` |
| Provenance (BR-007) | `cv_snapshot_id`, `requirement_version` (`>= 1`), `scoring_policy_version`, `evaluation_version` (`>= 1`) | `String` / `Int`, `immutable: true` |
| Ranking Output | `status` (`EvaluationStatus`), `rank_position` (`null \| >= 1`), `composite_compatibility_score` (`0..100`), `match_tier` (`MatchTier`), `rank_components_json` | `Number`, `String` enum, `RankComponentsSubSchema` |
| Blind-Safe Scorecard | `candidate_label`, `executive_summary` (anonymized, non-empty on `COMPLETED`), `dimension_scores_json` (6 unique dimensions on `COMPLETED`), `strengths_json` (≤ 5), `risks_and_flags_json`, `proficiency_inferences_json`, `suggested_questions_json` | Strict subdocument arrays/objects; **zero PII fields** (`strict: 'throw'` rejects `candidate_display_name` or any PII field) |
| Confidence & Escalation | `evaluation_confidence` (`0..1`), `confidence_band`, `low_confidence_alert_flag`, `confidence_reasons` | `Number`, enum, `Boolean`, `String[]`, `immutable: true` |
| Comparison & Blind Meta | `comparative_delta_attributes`, `blind_mode_applied`, `blind_policy_version` | `ComparativeDeltaAttributesSubSchema`, `Boolean`, `String \| null`, `immutable: true` |
| Reproducibility | `prompt_model_version`, `prompt_hash`, `reranker_version`, `schema_version` | `String`, `immutable: true` |
| Override Cache & Locking | `human_override_flag` (`Boolean`, default `false`), `idempotency_key` (unique), `locked_at` (`Date \| null`), `created_at` (`Date`) | Native BSON `Date` (`ISODate`), serialized to ISO-8601 UTC |

### 2.4 `evaluation_overrides` Document Shape

| Field | MongoDB Type / Constraints |
|---|---|
| `override_id` | `String`, unique, `immutable: true` |
| `evaluation_id` | `String`, required, `immutable: true` |
| `tenant_id` | `String`, required, `immutable: true` |
| `override_rating` | `String` enum (`STRONG_FIT \| GOOD_FIT \| HOLD \| NOT_SUITABLE`), `immutable: true` |
| `reason_code` | `String` (`UPPER_SNAKE_CASE`, 2–64 chars), `immutable: true` |
| `commentary` | `String \| null` (max 2,000 chars), `immutable: true` |
| `overridden_by` | `String`, required, `immutable: true` |
| `actor_role` | `String` enum (`CANDIDATE \| RECRUITER \| HIRING_MANAGER \| INTERVIEWER \| COMPANY_ADMIN \| SUPER_ADMIN`), `immutable: true` |
| `overridden_at` | `Date` (`ISODate`), required, `immutable: true` |
| `audit_log_id` | `String`, required, `immutable: true` |

---

## 3. Three-Layer Immutability & Add-Only Enforcement (BR-001, BR-016, SRS §12.7)

### 3.1 Layer 1 — Repository Layer (`src/modules/evaluations/evaluations.repository.ts`)

`evaluations.repository.ts` exports **no generic `update()` or `delete()` functions** for either collection. Every function requires `tenantId: string` as its first parameter and returns `404 Not Found` on tenant mismatch:

- `createEvaluationVersion(tenantId, payload)` — inserts a new document with unique `idempotency_key` and monotonic `evaluation_version`.
- `markOutdatedBenchmark(tenantId, filter)` — sets `{ $set: { status: 'OUTDATED_BENCHMARK' } }` with filter `locked_at: null`.
- `createOverrideTransaction(tenantId, ...)` — multi-document ACID transaction (Section 4).
- `patchSuggestedQuestion(tenantId, evaluationId, qid, patch)` — updates only `suggested_questions_json` with filter `{ tenant_id, evaluation_id, locked_at: null }`.
- `lockEvaluation(tenantId, evaluationId, lockedAt)` — one-time conditional update `{ tenant_id, evaluation_id, locked_at: null }` -> `{ $set: { locked_at } }`.

`EvaluationOverrideModel` exposes **only** `create` (inside `createOverrideTransaction`) and read-only `find` queries.

### 3.2 Layer 2 — Mongoose 9 ODM Layer (`evaluations.model.ts`)

1. **`strict: 'throw'` & `versionKey: false`:** Rejects unknown/unmodeled fields (including accidental PII fields such as `candidate_display_name`, `email`, or `phone`) at runtime.
2. **Field-level `immutable: true`:** Applied to all 10 fields on `EvaluationOverrideSchema` and all 31 immutable baseline/provenance fields on `CandidateEvaluationSchema`.
3. **Mongoose 9 Pre-Hooks & Exported Pure Validator (`validateCandidateEvaluationUpdate`):**
   - `EvaluationOverrideSchema`: blocks **all** `save` (non-new), `updateOne`, `updateMany`, `findOneAndUpdate`, `replaceOne`, `findOneAndReplace`, `deleteOne`, `deleteMany`, and `findOneAndDelete` operations unconditionally with `EvaluationImmutabilityError`.
   - `CandidateEvaluationSchema`: blocks **all** `deleteOne`, `deleteMany`, `findOneAndDelete`, `replaceOne`, and `findOneAndReplace` unconditionally; on `updateOne`, `updateMany`, `findOneAndUpdate`, and non-new `save`, rejects aggregation-pipeline updates, destructive operators (`$unset`, `$rename`, `$pull`, etc.), and any field outside the 4 permitted lifecycle mutations:
     - `status` -> `'OUTDATED_BENCHMARK'` only
     - `human_override_flag` -> `true` only
     - `suggested_questions_json` -> question status patch while unlocked
     - `locked_at` -> valid non-null `Date` (cannot be cleared)

### 3.3 Layer 3 — MongoDB Atlas Database-Level Defense-in-Depth

#### A. Collection-Level `$jsonSchema` Validators (MongoDB Atlas)

Apply these validators via migration script or Atlas CLI so even raw `mongosh` / driver writes obey domain bounds and reject PII fields (`additionalProperties: false`):

```javascript
// 1. candidate_evaluations collection validator
db.runCommand({
  collMod: 'candidate_evaluations',
  validationLevel: 'strict',
  validationAction: 'error',
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      required: [
        'evaluation_id',
        'tenant_id',
        'application_id',
        'match_id',
        'gap_report_id',
        'cv_snapshot_id',
        'requirement_version',
        'scoring_policy_version',
        'evaluation_version',
        'status',
        'composite_compatibility_score',
        'match_tier',
        'rank_components_json',
        'candidate_label',
        'executive_summary',
        'dimension_scores_json',
        'strengths_json',
        'risks_and_flags_json',
        'proficiency_inferences_json',
        'suggested_questions_json',
        'evaluation_confidence',
        'confidence_band',
        'low_confidence_alert_flag',
        'confidence_reasons',
        'comparative_delta_attributes',
        'blind_mode_applied',
        'prompt_model_version',
        'prompt_hash',
        'reranker_version',
        'schema_version',
        'human_override_flag',
        'idempotency_key',
        'created_at',
      ],
      properties: {
        evaluation_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        tenant_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        application_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        requirement_version: { bsonType: 'int', minimum: 1 },
        evaluation_version: { bsonType: 'int', minimum: 1 },
        status: {
          enum: [
            'PENDING',
            'IN_PROGRESS',
            'COMPLETED',
            'FALLBACK_COMPLETED',
            'OUTDATED_BENCHMARK',
            'FAILED',
          ],
        },
        rank_position: { bsonType: ['int', 'null'], minimum: 1 },
        composite_compatibility_score: {
          bsonType: ['double', 'int', 'decimal'],
          minimum: 0,
          maximum: 100,
        },
        match_tier: { enum: ['STRONG_FIT', 'GOOD_FIT', 'PARTIAL_FIT', 'LOW_FIT'] },
        evaluation_confidence: {
          bsonType: ['double', 'int', 'decimal'],
          minimum: 0,
          maximum: 1,
        },
        confidence_band: { enum: ['HIGH', 'MEDIUM', 'LOW'] },
        strengths_json: { bsonType: 'array', maxItems: 5 },
        human_override_flag: { bsonType: 'bool' },
        blind_mode_applied: { bsonType: 'bool' },
        locked_at: { bsonType: ['date', 'null'] },
        created_at: { bsonType: 'date' },
      },
    },
  },
});

// 2. evaluation_overrides collection validator (strictly add-only schema)
db.runCommand({
  collMod: 'evaluation_overrides',
  validationLevel: 'strict',
  validationAction: 'error',
  validator: {
    $jsonSchema: {
      bsonType: 'object',
      additionalProperties: false,
      required: [
        '_id',
        'override_id',
        'evaluation_id',
        'tenant_id',
        'override_rating',
        'reason_code',
        'commentary',
        'overridden_by',
        'actor_role',
        'overridden_at',
        'audit_log_id',
      ],
      properties: {
        _id: { bsonType: 'objectId' },
        override_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        evaluation_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        tenant_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
        override_rating: { enum: ['STRONG_FIT', 'GOOD_FIT', 'HOLD', 'NOT_SUITABLE'] },
        reason_code: {
          bsonType: 'string',
          minLength: 2,
          maxLength: 64,
          pattern: '^[A-Z][A-Z0-9_]*$',
        },
        commentary: { bsonType: ['string', 'null'], maxLength: 2000 },
        overridden_by: { bsonType: 'string', minLength: 1, maxLength: 128 },
        actor_role: {
          enum: [
            'CANDIDATE',
            'RECRUITER',
            'HIRING_MANAGER',
            'INTERVIEWER',
            'COMPANY_ADMIN',
            'SUPER_ADMIN',
          ],
        },
        overridden_at: { bsonType: 'date' },
        audit_log_id: { bsonType: 'string', minLength: 1, maxLength: 128 },
      },
    },
  },
});
```

#### B. Least-Privilege MongoDB Atlas Custom Role

Create a custom database role in MongoDB Atlas for the Express application user on these two collections:

| Collection | Allowed Actions | Explicitly Denied |
|---|---|---|
| `evaluation_overrides` | `find`, `insert` | `update`, `remove` (enforces add-only at DB engine level!) |
| `candidate_evaluations` | `find`, `insert`, `update` | `remove` (prevents deletion at DB engine level!) |

---

## 4. Multi-Document ACID Transaction Pattern (`POST /api/evaluations/:id/override`)

MongoDB Atlas runs on a replica set, supporting native multi-document ACID transactions. Submitting a human override **must** atomically:
1. Verify `tenant_id` ownership (else return `404 Not Found`) and `locked_at === null` (else return `409 Conflict`).
2. Insert the immutable `EvaluationOverride` document.
3. Set `human_override_flag: true` on `CandidateEvaluation` (using `{ tenant_id, evaluation_id, locked_at: null }` filter to prevent race conditions with concurrent hiring finalization).
4. Insert the immutable DEV-04 `AuditLog` document with the matching `audit_log_id`.

```typescript
const session = await mongoose.startSession();
try {
  const result = await session.withTransaction(async () => {
    const existing = await CandidateEvaluationModel.findOne(
      { tenant_id: tenantId, evaluation_id: evaluationId },
      { evaluation_id: 1, locked_at: 1, evaluation_version: 1 },
      { session },
    ).lean();

    if (!existing) {
      throw new NotFoundError('Evaluation not found'); // HTTP 404 (incl. cross-tenant)
    }
    if (existing.locked_at !== null) {
      throw new ConflictError('Evaluation is permanently locked after final hiring decision'); // HTTP 409
    }

    const [createdOverride] = await EvaluationOverrideModel.create(
      [
        {
          override_id: overrideId,
          evaluation_id: evaluationId,
          tenant_id: tenantId,
          override_rating: body.override_rating,
          reason_code: body.reason_code,
          commentary: body.commentary ?? null,
          overridden_by: actor.userId,
          actor_role: actor.role,
          overridden_at: now,
          audit_log_id: auditLogId,
        },
      ],
      { session },
    );

    const updateRes = await CandidateEvaluationModel.updateOne(
      { tenant_id: tenantId, evaluation_id: evaluationId, locked_at: null },
      { $set: { human_override_flag: true } },
      { session },
    );
    if (updateRes.matchedCount !== 1) {
      throw new ConflictError('Evaluation was locked concurrently');
    }

    // DEV-04 AuditLog insert in the same transaction session
    await auditLogRepository.insertOverrideAudit(
      { audit_log_id: auditLogId, tenant_id: tenantId, evaluation_id: evaluationId, override_id: overrideId, actor },
      session,
    );

    return createdOverride;
  });

  // Emit `evaluation.overridden` (IDs & versions only, zero PII) AFTER commit succeeds
  await emitEvaluationOverriddenEvent({ ... });
  return result;
} finally {
  await session.endSession();
}
```

---

## 5. Compound Index Rationale & NFR-PERF-003 (2,000 Applicants, P95 ≤ 1.0 s)

### 5.1 Tenant-First Index Design

Every multi-document index leads with `tenant_id: 1`. Every repository query starts with `{ tenant_id }`, ensuring B-tree index bounds stay strictly within a single tenant and cross-tenant IDs return `404 Not Found` (SRS §24.3).

#### `candidate_evaluations` Indexes

| Index Name | Key Pattern | Unique | Queries / Routes Served |
|---|---|---|---|
| `uq_candidate_evaluations_evaluation_id` | `{ evaluation_id: 1 }` | Yes | `GET /api/evaluations/:id`, `POST /api/evaluations/:id/override`, `PATCH /api/evaluations/:id/questions/:qid` (always paired with `tenant_id` check) |
| `uq_candidate_evaluations_idempotency_key` | `{ idempotency_key: 1 }` | Yes | `POST /internal/v1/evaluations/result`, `skill_gap.completed` idempotency guard (`application_id:cv_snapshot_id:requirement_version:policy_version`) |
| `uq_candidate_evaluations_tenant_app_version_desc` | `{ tenant_id: 1, application_id: 1, evaluation_version: -1 }` | Yes | Monotonic version uniqueness; `GET /api/evaluations/:id/history`; latest-version lookup (`sort({ evaluation_version: -1 }).limit(1)`) with zero in-memory sort |
| `idx_candidate_evaluations_tenant_status` | `{ tenant_id: 1, status: 1 }` | No | `POST /api/jobs/:id/rankings/rescore` (`OUTDATED_BENCHMARK` transitions), ops monitoring for `FAILED` / `FALLBACK_COMPLETED` |
| `idx_candidate_evaluations_tenant_tier_score_desc` | `{ tenant_id: 1, match_tier: 1, composite_compatibility_score: -1 }` | No | Cold-cache `GET /api/jobs/:id/rankings?tier=...&minScore=...` with pre-sorted descending score scan (no blocking `SORT` stage) |
| `idx_candidate_evaluations_tenant_low_confidence` | `{ tenant_id: 1, low_confidence_alert_flag: 1 }` | No | `GET /api/jobs/:id/rankings?lowConfidenceOnly=true` and Platform AI Governance (FR-EVL-005) |

#### `evaluation_overrides` Indexes

| Index Name | Key Pattern | Unique | Queries / Routes Served |
|---|---|---|---|
| `uq_evaluation_overrides_override_id` | `{ override_id: 1 }` | Yes | Direct override lookup / audit cross-reference |
| `idx_evaluation_overrides_tenant_eval_time_desc` | `{ tenant_id: 1, evaluation_id: 1, overridden_at: -1 }` | No | `GET /api/evaluations/:id`, `GET /api/evaluations/:id/history`, `GET /api/applications/:id/assessment-summary` (newest override first, zero sort) |
| `idx_evaluation_overrides_tenant_reviewer` | `{ tenant_id: 1, overridden_by: 1 }` | No | Per-reviewer audit trail & DEV-23 override calibration analytics |

### 5.2 Meeting NFR-PERF-003 (2,000 Applicants at P95 ≤ 1.0 s)

1. **Hot Path — Redis Sorted Set (`evaluations.leaderboard.ts`):**
   - Key: `leaderboard:{tenant_id}:{job_id}:{scoring_policy_version}`
   - Paginated `ZREVRANGE` reads serve 20–50 ranked rows in `< 20 ms`, refreshed/invalidated by Express on new evaluation persistence or manual rescore.
2. **Cold-Cache / Multi-Facet MongoDB Fallback:**
   - Uses `.lean()` and explicit projection excluding heavy narrative subdocuments (`executive_summary`, `strengths_json`, `risks_and_flags_json`, `proficiency_inferences_json`, `suggested_questions_json`) on list queries, keeping wire transfer and BSON deserialization tiny across 2,000 documents.
   - Full nested scorecard documents are returned only on single-candidate detail routes (`GET /api/evaluations/:id`), where MongoDB's embedded subdocument model avoids multi-table joins entirely.
3. **Production Atlas Indexing Rule:**
   - Set `autoIndex: false` in production connection options and apply indexes via a controlled deployment script (`Model.syncIndexes()`) to prevent cold-start foreground index builds.

---

## 6. SRS & Business Rule Traceability

| Spec / Rule | Requirement | MongoDB + Mongoose 9 Implementation |
|---|---|---|
| **SRS §12.5** | Exact evaluation & override data elements (`evaluation_id`, `match_id`, `application_id`, anonymized `executive_summary`, 6 dimensions, strengths, risks/flags, proficiency inferences, suggested questions, confidence, override ledger, `prompt_model_version`, `prompt_hash`) | 100% exact snake_case fields in `evaluations.model.ts`, aligned 1:1 with `evaluations.validation.ts` (Zod v4) and `ai-service/.../schemas/` (Pydantic v2). |
| **BR-001** | Advisory-only AI; zero automated Hire/Reject authority | No pipeline disposition or hire/reject fields exist on `candidate_evaluations`; human overrides explicitly record `overridden_by` + `actor_role`. |
| **BR-007** | Full version reproducibility | Immutable `cv_snapshot_id`, `requirement_version`, `scoring_policy_version`, `evaluation_version`, `prompt_model_version`, `prompt_hash`, `reranker_version`, `schema_version`, `blind_policy_version`, and unique `idempotency_key`. |
| **BR-016 & SRS §12.7** | Immutable baseline, add-only overrides, post-decision lock | 3-layer enforcement (Repository + Mongoose `immutable: true` & pre-hooks + MongoDB Atlas `$jsonSchema` & custom DB role) + one-time `locked_at` lock + ACID override transaction. |
| **FR-EVL-006 / AC-015** | Blind-safe storage separate from PII | `candidate_label` + anonymized `executive_summary`; zero PII columns on `candidate_evaluations` (`strict: 'throw'` rejects accidental PII persistence). |
| **Decision B5** | Separate add-only override storage + denormalized flag | Dedicated `evaluation_overrides` collection + one-way `human_override_flag` (`false -> true`) updated inside `session.withTransaction()`. |
