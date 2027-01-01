// DEV-11 | jobs | service
import {
  JobsRepository,
  JobRequisitionVersionRepository,
  JobTemplateRepository,
} from './jobs.repository';

import { publishNotificationEvent } from '../../events/notificationEvents';


import {
  CreateJobInput,
  CreateJobTemplateInput,
  HiringTeamMember,
  JobStatus,
  ListJobsFilter,
  PublicJobsFilter,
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

  private async syncSnapshotAndVersionId(jobId: string, tenantId: string, userId: string) {
    const current = await this.repo.findByIdAndTenant(jobId, tenantId);
    if (!current) return null;
    const snapshot = await this.versionRepo.createSnapshot(current, userId);
    const versionId = String(snapshot._id);
    await this.repo.setVersionId(jobId, tenantId, versionId);
    current.jobRequirementVersionId = versionId;
    return current;
  }

  async create(tenantId: string, userId: string, input: CreateJobInput) {
    const created = await this.repo.create(tenantId, userId, input);
    return (await this.syncSnapshotAndVersionId(String(created._id), tenantId, userId)) ?? created;
  }

  async listByTenant(tenantId: string, filter: ListJobsFilter) {
    return this.repo.findAllByTenant(tenantId, filter);
  }

  async listPublishedPublic(filter: PublicJobsFilter) {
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

    const updated = await this.repo.updateByIdAndTenant(id, tenantId, input);
    if (!updated) return null;
    return (await this.syncSnapshotAndVersionId(id, tenantId, userId)) ?? updated;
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

   async publish(id: string, tenantId: string) {
    const updated = await this.transition(id, tenantId, ['APPROVED'], 'PUBLISHED', {
      publishedAt: new Date(),
    });

    if (!updated) return updated;

    const recipientUserIds = Array.from(
      new Set(
        [
          updated.createdBy,
          ...(updated.hiringTeam ?? []).map((member) => member.userId),
        ].filter(Boolean)
      )
    );

    await Promise.allSettled(
      recipientUserIds.map((recipientId) =>
        publishNotificationEvent({
          eventType: 'JOB_PUBLISHED',
          recipientId,
          companyId: tenantId,
          templateVariables: {
            job_title: updated.title,
          },
          relatedEntityType: 'JOB',
          relatedEntityId: String(updated._id),
          deepLink: `/jobs/${updated._id}`,
          idempotencyKey: `JOB_PUBLISHED:${updated._id}:${recipientId}`,
        })
      )
    );

    return updated;
  }

  close(id: string, tenantId: string) {
    return this.transition(id, tenantId, ['APPROVED', 'PUBLISHED'], 'CLOSED', {
      closedAt: new Date(),
    });
  }
}
