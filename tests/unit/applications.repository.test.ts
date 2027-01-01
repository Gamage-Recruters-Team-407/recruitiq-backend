import { afterEach, expect, test, vi } from 'vitest';
import { Types, type ClientSession } from 'mongoose';
import { ACTIVE_STAGES, JobApplicationModel } from '../../src/modules/applications/applications.model';
import { MongoApplicationRepository } from '../../src/modules/applications/applications.repository';
import type { NewApplication } from '../../src/modules/applications/applications.ports';

const id = () => new Types.ObjectId().toHexString();
const owner = { userId: id(), candidateId: id() };
const session = { inTransaction: () => true } as ClientSession;
const repo = new MongoApplicationRepository();
const input: NewApplication = {
  ...owner, applicationId: id(), applicationReference: 'test', tenantId: 'tenant', jobId: id(),
  jobRequirementVersionId: id(), jobRequisitionVersion: 3, cvDocumentId: id(), cvSnapshotId: id(),
  processingConsent: true, submittedAt: new Date(), consentedAt: new Date(),
};
function query(result: unknown) {
  return {
    lean: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), exec: vi.fn().mockResolvedValue(result),
  };
}
afterEach(() => { vi.restoreAllMocks(); });

test('all lookups scope both user and profile, even when looking up a reference', async () => {
  const find = vi.spyOn(JobApplicationModel, 'findOne').mockReturnValue(query(null) as never);
  await repo.findById(owner, input.applicationId, session);
  await repo.findByReference(owner, 'test', session);
  await repo.findActiveOwned(owner, input.jobId, session);
  expect(find.mock.calls).toEqual([
    [{ ...owner, _id: input.applicationId }, null, { session }],
    [{ ...owner, applicationReference: 'test' }, null, { session }],
    [{ ...owner, jobId: input.jobId, currentStage: { $in: ACTIVE_STAGES } }, '_id', { session }],
  ]);
  expect(() => repo.findById({ ...owner, candidateId: '' }, input.applicationId)).toThrow();
  expect(find).toHaveBeenCalledTimes(3);
});

test('owned pagination uses stable ordering and bounded pages', async () => {
  const chain = query([]);
  const find = vi.spyOn(JobApplicationModel, 'find').mockReturnValue(chain as never);
  await repo.listOwned(owner, 3, 15, session);
  expect(find).toHaveBeenCalledWith(owner, null, { session });
  expect(chain.sort).toHaveBeenCalledWith({ submittedAt: -1, _id: -1 });
  expect(chain.skip).toHaveBeenCalledWith(30);
  expect(chain.limit).toHaveBeenCalledWith(15);
  for (const [page, size] of [[0, 1], [1, 0], [1.5, 2], [1, 101]]) {
    expect(() => repo.listOwned(owner, page, size)).toThrow();
  }
  expect(find).toHaveBeenCalledTimes(1);
});

test('withdrawal atomically checks owner, active stage, lock and version; stale match returns null', async () => {
  const update = vi.spyOn(JobApplicationModel, 'findOneAndUpdate').mockReturnValue(query(null) as never);
  const at = new Date();
  expect(await repo.withdrawOwned(owner, input.applicationId, 3, at, session, ' changed ')).toBeNull();
  expect(update).toHaveBeenCalledExactlyOnceWith({
    ...owner, _id: input.applicationId, version: 3, isLocked: false, currentStage: { $in: ACTIVE_STAGES },
  }, {
    $set: { currentStage: 'WITHDRAWN', isLocked: true, withdrawnAt: at, stageEnteredAt: at,
      withdrawalReason: 'changed' },
    $unset: { currentStageId: 1 }, $inc: { version: 1 },
  }, { session, returnDocument: 'after', runValidators: true });
});

test('writes cannot run outside transactions', async () => {
  const idle = { inTransaction: () => false } as ClientSession;
  await expect(repo.insert(input, idle)).rejects.toThrow(/transaction/);
  expect(() => repo.withdrawOwned(owner, input.applicationId, 1, new Date(), idle)).toThrow(/transaction/);
});

test('insert pins APPLIED, uses the supplied ID and session, and verifies the receipt', async () => {
  const create = vi.spyOn(JobApplicationModel, 'create')
    .mockResolvedValueOnce([{ _id: input.applicationId }] as never).mockResolvedValueOnce([] as never);
  expect(await repo.insert(input, session)).toBe(input.applicationId);
  expect(create).toHaveBeenCalledWith([expect.objectContaining({
    ...owner, _id: input.applicationId, currentStage: 'APPLIED', stageEnteredAt: input.submittedAt,
    jobRequisitionVersion: 3, cvSnapshotId: input.cvSnapshotId,
  })], { session });
  await expect(repo.insert(input, session)).rejects.toThrow(/receipt/);
});

test.each([
  [{ candidateId: 1, jobId: 1 }, 'ACTIVE_APPLICATION_EXISTS'],
  [{ applicationReference: 1 }, 'APPLICATION_REFERENCE_EXISTS'],
] as const)('translates duplicate key %o', async (keyPattern, code) => {
  vi.spyOn(JobApplicationModel, 'create').mockRejectedValue({ code: 11000, keyPattern });
  await expect(repo.insert(input, session)).rejects.toMatchObject({ statusCode: 409, code });
});

test('unrelated database errors propagate', async () => {
  const error = { code: 11000, keyPattern: { _id: 1 } };
  vi.spyOn(JobApplicationModel, 'create').mockRejectedValue(error);
  await expect(repo.insert(input, session)).rejects.toBe(error);
});
