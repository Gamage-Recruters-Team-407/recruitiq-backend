import { Types } from 'mongoose';
import { AppError } from '../../utils/errors';
import type { SubmissionDependencies, TransactionalDependencies } from './applications.ports';
import type { SubmitApplicationInput } from './applications.types';
import { activeConflict } from './applications.repository';
import { canSubmitApplication } from './applications.service';
import { documentSubmissionSchema, submissionRequestSchema, validateScreeningAnswers } from './applications.validation';

function unavailable(): never {
  throw new AppError('Application submission unavailable', 503, 'SUBMISSION_UNAVAILABLE');
}

async function prepare(
  { identity, jobs }: Pick<SubmissionDependencies, 'identity' | 'jobs'>,
  userId: string, payload: Omit<SubmitApplicationInput, 'candidateId'>, submittedAt: Date,
) {
  const candidateId = await identity.resolveCandidateId(userId);
  if (!candidateId?.trim()) {
    throw new AppError('Candidate identity required', 403, 'CANDIDATE_REQUIRED');
  }
  const input = { ...payload, candidateId };
  const job = await jobs.findPublishedJob(input.jobId);
  if (!job || !canSubmitApplication(input, job, [], submittedAt)) {
    throw new AppError('Job is unavailable for applications', 409, 'JOB_UNAVAILABLE');
  }
  const screeningAnswers = validateScreeningAnswers(job.screeningQuestions ?? [], input.screeningAnswers);
  const { jobId, tenantId, jobRequirementVersionId } = job;
  if (!tenantId?.trim() || !jobRequirementVersionId?.trim()) unavailable();
  return { input, job, screeningAnswers, candidateId, jobId, tenantId, jobRequirementVersionId };
}

export class ApplicationSubmissionService {
  constructor(private readonly deps: SubmissionDependencies) {}

  async submit(authenticatedUserId: string, request: unknown, now: Date) {
    if (!authenticatedUserId?.trim()) {
      throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    }
    if (!Number.isFinite(now.getTime())) unavailable();
    const submittedAt = new Date(now);
    const { identity, jobs, snapshots, versions, applications, lifecycle } = this.deps;
    if (!identity?.resolveCandidateId || !jobs?.findPublishedJob || !snapshots?.resolveOwnedSnapshot ||
        !versions?.resolveExactVersion || !applications?.findActive || !applications.createAtomic ||
        !lifecycle?.initialize) unavailable();

    const { cvSnapshotId, ...payload } = submissionRequestSchema.parse(request);
    const { input, job, screeningAnswers, candidateId, jobId, tenantId, jobRequirementVersionId } =
      await prepare(this.deps, authenticatedUserId, payload, submittedAt);

    const existing = await applications.findActive(candidateId, jobId);
    if (existing === undefined) unavailable();
    if (existing && !canSubmitApplication(input, job, [existing], submittedAt)) throw activeConflict();

    const snapshot = await snapshots.resolveOwnedSnapshot(candidateId, cvSnapshotId);
    if (!snapshot || snapshot.candidateId !== candidateId || snapshot.cvSnapshotId !== cvSnapshotId) {
      throw new AppError('CV snapshot unavailable', 403, 'SNAPSHOT_UNAVAILABLE');
    }
    const version = await versions.resolveExactVersion({ jobId, tenantId, jobRequirementVersionId });
    if (!version || version.jobId !== jobId || version.tenantId !== tenantId ||
        version.jobRequirementVersionId !== jobRequirementVersionId) {
      throw new AppError('Exact requirement version unavailable', 409, 'VERSION_UNAVAILABLE');
    }

    const initial = await lifecycle.initialize(job);
    if (!initial?.status?.trim() || initial.active !== true || initial.terminal !== false) unavailable();

    const result = await applications.createAtomic({
      ...input, tenantId, jobRequirementVersionId, cvSnapshotId, screeningAnswers,
      submittedAt, consentedAt: new Date(submittedAt), lifecycle: initial,
    });
    if (result?.outcome === 'duplicate') throw activeConflict();
    if (result?.outcome !== 'created' || !result.applicationId?.trim()) unavailable();
    return { applicationId: result.applicationId };
  }
}

// The B2A snapshot-ID service above remains for its original isolated callers only.
export class TransactionalSubmissionService {
  constructor(private readonly deps: TransactionalDependencies) {}

  async submit(userId: string, request: unknown, now: Date) {
    if (!userId?.trim()) throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
    if (!Number.isFinite(now.getTime())) unavailable();
    const submittedAt = new Date(now);
    const { cvDocumentId, ...payload } = documentSubmissionSchema.parse(request);
    const { input, job, screeningAnswers, candidateId, jobId, tenantId, jobRequirementVersionId } =
      await prepare(this.deps, userId, payload, submittedAt);
    const { versions, applications, snapshots } = this.deps;
    const applicationId = new Types.ObjectId().toHexString();
    const applicationReference = this.deps.nextReference().trim();
    if (!applicationReference) unavailable();

    // Stable IDs across driver retries. Throwing inside the callback aborts both writes.
    const committedId = await this.deps.transaction(async (session) => {
      if (!session?.inTransaction()) unavailable();
      const existing = await applications.findActiveOwned({ userId, candidateId }, jobId, session);
      if (existing === undefined) unavailable();
      if (existing && !canSubmitApplication(input, job, [existing], submittedAt)) throw activeConflict();

      const exact = await versions.findExact({ tenantId, jobId, jobRequirementVersionId }, session);
      if (!exact || exact.tenantId !== tenantId || exact.jobId !== jobId ||
          exact.jobRequirementVersionId !== jobRequirementVersionId ||
          !Number.isSafeInteger(exact.version) || exact.version < 1) {
        throw new AppError('Exact requirement version unavailable', 409, 'VERSION_UNAVAILABLE');
      }
      const snapshot = await snapshots.createForApplication({
        cvDocumentId, userId, candidateId, applicationId, session,
      });
      if (!snapshot || snapshot.userId !== userId || snapshot.candidateId !== candidateId ||
          snapshot.cvDocumentId !== cvDocumentId || !Types.ObjectId.isValid(snapshot.cvSnapshotId)) {
        throw new AppError('CV snapshot unavailable', 403, 'SNAPSHOT_UNAVAILABLE');
      }
      const insertedId = await applications.insert({
        ...input, userId, applicationId, applicationReference, tenantId, screeningAnswers,
        jobRequirementVersionId, jobRequisitionVersion: exact.version,
        cvDocumentId, cvSnapshotId: snapshot.cvSnapshotId, submittedAt, consentedAt: new Date(submittedAt),
      }, session);
      if (insertedId !== applicationId) unavailable();
      return applicationId;
    });
    if (committedId !== applicationId) unavailable();
    return { applicationId, applicationReference };
  }
}
