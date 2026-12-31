import { Types, type ClientSession } from 'mongoose';
import { expect, test, vi } from 'vitest';
import type { JobDocument } from '../../src/modules/jobs/jobs.repository';
import { Dev11PublishedJobReader, Dev11RequirementVersionResolver } from '../../src/modules/applications/applications.jobs';
import type { TransactionalDependencies } from '../../src/modules/applications/applications.ports';
import { TransactionalSubmissionService } from '../../src/modules/applications/applications.submission';

const job = new Types.ObjectId();
const snapshot = new Types.ObjectId();
const expected = {
  jobId: job.toHexString(), tenantId: 'company-a', jobRequirementVersionId: snapshot.toHexString(),
};
const question = { questionId: 'available', question: 'Available?', required: true, type: 'YES_NO' as const };
const published: Partial<JobDocument> = {
  _id: job, tenantId: expected.tenantId, status: 'PUBLISHED', isPublic: true,
  jobRequirementVersionId: expected.jobRequirementVersionId, version: 17,
  screeningQuestions: [question], closingDate: new Date('2100-01-01T00:00:00Z'),
};
const exact = { _id: snapshot, jobId: expected.jobId, tenantId: expected.tenantId, version: 17 };
const session = { inTransaction: () => true } as ClientSession;

function fixture() {
  const findPublishedPublicById = vi.fn(async (_id: string): Promise<Partial<JobDocument> | null> => published);
  const findByIdAndTenant = vi.fn(async (_id: string, _tenant: string): Promise<typeof exact | null> => exact);
  const jobs = new Dev11PublishedJobReader({ findPublishedPublicById });
  const versions = new Dev11RequirementVersionResolver({ findByIdAndTenant }, jobs);
  return { jobs, versions, findPublishedPublicById, findByIdAndTenant };
}

test('maps public job facts and authoritative questions and uses the tenant-scoped exact lookup', async () => {
  const { jobs, versions, findPublishedPublicById, findByIdAndTenant } = fixture();
  expect(await jobs.findPublishedJob(expected.jobId)).toEqual({
    ...expected, published: true, open: true, closesAt: published.closingDate,
    screeningQuestions: [question], revision: 17,
  });
  expect(await versions.resolveExactVersion(expected)).toEqual({ ...expected, version: 17 });
  expect(findPublishedPublicById).toHaveBeenCalledWith(expected.jobId);
  expect(findByIdAndTenant).toHaveBeenCalledExactlyOnceWith(expected.jobRequirementVersionId, expected.tenantId);
});

test('allows a public job without a deadline or questions', async () => {
  const { jobs, findPublishedPublicById } = fixture();
  findPublishedPublicById.mockResolvedValue({ ...published, closingDate: undefined, screeningQuestions: [] });
  expect(await jobs.findPublishedJob(expected.jobId)).toMatchObject({ open: true, screeningQuestions: [] });
});

test.each([
  null, { status: 'CLOSED' }, { status: 'DRAFT' }, { status: 'APPROVED' }, { isPublic: false },
  { _id: new Types.ObjectId() }, { tenantId: ' ' }, { closingDate: new Date(0) },
  { closingDate: new Date(NaN) }, { jobRequirementVersionId: undefined },
  { jobRequirementVersionId: 'bad' }, { screeningQuestions: undefined }, { version: 0 },
] as (Partial<JobDocument> | null)[])('rejects unavailable job or incomplete projection %o', async change => {
  const { jobs, findPublishedPublicById } = fixture();
  findPublishedPublicById.mockResolvedValue(change && { ...published, ...change });
  expect(await jobs.findPublishedJob(expected.jobId)).toBeNull();
});

test('closing instant is exclusive', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(published.closingDate!.getTime());
  try {
    expect(await fixture().jobs.findPublishedJob(expected.jobId)).toBeNull();
  } finally {
    clock.mockRestore();
  }
});

test('invalid input cannot trigger a repository query', async () => {
  const { jobs, versions, findPublishedPublicById, findByIdAndTenant } = fixture();
  expect(await jobs.findPublishedJob('bad')).toBeNull();
  for (const invalid of [{ tenantId: '' }, { jobId: 'bad' }, { jobRequirementVersionId: 'bad' }]) {
    expect(await versions.findExact({ ...expected, ...invalid }, session)).toBeNull();
  }
  expect(findPublishedPublicById).not.toHaveBeenCalled();
  expect(findByIdAndTenant).not.toHaveBeenCalled();
});

test.each([
  null, { _id: new Types.ObjectId() }, { tenantId: 'company-b' }, { jobId: new Types.ObjectId().toHexString() },
  { version: 0 }, { version: -1 }, { version: 2.5 }, { version: NaN }, { version: 2 ** 53 },
])('rejects missing, mismatched or invalid snapshot %o without fallback', async change => {
  const { versions, findByIdAndTenant } = fixture();
  findByIdAndTenant.mockResolvedValue(change && { ...exact, ...change });
  expect(await versions.findExact(expected, session)).toBeNull();
  expect(findByIdAndTenant).toHaveBeenCalledTimes(1);
});

test.each([
  { tenantId: 'company-b' }, { version: 18 }, { jobRequirementVersionId: new Types.ObjectId().toHexString() },
  { isPublic: false },
])('checks the live job again on transaction retry %o', async change => {
  const { versions, findPublishedPublicById } = fixture();
  expect(await versions.findExact(expected, session)).toEqual({ ...expected, version: 17 });
  findPublishedPublicById.mockResolvedValue({ ...published, ...change });
  expect(await versions.findExact(expected, session)).toBeNull();
});

test('transactional reads require an active transaction', async () => {
  const { versions, findByIdAndTenant } = fixture();
  await expect(versions.findExact(expected, { inTransaction: () => false } as ClientSession))
    .rejects.toThrow('requires a transaction');
  expect(findByIdAndTenant).not.toHaveBeenCalled();
});

function submission() {
  const readers = fixture();
  const id = () => new Types.ObjectId().toHexString();
  const candidateId = id();
  const userId = id();
  const cvDocumentId = id();
  const createForApplication = vi.fn(async () => ({ userId, candidateId, cvDocumentId, cvSnapshotId: id() }));
  const findActiveOwned = vi.fn<TransactionalDependencies['applications']['findActiveOwned']>().mockResolvedValue(null);
  const insert = vi.fn<TransactionalDependencies['applications']['insert']>(async input => input.applicationId);
  const service = new TransactionalSubmissionService({
    jobs: readers.jobs, versions: readers.versions, identity: { resolveCandidateId: async () => candidateId },
    snapshots: { createForApplication }, applications: { findActiveOwned, insert },
    nextReference: () => 'TEST', transaction: work => work(session),
  });
  const submit = (screeningAnswers = [{ questionId: question.questionId, answer: false }]) =>
    service.submit(userId, { jobId: expected.jobId, processingConsent: true, cvDocumentId, screeningAnswers }, new Date());
  return { ...readers, submit, insert, findActiveOwned, createForApplication, candidateId };
}

test('transactional service persists the exact snapshot ID and numeric version using the original session', async () => {
  const { submit, insert } = submission();
  await submit();
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({
    ...expected, jobRequisitionVersion: 17, screeningAnswers: [{ questionId: 'available', answer: false }],
  }), session);
});

test('required DEV-11 screening questions cannot be skipped', async () => {
  const { submit, findActiveOwned, insert } = submission();
  await expect(submit([])).rejects.toMatchObject({ name: 'ZodError' });
  expect(findActiveOwned).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});

test('BR-006 rejects the duplicate before version lookup or either write', async () => {
  const { submit, findActiveOwned, candidateId, findByIdAndTenant, createForApplication, insert } = submission();
  findActiveOwned.mockResolvedValue({
    candidateId, jobId: expected.jobId, applicationId: 'existing', active: true, terminal: false,
  });
  await expect(submit()).rejects.toMatchObject({ code: 'ACTIVE_APPLICATION_EXISTS' });
  expect(findByIdAndTenant).not.toHaveBeenCalled();
  expect(createForApplication).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});

test.each(['job', 'snapshot', 'recheck'])('propagates %s dependency failure before either write', async source => {
  const { submit, findPublishedPublicById, findByIdAndTenant, createForApplication, insert } = submission();
  const failure = new Error('read failed');
  if (source === 'snapshot') findByIdAndTenant.mockRejectedValue(failure);
  else {
    if (source === 'recheck') findPublishedPublicById.mockResolvedValueOnce(published);
    findPublishedPublicById.mockRejectedValueOnce(failure);
  }
  await expect(submit()).rejects.toBe(failure);
  expect(createForApplication).not.toHaveBeenCalled();
  expect(insert).not.toHaveBeenCalled();
});
