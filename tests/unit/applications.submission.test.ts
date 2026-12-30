import { expect, test, vi } from 'vitest';
import { ZodError } from 'zod';
import { ApplicationSubmissionService } from '../../src/modules/applications/applications.submission';
import type {
  ApplicationRepository, SubmissionDependencies, SubmissionJob,
} from '../../src/modules/applications/applications.ports';

const now = new Date('2030-01-01T00:00:00Z');
const request = {
  jobId: 'job', cvSnapshotId: 'snapshot', processingConsent: true, coverNote: ' Hello ',
  screeningAnswers: [{ questionId: 'travel', answer: false }],
};
const version = { tenantId: 'tenant', jobId: 'job', jobRequirementVersionId: 'exact' };
const job: SubmissionJob = {
  ...version, published: true, open: true,
  screeningQuestions: [{ questionId: 'travel', question: 'Travel?', type: 'YES_NO', required: true }],
};
const snapshot = { candidateId: 'owner', cvSnapshotId: 'snapshot' };
const lifecycle = { status: 'TEST_ONLY', active: true, terminal: false };
const prior = { candidateId: 'owner', jobId: 'job', applicationId: 'previous', active: true, terminal: false };

function setup() {
  const createAtomic = vi.fn<ApplicationRepository['createAtomic']>()
    .mockResolvedValue({ outcome: 'created', applicationId: 'new' });
  const deps: SubmissionDependencies = {
    identity: { resolveCandidateId: vi.fn(async () => 'owner') },
    jobs: { findPublishedJob: vi.fn(async () => job) },
    versions: { resolveExactVersion: vi.fn(async () => version) },
    snapshots: { resolveOwnedSnapshot: vi.fn(async () => snapshot) },
    lifecycle: { initialize: vi.fn(async () => lifecycle) },
    applications: { findActive: vi.fn(async () => null), createAtomic },
  };
  const service = new ApplicationSubmissionService(deps);
  return { deps, createAtomic, submit: (payload: unknown = request, user = 'user') =>
    service.submit(user, payload, now) };
}

test('uses trusted identity, exact snapshot, version, consent time and injected lifecycle', async () => {
  const { deps, submit, createAtomic } = setup();
  const original = structuredClone(request);
  await expect(submit()).resolves.toEqual({ applicationId: 'new' });
  expect(deps.identity.resolveCandidateId).toHaveBeenCalledWith('user');
  expect(deps.jobs.findPublishedJob).toHaveBeenCalledWith('job');
  expect(deps.applications.findActive).toHaveBeenCalledWith('owner', 'job');
  expect(deps.snapshots.resolveOwnedSnapshot).toHaveBeenCalledWith('owner', 'snapshot');
  expect(deps.versions.resolveExactVersion).toHaveBeenCalledWith(version);
  expect(deps.lifecycle.initialize).toHaveBeenCalledWith(job);
  expect(createAtomic).toHaveBeenCalledExactlyOnceWith({
    ...request, ...version, ...snapshot, coverNote: 'Hello', lifecycle, submittedAt: now, consentedAt: now,
  });
  expect(request).toEqual(original);
});

test.each(['identity', 'jobs', 'versions', 'snapshots', 'lifecycle', 'applications'] as const)(
  'fails closed without %s', async (key) => {
    const { deps, submit, createAtomic } = setup();
    Reflect.deleteProperty(deps, key);
    await expect(submit()).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
    expect(createAtomic).not.toHaveBeenCalled();
  }
);

test('requires an authenticated user and a resolved candidate', async () => {
  const { deps, submit, createAtomic } = setup();
  await expect(submit(request, ' ')).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  expect(deps.identity.resolveCandidateId).not.toHaveBeenCalled();
  deps.identity.resolveCandidateId = async () => null;
  await expect(submit()).rejects.toMatchObject({ code: 'CANDIDATE_REQUIRED' });
  expect(createAtomic).not.toHaveBeenCalled();
});

test.each([
  { candidateId: 'forged' }, { processingConsent: undefined }, { processingConsent: false },
  { cvSnapshotId: ' ' }, { screeningAnswers: [] },
  { screeningAnswers: [{ questionId: 'travel', answer: 'yes' }] },
  { screeningAnswers: [{ questionId: 'fake', answer: true }] },
])('rejects invalid input %o before writing', async (change) => {
  const { submit, createAtomic } = setup();
  await expect(submit({ ...request, ...change })).rejects.toThrow(ZodError);
  expect(createAtomic).not.toHaveBeenCalled();
});

test.each([null, { ...job, jobId: 'other' }, { ...job, published: false },
  { ...job, open: false }, { ...job, closesAt: now }])('rejects unavailable job %o', async (result) => {
  const { deps, submit, createAtomic } = setup();
  deps.jobs.findPublishedJob = async () => result;
  await expect(submit()).rejects.toMatchObject({ code: 'JOB_UNAVAILABLE' });
  expect(createAtomic).not.toHaveBeenCalled();
});

test.each([null, { ...snapshot, candidateId: 'other' }, { ...snapshot, cvSnapshotId: 'latest' }])(
  'rejects missing, foreign or substituted CV %o', async (result) => {
    const { deps, submit, createAtomic } = setup();
    deps.snapshots.resolveOwnedSnapshot = async () => result;
    await expect(submit()).rejects.toMatchObject({ code: 'SNAPSHOT_UNAVAILABLE' });
    expect(createAtomic).not.toHaveBeenCalled();
  }
);

test.each([null, { ...version, tenantId: 'other' }, { ...version, jobId: 'other' },
  { ...version, jobRequirementVersionId: 'latest' }])('requires exact version %o', async (result) => {
  const { deps, submit, createAtomic } = setup();
  deps.versions.resolveExactVersion = async () => result;
  await expect(submit()).rejects.toMatchObject({ code: 'VERSION_UNAVAILABLE' });
  expect(createAtomic).not.toHaveBeenCalled();
});

test('does not infer an absent requirement version', async () => {
  const { deps, submit, createAtomic } = setup();
  deps.jobs.findPublishedJob = async () => ({ ...job, jobRequirementVersionId: undefined });
  await expect(submit()).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
  expect(createAtomic).not.toHaveBeenCalled();
});

test.each([null, { ...lifecycle, active: false }, { ...lifecycle, terminal: true },
  { ...lifecycle, status: ' ' }])('rejects invalid initialization %o', async (result) => {
  const { deps, submit, createAtomic } = setup();
  deps.lifecycle.initialize = async () => result;
  await expect(submit()).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
  expect(createAtomic).not.toHaveBeenCalled();
});

test('rejects a known active duplicate, but terminal history alone does not block', async () => {
  const { deps, submit, createAtomic } = setup();
  deps.applications.findActive = async () => prior;
  await expect(submit()).rejects.toMatchObject({ code: 'ACTIVE_APPLICATION_EXISTS' });
  expect(createAtomic).not.toHaveBeenCalled();
  deps.applications.findActive = async () => ({ ...prior, terminal: true, active: false });
  await expect(submit()).resolves.toEqual({ applicationId: 'new' });
});

test('simulates two passing prechecks and an atomic repository conflict', async () => {
  const { submit, createAtomic } = setup();
  createAtomic.mockResolvedValueOnce({ outcome: 'created', applicationId: 'winner' })
    .mockResolvedValueOnce({ outcome: 'duplicate' });
  const results = await Promise.allSettled([submit(), submit()]);
  expect(results).toMatchObject([
    { status: 'fulfilled', value: { applicationId: 'winner' } },
    { status: 'rejected', reason: { code: 'ACTIVE_APPLICATION_EXISTS', statusCode: 409 } },
  ]);
});

test('never returns success for a failed write or empty receipt', async () => {
  const { submit, createAtomic } = setup();
  createAtomic.mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce({ outcome: 'created', applicationId: ' ' });
  await expect(submit()).rejects.toThrow('offline');
  await expect(submit()).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
});
