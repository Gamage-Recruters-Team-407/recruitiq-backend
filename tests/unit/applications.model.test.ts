import { expect, test } from 'vitest';
import { Types } from 'mongoose';
import {
  ACTIVE_STAGES, TERMINAL_STAGES, JobApplicationModel, ACTIVE_INDEX, REFERENCE_INDEX,
} from '../../src/modules/applications/applications.model';

const id = () => new Types.ObjectId();
const valid = {
  applicationReference: 'test-ref', userId: id(), candidateId: id(), jobId: id(), tenantId: 'tenant',
  cvSnapshotId: id(), cvDocumentId: id(), jobRequirementVersionId: id(), jobRequisitionVersion: 4,
  processingConsent: true, consentedAt: new Date(), submittedAt: new Date(),
  screeningAnswers: [{ questionId: 'q', answer: false }],
};

test('canonical collection and initial pipeline state without automatic DDL', async () => {
  const doc = new JobApplicationModel(valid);
  await doc.validate();
  expect(JobApplicationModel.collection.name).toBe('job_applications');
  expect(JobApplicationModel.schema.options).toMatchObject({
    autoIndex: false, autoCreate: false, versionKey: false, timestamps: true,
  });
  expect(doc.toObject()).toMatchObject({
    currentStage: 'APPLIED', version: 1, isLocked: false, isPiiUnmasked: false,
    dispositionReasonCode: null, stageEnteredAt: expect.any(Date),
  });
});

test('only the confirmed lifecycle is accepted', async () => {
  expect(ACTIVE_STAGES).toEqual(['APPLIED', 'AI_SCREENED', 'SHORTLISTED', 'TECHNICAL_ASSESSMENT',
    'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'OFFER_EXTENDED']);
  expect(TERMINAL_STAGES).toEqual(['HIRED', 'WITHDRAWN', 'REJECTED']);
  for (const currentStage of [...ACTIVE_STAGES, 'REJECTED']) {
    await new JobApplicationModel({ ...valid, currentStage }).validate();
  }
  await expect(new JobApplicationModel({ ...valid, currentStage: 'UNKNOWN' }).validate()).rejects.toThrow();
});

test.each(['HIRED', 'WITHDRAWN'])('%s requires a lock', async (currentStage) => {
  await expect(new JobApplicationModel({ ...valid, currentStage }).validate()).rejects.toThrow(/isLocked/);
  await new JobApplicationModel({ ...valid, currentStage, isLocked: true }).validate();
});

test.each(Object.keys(valid).filter((field) => field !== 'screeningAnswers'))('requires %s', async (key) => {
  const doc = new JobApplicationModel({ ...valid, [key]: undefined });
  await expect(doc.validate()).rejects.toHaveProperty('errors.' + key);
});

test.each([{ processingConsent: false }, { processingConsent: 'true' }, { jobRequisitionVersion: 0 },
  { jobRequisitionVersion: 1.5 }, { cvSnapshotId: 'bad' }, { screeningAnswers: [{ questionId: 'q', answer: {} }] }])(
  'rejects invalid persisted values %o', async (change) => {
    await expect(new JobApplicationModel({ ...valid, ...change }).validate()).rejects.toThrow();
  }
);

test('hydrated ownership and provenance cannot be reassigned', () => {
  const doc = JobApplicationModel.hydrate(valid);
  for (const key of ['cvSnapshotId', 'cvDocumentId', 'jobRequirementVersionId', 'jobRequisitionVersion',
    'userId', 'candidateId', 'jobId', 'applicationReference']) {
    const before = doc.get(key);
    doc.set(key, key === 'jobRequisitionVersion' ? 99 : id().toString());
    expect(doc.get(key)).toEqual(before);
  }
});

test('unique active index applies again on reopening, with no terminal stages', () => {
  const indexes = JobApplicationModel.schema.indexes();
  expect(indexes).toContainEqual([{ applicationReference: 1 }, expect.objectContaining({
    unique: true, name: REFERENCE_INDEX,
  })]);
  expect(indexes).toContainEqual([{ candidateId: 1, jobId: 1 }, expect.objectContaining({
    unique: true, name: ACTIVE_INDEX, partialFilterExpression: { currentStage: { $in: [...ACTIVE_STAGES] } },
  })]);
  expect(indexes.map(([keys]) => keys)).toEqual(expect.arrayContaining([
    { userId: 1, candidateId: 1, submittedAt: -1, _id: -1 },
    { tenantId: 1, jobId: 1, currentStage: 1 },
  ]));
});
