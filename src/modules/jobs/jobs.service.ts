// DEV-11 | jobs | service
// DEV-11 | jobs | service
import {
  JobsRepository,
  JobRequisitionVersionRepository,
  JobTemplateRepository,
} from './jobs.repository';
import {
  CreateJobInput,
  CreateJobTemplateInput,
  HiringTeamMember,
  JobStatus,
  ListJobsFilter,
  UpdateJobInput,
} from './jobs.types';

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
  constructor(
    private readonly repo = new JobsRepository(),
    private readonly versionRepo = new JobRequisitionVersionRepository(),
    private readonly templateRepo = new JobTemplateRepository()
  ) {}

  async create(tenantId: string, userId: string, input: CreateJobInput) {
    const created = await this.repo.create(tenantId, userId, input);
    await this.versionRepo.createSnapshot(created, userId);
    return created;
  }

  async listByTenant(tenantId: string, filter: ListJobsFilter) {
    return this.repo.findAllByTenant(tenantId, filter);
  }

  async listPublishedPublic(filter: Omit<ListJobsFilter, 'status'>) {
    return this.repo.findPublishedPublic(filter);
  }

  async getPublishedPublicById(id: string) {
    const job = await this.repo.findPublishedPublicById(id);
    if (!job) {
      throw new JobServiceError('Published job not found', 404, 'JOB_NOT_FOUND');
    }
    return job;
  }

  async listVersions(id: string, tenantId: string) {
    const existing = await this.repo.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new JobServiceError('Job not found', 404, 'JOB_NOT_FOUND');
    }
    return this.versionRepo.findByJobId(id, tenantId);
  }

  async update(id: string, tenantId: string, input: UpdateJobInput, userId = 'system') {
    const existing = await this.repo.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new JobServiceError('Job not found', 404, 'JOB_NOT_FOUND');
    }
    if (existing.status === 'CLOSED') {
      throw new JobServiceError('Cannot edit a closed job', 409, 'JOB_CLOSED');
    }

    await this.versionRepo.createSnapshot(existing, userId);
    return this.repo.updateByIdAndTenant(id, tenantId, input);
  }

  async assignHiringTeam(id: string, tenantId: string, members: HiringTeamMember[]) {
    const existing = await this.repo.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new JobServiceError('Job not found', 404, 'JOB_NOT_FOUND');
    }
    return this.repo.setHiringTeam(id, tenantId, members);
  }

  async createTemplate(tenantId: string, userId: string, input: CreateJobTemplateInput) {
    return this.templateRepo.create(tenantId, userId, input);
  }

  async listTemplates(tenantId: string) {
    return this.templateRepo.findAllByTenant(tenantId);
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
