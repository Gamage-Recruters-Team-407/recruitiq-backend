import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../src/middlewares/error.middleware';
import { createApplicationsRouter } from '../../src/modules/applications/applications.routes';
import type { ApplicationSubmissionPort } from '../../src/modules/applications/applications.controller';
import { documentSubmissionSchema } from '../../src/modules/applications/applications.validation';
import { AppError } from '../../src/utils/errors';

const SECRET = 'unit-test-only-dev13-http';
const USER_ID = '507f1f77bcf86cd799439011';
const JOB_ID = '507f1f77bcf86cd799439012';
const CV_ID = '507f1f77bcf86cd799439013';
const APP_ID = '507f1f77bcf86cd799439014';
const REF = 'APP-2026-010245';
const NOW = new Date('2026-12-31T06:00:00.000Z');
const payload = {
  jobId: JOB_ID,
  cvDocumentId: CV_ID,
  processingConsent: true,
  coverNote: '  Interested in this role.  ',
  screeningAnswers: [{ questionId: 'q1', answer: false }],
};

function token(role = 'JOB_SEEKER', sub: unknown = USER_ID) {
  // Supports intentionally malformed claims for defensive validation tests.
  return jwt.sign({ sub, email: 'candidate@example.test', role }, SECRET, { expiresIn: '1h' });
}

function setup() {
  const submit = vi.fn<ApplicationSubmissionPort['submit']>()
    .mockResolvedValue({ applicationId: APP_ID, applicationReference: REF });
  const app = express();
  app.use(express.json());
  app.use('/api/applications', createApplicationsRouter({ submit }, () => new Date(NOW)));
  app.use(errorHandler);

  function post(body: unknown, authorization = token()) {
    return request(app).post('/api/applications')
      .set('Authorization', 'Bearer ' + authorization).send(body as Record<string, unknown>);
  }

  return { app, post, submit };
}

beforeEach(() => { vi.stubEnv('JWT_SECRET', SECRET); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('DEV-13 application submission HTTP boundary', () => {
  it('returns 201 and only the confirmed receipt, using the authenticated subject and server time', async () => {
    const { post, submit } = setup();
    const extendedReceipt = {
      applicationId: APP_ID,
      applicationReference: REF,
      cvSnapshotId: 'private',
      storageKey: 'private',
      tenantId: 'private',
    };
    submit.mockResolvedValueOnce(extendedReceipt);
    const response = await post(payload);
    expect(response.status).toBe(201);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ data: { applicationId: APP_ID, applicationReference: REF } });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(USER_ID, {
      ...payload,
      coverNote: 'Interested in this role.',
    }, NOW);
  });

  it('accepts omitted optional cover note and answers', async () => {
    const { post, submit } = setup();
    const body = { jobId: JOB_ID, cvDocumentId: CV_ID, processingConsent: true };
    expect((await post(body)).status).toBe(201);
    expect(submit).toHaveBeenCalledWith(USER_ID, body, NOW);
  });

  it('requires a bearer token', async () => {
    const { app, submit } = setup();
    const response = await request(app).post('/api/applications').send(payload);
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('UNAUTHORIZED');
    expect(submit).not.toHaveBeenCalled();
  });

  it('rejects invalid JWTs', async () => {
    const { post, submit } = setup();
    const response = await post(payload, 'invalid-token');
    expect(response.status).toBe(401);
    expect(response.body.code).toBe('INVALID_TOKEN');
    expect(submit).not.toHaveBeenCalled();
  });

  it('rejects expired JWTs', async () => {
    const { post, submit } = setup();
    const expired = jwt.sign({ sub: USER_ID, role: 'JOB_SEEKER', email: 'candidate@example.test' },
      SECRET, { expiresIn: -1 });
    expect((await post(payload, expired)).status).toBe(401);
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(['ADMIN', 'HR_MANAGER', 'HIRING_MANAGER', 'INTERVIEWER', 'SUPER_ADMIN'])(
    'forbids the %s role', async (role) => {
      const { post, submit } = setup();
      const response = await post(payload, token(role));
      expect(response.status).toBe(403);
      expect(response.body.code).toBe('FORBIDDEN');
      expect(submit).not.toHaveBeenCalled();
    },
  );

  it.each(['', '   ', 123])('rejects a malformed authenticated subject (%s)', async (sub) => {
    const { post, submit } = setup();
    // jsonwebtoken allows payload claims when no subject option is supplied.
    const response = await post(payload, token('JOB_SEEKER', sub));
    expect(response.status).toBe(401);
    expect(submit).not.toHaveBeenCalled();
  });

  const forbiddenFields = [
    'candidateId', 'userId', 'cvSnapshotId', 'tenantId', 'currentStage', 'isLocked',
    'jobRequirementVersionId', 'applicationReference', 'applicationId', 'submittedAt',
  ];
  it.each(forbiddenFields)('rejects client-provided %s', async (field) => {
    const { post, submit } = setup();
    const response = await post({ ...payload, [field]: 'spoofed' });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([
    { ...payload, jobId: '' },
    { ...payload, cvDocumentId: 'invalid' },
    { ...payload, processingConsent: false },
    { ...payload, processingConsent: undefined },
    { ...payload, screeningAnswers: [{ questionId: 'q1', answer: 5 }] },
    { ...payload, screeningAnswers: [{ questionId: 'q1', answer: '   ' }] },
    { ...payload, screeningAnswers: [
      { questionId: 'q1', answer: false }, { questionId: 'q1', answer: true },
    ] },
    { ...payload, coverNote: 42 },
  ])('rejects invalid body %#', async (body) => {
    const { post, submit } = setup();
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(submit).not.toHaveBeenCalled();
  });

  it('maps service-side screening validation errors to a safe HTTP 400', async () => {
    const { post, submit } = setup();
    submit.mockImplementationOnce(async () => {
      documentSubmissionSchema.parse({ ...payload, processingConsent: false });
      return { applicationId: APP_ID, applicationReference: REF };
    });
    const response = await post(payload);
    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      message: 'Invalid application submission',
      code: 'VALIDATION_ERROR',
    });
  });

  it.each([
    [403, 'CANDIDATE_REQUIRED'],
    [403, 'SNAPSHOT_UNAVAILABLE'],
    [409, 'ACTIVE_APPLICATION_EXISTS'],
    [409, 'JOB_UNAVAILABLE'],
    [409, 'VERSION_UNAVAILABLE'],
    [503, 'SUBMISSION_UNAVAILABLE'],
  ] as const)('preserves service AppError status %s and code %s', async (status, code) => {
    const { post, submit } = setup();
    submit.mockRejectedValueOnce(new AppError('Application rejected', status, code));
    const response = await post(payload);
    expect(response.status).toBe(status);
    expect(response.body).toEqual({ message: 'Application rejected', code });
    expect(response.body.data).toBeUndefined();
  });

  it.each([
    { applicationId: '', applicationReference: REF },
    { applicationId: 'invalid', applicationReference: REF },
    { applicationId: APP_ID, applicationReference: '' },
    { applicationId: APP_ID, applicationReference: '   ' },
  ])('rejects invalid receipts %#', async (receipt) => {
    const { post, submit } = setup();
    submit.mockResolvedValueOnce(receipt);
    const response = await post(payload);
    expect(response.status).toBe(503);
    expect(response.body.code).toBe('SUBMISSION_UNAVAILABLE');
    expect(response.body.data).toBeUndefined();
  });

  it('returns a safe 500 and never confuses raw duplicate errors with account or application conflicts', async () => {
    const { post, submit } = setup();
    submit.mockRejectedValueOnce(Object.assign(new Error('private database details'), { code: 11000 }));
    const response = await post(payload);
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      message: 'Application submission failed',
      code: 'INTERNAL_SERVER_ERROR',
    });
  });
});
