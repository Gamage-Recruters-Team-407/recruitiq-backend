import { expect, test } from 'vitest';
import {
  submitApplicationSchema,
  withdrawApplicationSchema,
} from '../../src/modules/applications/applications.validation';

const submission = { candidateId: 'candidate-A', jobId: 'job/B', processingConsent: true };
const withdrawal = { candidateId: 'candidate-A', applicationId: 'application-C' };

test('accepts submission without a cover note', () => {
  expect(submitApplicationSchema.parse(submission)).toEqual(submission);
});

test('accepts withdrawal without a reason', () => {
  expect(withdrawApplicationSchema.parse(withdrawal)).toEqual(withdrawal);
});

test.each([undefined, '', '   '])('rejects missing or blank identifiers (%s)', (value) => {
  for (const key of ['candidateId', 'jobId']) {
    expect(submitApplicationSchema.safeParse({ ...submission, [key]: value }).success).toBe(false);
  }
  for (const key of ['candidateId', 'applicationId']) {
    expect(withdrawApplicationSchema.safeParse({ ...withdrawal, [key]: value }).success).toBe(false);
  }
});

test.each([undefined, false, 'true'])('rejects consent value %s', (processingConsent) => {
  expect(submitApplicationSchema.safeParse({ ...submission, processingConsent }).success).toBe(false);
});

test('normalizes IDs and optional text without changing either input', () => {
  const submit = { ...submission, jobId: ' job/B ', coverNote: ' Hello ' };
  const withdraw = { ...withdrawal, reason: ' Changed plans ' };
  const original = structuredClone([submit, withdraw]);

  expect(submitApplicationSchema.parse(submit)).toEqual({ ...submission, coverNote: 'Hello' });
  expect(withdrawApplicationSchema.parse(withdraw)).toEqual({ ...withdrawal, reason: 'Changed plans' });
  expect([submit, withdraw]).toEqual(original);
});
