// DEV-13 | read-only DEV-11 adapters. No route or database connection is created here.
import { Types, type ClientSession } from 'mongoose';
import {
  JobsRepository, JobRequisitionVersionRepository, type JobRequisitionVersionDocument,
} from '../jobs/jobs.repository';
import type {
  JobVersionReader, PublishedJobReader, RequirementVersion, RequirementVersionResolver, SubmissionJob,
} from './applications.ports';

type PublicJobs = Pick<JobsRepository, 'findPublishedPublicById'>;
type SnapshotFields = Pick<JobRequisitionVersionDocument, '_id' | 'tenantId' | 'jobId' | 'version'>;
type Versions = {
  findByIdAndTenant(id: string, tenantId: string): Promise<SnapshotFields | null>;
};

function objectId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
}

function matchesId(actual: unknown, expected: string) {
  const id = actual instanceof Types.ObjectId ? actual.toHexString() : actual;
  return objectId(id) && id.toLowerCase() === expected.toLowerCase();
}

function validTenant(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim();
}

export class Dev11PublishedJobReader implements PublishedJobReader {
  constructor(private readonly jobs: PublicJobs = new JobsRepository()) {}

  async findPublishedJob(jobId: string): Promise<(SubmissionJob & { revision: number }) | null> {
    if (!objectId(jobId)) return null;
    const job = await this.jobs.findPublishedPublicById(jobId);
    if (!job || !matchesId(job._id, jobId) || job.status !== 'PUBLISHED' || job.isPublic !== true ||
        !validTenant(job.tenantId) || !objectId(job.jobRequirementVersionId) ||
        typeof job.version !== 'number' || !Number.isSafeInteger(job.version) || job.version < 1) return null;

    const { closingDate, screeningQuestions } = job;
    if (closingDate != null && (!(closingDate instanceof Date) || !(closingDate.getTime() > Date.now()))) {
      return null;
    }
    // The public projection includes the questions, even when the list is empty.
    if (!Array.isArray(screeningQuestions)) return null;
    return {
      jobId, tenantId: job.tenantId, jobRequirementVersionId: job.jobRequirementVersionId,
      published: true, open: true, closesAt: closingDate ?? undefined,
      screeningQuestions, revision: job.version,
    };
  }
}

export class Dev11RequirementVersionResolver implements RequirementVersionResolver, JobVersionReader {
  constructor(
    private readonly versions: Versions = new JobRequisitionVersionRepository(),
    private readonly jobs = new Dev11PublishedJobReader(),
  ) {}

  async resolveExactVersion(expected: RequirementVersion) {
    const { jobId, tenantId, jobRequirementVersionId } = expected;
    if (!objectId(jobId) || !objectId(jobRequirementVersionId) || !validTenant(tenantId)) return null;

    const snapshot = await this.versions.findByIdAndTenant(jobRequirementVersionId, tenantId);
    if (!snapshot || !matchesId(snapshot._id, jobRequirementVersionId) ||
        snapshot.tenantId !== tenantId || !matchesId(snapshot.jobId, jobId) ||
        !Number.isSafeInteger(snapshot.version) || snapshot.version < 1) return null;

    // DEV-11 increments the job revision before creating and linking its snapshot.
    // Recheck the pointer and revision to reject a concurrent edit or a stale link.
    const current = await this.jobs.findPublishedJob(jobId);
    if (!current || current.tenantId !== tenantId || current.revision !== snapshot.version ||
        current.jobRequirementVersionId !== jobRequirementVersionId) return null;

    return { jobId, tenantId, jobRequirementVersionId, version: snapshot.version };
  }

  async findExact(expected: RequirementVersion, session: ClientSession) {
    if (!session.inTransaction()) throw new Error('Requirement resolution requires a transaction');
    // DEV-11 helpers execute their own reads and currently accept no ClientSession.
    // Resolve afresh on every callback attempt. Never cache or look up a latest version.
    return this.resolveExactVersion(expected);
  }
}
