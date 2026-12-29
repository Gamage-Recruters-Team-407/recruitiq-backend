import { expect, test } from 'vitest';
import {
  canSubmitApplication,
  canWithdrawApplication,
} from '../../src/modules/applications/applications.service';

const submission = { candidateId: 'A', jobId: 'B', processingConsent: true } as const;
const withdrawal = { candidateId: 'A', applicationId: 'C' };
const now = new Date('2030-06-01T12:00:00Z');
const job = { jobId: 'B', published: true, open: true };
const application = { ...withdrawal, jobId: 'B', active: true, terminal: false };

test('accepts an open published job with no configured deadline', () => {
  expect(canSubmitApplication(submission, job, [], now)).toBe(true);
});

test.each([{ published: false }, { open: false }, { jobId: 'other' }])(
  'rejects an ineligible or mismatched job %o',
  (change) => {
    expect(canSubmitApplication(submission, { ...job, ...change }, [], now)).toBe(false);
  }
);

test.each([
  { offset: 1, allowed: true },
  { offset: 0, allowed: false },
  { offset: -1, allowed: false },
])('checks deadline at now + $offset ms', ({ offset, allowed }) => {
  const closesAt = new Date(now.getTime() + offset);
  expect(canSubmitApplication(submission, { ...job, closesAt }, [], now)).toBe(allowed);
});

test('rejects an active duplicate even when terminal history comes first', () => {
  const history = [{ ...application, applicationId: 'old', terminal: true, active: false }, application];
  expect(canSubmitApplication(submission, job, history, now)).toBe(false);
});

test.each([
  { candidateId: 'other' },
  { jobId: 'other' },
  { active: false, terminal: true },
  { terminal: true },
  { active: false },
])('does not count %o as an active duplicate', (change) => {
  expect(canSubmitApplication(submission, job, [{ ...application, ...change }], now)).toBe(true);
});

test('allows the owner to withdraw an active application', () => {
  expect(canWithdrawApplication(withdrawal, application)).toBe(true);
});

test.each([
  { candidateId: 'other' },
  { applicationId: 'other' },
  { active: false },
  { terminal: true },
  { active: false, terminal: true },
])('rejects withdrawal for %o', (change) => {
  expect(canWithdrawApplication(withdrawal, { ...application, ...change })).toBe(false);
});

test('business checks leave inputs unchanged', () => {
  const history = [application];
  const inputs = { submission, withdrawal, job, history, now };
  const original = structuredClone(inputs);
  canSubmitApplication(submission, job, history, now);
  canWithdrawApplication(withdrawal, application);
  expect(inputs).toEqual(original);
});
