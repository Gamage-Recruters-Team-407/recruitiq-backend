# DEV-13 application submission foundations

Phase B2A defines internal TypeScript ports in `src/modules/applications/applications.ports.ts`.
No public endpoint, collection, index or production adapter is registered.

## Calling the service

A future trusted adapter supplies the authenticated user ID and server time separately from
the untrusted request to `ApplicationSubmissionService.submit`. The request accepts
`jobId`, `cvSnapshotId`, literal `processingConsent: true`, optional `coverNote` and
optional `screeningAnswers`. Candidate IDs, tenant IDs and lifecycle fields in this
request are rejected. The earlier internal schema still accepts a resolved candidate ID.

DEV-11 owns the screening question definitions. Each provisional answer has
`{ questionId, answer }`. TEXT accepts nonblank trimmed strings, YES_NO requires
a boolean (including false), and MULTIPLE_CHOICE accepts one exact configured option
after trimming. Omit unanswered optional questions. Duplicate IDs and unknown questions
are rejected. Confirm the single-choice representation before publishing a wire format.

## Adapter responsibilities and outstanding decisions

| Port | Required behavior and coordination |
| --- | --- |
| CandidateIdentityResolver | DEV-04 and DEV-07 must map the authenticated user to an authorized candidate. A missing mapping denies submission. |
| PublishedJobReader | DEV-11 must supply authoritative publication, open state, closing instant, tenant, screening questions and version ID from the same job revision. The closing instant is exclusive. |
| SnapshotResolver | DEV-08 must verify ownership and immutability of the requested snapshot. Return only its ID and owner. Never substitute the latest CV. |
| RequirementVersionResolver | DEV-11 and DEV-12 must verify the exact tenant, job and snapshot ID. Confirm the mapping to DEV-16's numeric requirement version separately. |
| LifecycleInitializer | DEV-14 supplies the initial status and active, non-terminal flags. Initialization must be side-effect free. Confirm stage ownership, finality and withdrawal rules before persistence. |
| ApplicationRepository | DEV-13 must scope reads to the resolved candidate and job. Confirm tenant/company mapping, reference allocation and downstream identity mapping with DEV-16 and DEV-23. |

## Persistence boundary

The service records the supplied submission instant as the time consent was accepted.
The active lookup is an early rejection only. The future repository must atomically enforce
one active application per candidate and job, account for concurrent job changes, and
return a duplicate outcome for an active conflict. Terminal history alone does not impose
a reapplication policy. Confirm tenant scoping and the lifecycle predicate before creating indexes.

Only a confirmed created outcome with a nonblank application ID succeeds. Both duplicate paths
raise the same 409 AppError. Zod validation errors and adapter failures reject the call.
A future API boundary must map failures to safe responses. No automatic retries occur.

The Vitest suites use synthetic data and injected test doubles. Scripted concurrent outcomes
exercise conflict handling only. Database integrity, CV immutability, trusted identity resolution
and real lifecycle behavior require separate integration verification.
