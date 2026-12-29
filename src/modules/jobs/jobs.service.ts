// DEV-11 | jobs | service
import { JobsRepository } from './jobs.repository';
import { CreateJobInput, JobStatus, ListJobsFilter } from './jobs.types';

export class JobServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
  }
}

export class JobsService {
  constructor(private readonly repo = new JobsRepository()) {}

  async create(tenantId: string, userId: string, input: CreateJobInput) {
    return this.repo.create(tenantId, userId, input);
  }

  async listByTenant(tenantId: string, filter: ListJobsFilter) {
    return this.repo.findAllByTenant(tenantId, filter);
  }

  async listPublishedPublic(filter: Omit<ListJobsFilter, 'status'>) {
    return this.repo.findPublishedPublic(filter);
  }

  private async transition(
    id: string,
    tenantId: string,
    allowedFrom: JobStatus[],
    target: JobStatus,
    extra: { publishedAt?: Date; closedAt?: Date } = {}
  ) {
    const existing = await this.repo.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new JobServiceError('Job not found', 404, 'JOB_NOT_FOUND');
    }

    if (!allowedFrom.includes(existing.status)) {
      throw new JobServiceError(
        `Cannot move job from ${existing.status} to ${target}`,
        409,
        'INVALID_JOB_STATUS_TRANSITION'
      );
    }

    return this.repo.updateStatus(id, tenantId, target, extra);
  }

  approve(id: string, tenantId: string) {
    return this.transition(id, tenantId, ['DRAFT', 'PENDING_APPROVAL'], 'APPROVED');
  }

  publish(id: string, tenantId: string) {
    return this.transition(id, tenantId, ['APPROVED'], 'PUBLISHED', {
      publishedAt: new Date(),
    });
  }

  close(id: string, tenantId: string) {
    return this.transition(id, tenantId, ['APPROVED', 'PUBLISHED'], 'CLOSED', {
      closedAt: new Date(),
    });
  }
}
