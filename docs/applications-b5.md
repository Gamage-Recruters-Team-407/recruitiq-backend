# DEV-13 B5 — Submission HTTP boundary (review only)

## Scope

The router factory prepares POST /api/applications without registering an incomplete
production endpoint. It reuses the shared DEV-04 JWT authentication and JOB_SEEKER
role authorization, existing documentSubmissionSchema, and transactional submission
service interface. No pre-existing validation or service file is changed.

## Request and response

Request JSON:
- jobId (existing identifier contract)
- cvDocumentId (24-character ObjectId)
- processingConsent (true)
- optional coverNote
- optional screeningAnswers: [{ questionId, answer: string | boolean }]

Strict validation rejects all other fields, including candidate/user/tenant identity,
snapshot identifiers, lifecycle, application reference and submission timestamp.
The authenticated JWT subject and server clock are used instead.
Transport parsing is handled by the existing application JSON middleware.

On confirmed transactional service success, HTTP 201:
```json
{"data":{"applicationId":"507f1f77bcf86cd799439014","applicationReference":"APP-2026-010245"}}
```

Only receipt fields are returned. Known AppError status/code pairs are preserved.
Zod errors become a generic HTTP 400 VALIDATION_ERROR (shared error middleware
does not handle Zod). Unknown errors return a sanitized 500 rather than incorrectly
mapping raw MongoDB duplicate errors to DUPLICATE_EMAIL. The production
repository remains responsible for classifying BR-006 duplicate conflicts.
Malformed JSON rejected by the global parser is outside this unmounted router;
review global parser error handling with the backend lead before production.

The duplicate response currently contains the existing AppError message/code;
returning the existing owned application's reference and status requires a
confirmed owner-scoped read and an approved response contract (FR-PIP-001).

## Production activation remains blocked

Do not mount the factory in src/routes/index.ts yet. Required:
- DEV-07 canonical candidate identity mapping
- DEV-08 verified immutable CV snapshot creation in the transaction
- DEV-11 transaction-aware reads and shared atomic job mutation guard
- approved unique application reference allocation and index provisioning
- confirmed DEV-14 history initialization and stage-transition integration
- production DEV-15/22 event delivery after confirmed commit
- isolated MongoDB replica-set rollback, concurrency and ownership verification

No production dependencies, database records, indexes, shared middleware, global
routes or environment files are changed. Test JWTs and receipts are synthetic.

## Verification

Run from the Windows backend repository:

```powershell
npm.cmd run build
npx.cmd vitest run applications
git diff --check
git status --short
```

The new Supertest suite uses the real shared authentication/error middleware but
injects a synthetic submission service. It is not a real MongoDB integration test.
The existing 176 application tests should remain intact. Full compilation and
test execution must be verified in the actual repository.
