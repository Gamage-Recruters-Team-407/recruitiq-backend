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
- DEV-08 replica-set verification and storage cleanup agreement for the snapshot adapter below
- DEV-11 transaction-aware reads and shared atomic job mutation guard
- approved unique application reference allocation and index provisioning
- confirmed DEV-14 history initialization and stage-transition integration
- production DEV-15/22 event delivery after confirmed commit
- isolated MongoDB replica-set rollback, concurrency and ownership verification

No production dependencies, database records, indexes, shared middleware, global
routes or environment files are changed. Test JWTs and receipts are synthetic.

## DEV-08 snapshot adapter

When composition is approved, supply `new Dev08SnapshotCreator()` as
`TransactionalDependencies.snapshots`. The legacy snapshot-ID flow is unchanged.
The server resolves candidateId for the application. Only the authenticated
userId, canonical cvDocumentId, preallocated applicationId and active session
go to DEV-08. DEV-08 checks ownership and verification for new snapshots.
The adapter checks the document and maps snapshotId to cvSnapshotId before
the application insert. A matching retry reuses the snapshot. A conflicting
attachment returns SNAPSHOT_EXISTS (409), distinct from ACTIVE_APPLICATION_EXISTS.
CV_NOT_FOUND (404) covers missing and inaccessible documents. CV_ARCHIVED and
CV_NOT_VERIFIED return 409. Unknown AppErrors become SUBMISSION_UNAVAILABLE.
Raw driver errors retain retry labels until the controller sanitizes failures.

### Joint verification with DEV-08 before activation

Use an approved isolated replica set, temporary storage and synthetic CVs only.
Verify both modules use the same MongoDB client and session. Observe from an
independent reader that neither write is visible before commit and that a
successful commit links exactly one snapshot and application in both directions.
Exercise foreign, archived and unverified CVs, conflicting attachments, a failed
insert after snapshot creation, callback retry, concurrent duplicate submissions
and uncertain commit outcomes. Check committed rows and stored copies separately.

MongoDB cannot roll back copied files. DEV-08 attempts cleanup on snapshot
creation failure, but a later abort or retry can leave a copy without a row.
Agree with DEV-08 on tracking each attempted copy, reconciling it against
committed snapshot references after the outcome is known, and retrying cleanup
of confirmed orphans. Never remove a copy solely because commit acknowledgement
failed. DEV-08 owns storage cleanup. The mock tests do not prove rollback.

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
The transaction tests inject the DEV-08 boundary and simulate callback retries.
