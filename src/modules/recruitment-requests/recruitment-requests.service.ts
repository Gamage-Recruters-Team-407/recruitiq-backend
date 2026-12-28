// DEV-11 | recruitment-requests | service
import { RecruitmentRequestsRepository } from './recruitment-requests.repository';
import {
  CreateRecruitmentRequestInput,
  ListRecruitmentRequestsFilter,
  RecruitmentRequestStatus,
  UpdateRecruitmentRequestStatusInput,
} from './recruitment-requests.types';

export class ServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string
  ) {
    super(message);
  }
}

const ALLOWED_TRANSITIONS: Record<RecruitmentRequestStatus, RecruitmentRequestStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['NEEDS_CLARIFICATION', 'APPROVED', 'REJECTED'],
  NEEDS_CLARIFICATION: ['SUBMITTED', 'APPROVED', 'REJECTED'],
  APPROVED: ['CONVERTED'],
  REJECTED: [],
  CONVERTED: [],
};

export class RecruitmentRequestsService {
  constructor(private readonly repo = new RecruitmentRequestsRepository()) {}

  async create(tenantId: string, userId: string, input: CreateRecruitmentRequestInput) {
    return this.repo.create(tenantId, userId, input);
  }

  async list(tenantId: string, filter: ListRecruitmentRequestsFilter) {
    return this.repo.findAllByTenant(tenantId, filter);
  }

  async updateStatus(
    id: string,
    tenantId: string,
    input: UpdateRecruitmentRequestStatusInput
  ) {
    const existing = await this.repo.findByIdAndTenant(id, tenantId);
    if (!existing) {
      throw new ServiceError('Recruitment request not found', 404, 'NOT_FOUND');
    }

    const allowed = ALLOWED_TRANSITIONS[existing.status] || [];
    if (existing.status !== input.status && !allowed.includes(input.status)) {
      throw new ServiceError(
        `Cannot transition status from ${existing.status} to ${input.status}`,
        409,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const updated = await this.repo.updateStatus(id, tenantId, input.status, input.note);
    if (!updated) {
      throw new ServiceError('Failed to update recruitment request status', 500, 'UPDATE_FAILED');
    }
    return updated;
  }
}