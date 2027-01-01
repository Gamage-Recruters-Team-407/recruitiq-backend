import { expect, test, vi } from 'vitest';
import { Types, type ClientSession, type Connection } from 'mongoose';
import { ZodError } from 'zod';
import { AppError } from '../../src/utils/errors';
import { ACTIVE_INDEX } from '../../src/modules/applications/applications.model';
import { applicationTransaction } from '../../src/modules/applications/applications.repository';
import { TransactionalSubmissionService } from '../../src/modules/applications/applications.submission';
import type { TransactionalDependencies } from '../../src/modules/applications/applications.ports';
import { Dev08SnapshotCreator } from '../../src/modules/applications/applications.snapshots';
import type { cvSnapshotService } from '../../src/modules/cv-management/cv-management.snapshot.service';

vi.mock('../../src/modules/cv-management/cv-management.snapshot.service', () => ({
  cvSnapshotService: {},
}));

const id = () => new Types.ObjectId().toHexString();
const userId = id();
const candidateId = id();
const cvSnapshotId = id();
const request = { cvDocumentId: id(), jobId: id(), processingConsent: true };
const version = { jobRequirementVersionId: id(), tenantId: 'tenant', jobId: request.jobId, version: 7 };
const now = new Date('2030-01-01T00:00:00Z');

function fixture(commitError?: Error) {
  const session = { inTransaction: () => true } as ClientSession;
  const staged: string[] = [];
  const committed: string[] = [];
  const transaction = vi.fn(async (work: (session: ClientSession) => Promise<string>) => {
    try {
      const result = await work(session);
      if (commitError) throw commitError;
      committed.push(...staged);
      return result;
    } finally {
      staged.length = 0;
    }
  });
  const deps: TransactionalDependencies = {
    identity: { resolveCandidateId: vi.fn(async () => candidateId) },
    jobs: { findPublishedJob: async () => ({ ...version, version: 99, published: true, open: true }) },
    versions: { findExact: vi.fn(async () => version) },
    snapshots: {
      createForApplication: vi.fn(async () => {
        staged.push('snapshot');
        return { userId, candidateId, cvSnapshotId, cvDocumentId: request.cvDocumentId };
      }),
    },
    applications: {
      findActiveOwned: vi.fn(async () => null),
      insert: vi.fn<TransactionalDependencies['applications']['insert']>(async (input) => {
        staged.push('application');
        return input.applicationId;
      }),
    },
    nextReference: () => 'TEST-1',
    transaction: applicationTransaction({ transaction } as unknown as Connection),
  };
  const service = new TransactionalSubmissionService(deps);
  return { deps, session, transaction, committed, submit: (payload: unknown = request) =>
    service.submit(userId, payload, now) };
}

test('one session creates the owned snapshot and application using the exact snapshot version', async () => {
  const { deps, committed, session, submit, transaction } = fixture();
  const result = await submit();
  expect(result.applicationId).toMatch(/^[a-f0-9]{24}$/);
  expect(result.applicationReference).toBe('TEST-1');
  expect(deps.identity.resolveCandidateId).toHaveBeenCalledWith(userId);
  expect(transaction).toHaveBeenCalledWith(expect.any(Function), { writeConcern: { w: 'majority' } });
  expect(deps.applications.findActiveOwned).toHaveBeenCalledWith({ userId, candidateId }, request.jobId, session);
  expect(deps.versions.findExact).toHaveBeenCalledWith({
    tenantId: version.tenantId, jobId: request.jobId, jobRequirementVersionId: version.jobRequirementVersionId,
  }, session);
  expect(deps.snapshots.createForApplication).toHaveBeenCalledWith({
    userId, candidateId, cvDocumentId: request.cvDocumentId, applicationId: result.applicationId, session,
  });
  expect(deps.applications.insert).toHaveBeenCalledWith({
    ...request, ...result, userId, candidateId, tenantId: version.tenantId, cvSnapshotId,
    jobRequirementVersionId: version.jobRequirementVersionId, jobRequisitionVersion: 7,
    submittedAt: now, consentedAt: now, screeningAnswers: [],
  }, session);
  expect(committed).toEqual(['snapshot', 'application']);
});

test.each([{ userId }, { candidateId }, { cvSnapshotId }, { cvDocumentId: 'invalid' },
  { processingConsent: false }, { screeningAnswers: [{ questionId: 'unknown', answer: false }] }])(
  'rejects untrusted input %o before transaction', async (change) => {
    const { transaction, submit } = fixture();
    await expect(submit({ ...request, ...change })).rejects.toThrow(ZodError);
    expect(transaction).not.toHaveBeenCalled();
  }
);

test.each([{ version: 0 }, { version: 1.5 }, { tenantId: 'other' }, { jobId: id() },
  { jobRequirementVersionId: id() }])('refuses mismatched provenance %o', async (change) => {
  const { deps, submit } = fixture();
  deps.versions.findExact = async () => ({ ...version, ...change });
  await expect(submit()).rejects.toMatchObject({ code: 'VERSION_UNAVAILABLE' });
  expect(deps.snapshots.createForApplication).not.toHaveBeenCalled();
});

test('precheck rejects an active application before snapshot creation', async () => {
  const { deps, submit } = fixture();
  deps.applications.findActiveOwned = async () => ({
    candidateId, jobId: request.jobId, applicationId: id(), active: true, terminal: false,
  });
  await expect(submit()).rejects.toMatchObject({ code: 'ACTIVE_APPLICATION_EXISTS' });
  expect(deps.snapshots.createForApplication).not.toHaveBeenCalled();
});

test.each(['CV_NOT_FOUND', 'CV_NOT_VERIFIED', 'CV_ARCHIVED'])('passes through DEV-08 %s', async (code) => {
  const { deps, submit, committed } = fixture();
  const error = new AppError('CV unavailable', code === 'CV_NOT_FOUND' ? 404 : 409, code);
  deps.snapshots.createForApplication = async () => { throw error; };
  await expect(submit()).rejects.toBe(error);
  expect(deps.applications.insert).not.toHaveBeenCalled();
  expect(committed).toEqual([]);
});

test.each([{ candidateId: id() }, { userId: id() }, { cvDocumentId: id() }, { cvSnapshotId: 'bad' }])(
  'rejects a substituted snapshot %o', async (change) => {
    const { deps, submit } = fixture();
    deps.snapshots.createForApplication = async () =>
      ({ userId, candidateId, cvSnapshotId, cvDocumentId: request.cvDocumentId, ...change });
    await expect(submit()).rejects.toMatchObject({ code: 'SNAPSHOT_UNAVAILABLE' });
    expect(deps.applications.insert).not.toHaveBeenCalled();
  }
);

test.each([new Error('insert failed'), new AppError('duplicate', 409, 'ACTIVE_APPLICATION_EXISTS')])(
  'mock rollback discards the staged snapshot when insert fails (%s)', async (error) => {
    const { deps, submit, committed } = fixture();
    deps.applications.insert = async () => { throw error; };
    await expect(submit()).rejects.toBe(error);
    expect(deps.snapshots.createForApplication).toHaveBeenCalledOnce();
    expect(committed).toEqual([]);
  }
);

test('incorrect insert receipt aborts instead of committing', async () => {
  const { deps, submit, committed } = fixture();
  deps.applications.insert = async () => id();
  await expect(submit()).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
  expect(committed).toEqual([]);
});

test('commit failure cannot return a successful submission', async () => {
  const { submit, committed } = fixture(new Error('commit failed'));
  await expect(submit()).rejects.toThrow('commit failed');
  expect(committed).toEqual([]);
});

test('late unique conflict from a competing insert or reopening is a 409', async () => {
  const { submit, committed } = fixture(Object.assign(new Error('index: ' + ACTIVE_INDEX), { code: 11000 }));
  await expect(submit()).rejects.toMatchObject({ statusCode: 409, code: 'ACTIVE_APPLICATION_EXISTS' });
  expect(committed).toEqual([]);
});

test('BR-006 maps a named index collision during a stage write before commit', async () => {
  const { deps, committed } = fixture();
  const conflict = Object.assign(new Error('E11000 index: ' + ACTIVE_INDEX + ' dup key'), { code: 11000 });
  await expect(deps.transaction(async () => { throw conflict; })).rejects.toMatchObject({
    statusCode: 409, code: 'ACTIVE_APPLICATION_EXISTS',
  });
  expect(committed).toEqual([]);
});

test('an unrelated duplicate in the same transaction is not a BR-006 conflict', async () => {
  const { deps } = fixture();
  const other = Object.assign(new Error('E11000 index: other_unique_key'), { code: 11000 });
  await expect(deps.transaction(async () => { throw other; })).rejects.toBe(other);
});

function snapshotFixture() {
  const flow = fixture();
  const result = {
    snapshotId: cvSnapshotId, cvDocumentId: request.cvDocumentId,
    versionName: 'Test CV', createdAt: now.toISOString(),
  };
  const create = vi.fn<typeof cvSnapshotService.createForApplication>().mockResolvedValue(result);
  flow.deps.snapshots = new Dev08SnapshotCreator({ createForApplication: create });
  return { ...flow, create, result };
}

test('DEV-08 receives only the authenticated user, selected CV, allocated ID and exact session', async () => {
  const { create, submit, deps, session, transaction } = snapshotFixture();
  const receipt = await submit();
  expect(transaction).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledExactlyOnceWith({
    userId, cvDocumentId: request.cvDocumentId, applicationId: receipt.applicationId, session,
  });
  expect(create.mock.calls[0][0].session).toBe(session);
  const [row, insertSession] = vi.mocked(deps.applications.insert).mock.calls[0];
  expect(insertSession).toBe(session);
  expect(row).toMatchObject({ ...request, ...receipt, userId, candidateId, cvSnapshotId });
});

test('transaction callback retries reuse the preallocated application ID and canonical document ID', async () => {
  const { deps, submit, create, session } = snapshotFixture();
  deps.transaction = async (work) => {
    await work(session);
    return work(session);
  };
  const receipt = await submit({ ...request, cvDocumentId: request.cvDocumentId.toUpperCase() });
  expect(create).toHaveBeenCalledTimes(2);
  for (const [input] of create.mock.calls) {
    expect(input.applicationId).toBe(receipt.applicationId);
    expect(input.cvDocumentId).toBe(request.cvDocumentId);
  }
});

test.each([null, { snapshotId: 'invalid' }, { snapshotId: 123 }, { cvDocumentId: id() },
  { cvDocumentId: undefined }])('DEV-08 malformed result %o prevents insertion', async (change) => {
  const { deps, submit, create, result } = snapshotFixture();
  create.mockResolvedValueOnce((change && { ...result, ...change }) as typeof result);
  await expect(submit()).rejects.toMatchObject({ code: 'SNAPSHOT_UNAVAILABLE', statusCode: 403 });
  expect(deps.applications.insert).not.toHaveBeenCalled();
});

test.each([
  ['CV_NOT_FOUND', 404], ['CV_NOT_VERIFIED', 409], ['CV_ARCHIVED', 409], ['SNAPSHOT_EXISTS', 409],
  ['SNAPSHOT_FILE_UNAVAILABLE', 500],
] as const)('DEV-08 %s produces a safe failure without insertion', async (code, statusCode) => {
  const { deps, submit, create, committed } = snapshotFixture();
  create.mockRejectedValueOnce(new AppError('private storage diagnostics', statusCode, code));
  await expect(submit()).rejects.toMatchObject({
    ...(statusCode === 500 ? { code: 'SUBMISSION_UNAVAILABLE', statusCode: 503 } : { code, statusCode }),
    message: expect.not.stringContaining('private'),
  });
  expect(create).toHaveBeenCalledOnce();
  expect(deps.applications.insert).not.toHaveBeenCalled();
  expect(committed).toEqual([]);
});

test.each([undefined, null, { inTransaction: () => false }])(
  'adapter rejects missing or inactive session %o before contacting DEV-08', async (session) => {
    const { deps, create } = snapshotFixture();
    await expect(deps.snapshots.createForApplication({
      userId, candidateId, applicationId: id(), cvDocumentId: request.cvDocumentId,
      session: session as ClientSession,
    })).rejects.toMatchObject({ code: 'SUBMISSION_UNAVAILABLE' });
    expect(create).not.toHaveBeenCalled();
  }
);

test('a raw DEV-08 failure reaches the transaction driver unchanged without a fallback write', async () => {
  const { create, submit, deps } = snapshotFixture();
  const failure = new Error('synthetic driver failure');
  create.mockRejectedValueOnce(failure);
  await expect(submit()).rejects.toBe(failure);
  expect(create).toHaveBeenCalledOnce();
  expect(deps.applications.insert).not.toHaveBeenCalled();
});
