// DEV-06 | policies | service
import { AppError } from '../../utils/errors';
import { PoliciesRepository } from './policies.repository';
import {
  CreatePolicyInput,
  IPolicy,
  ITenantPolicyConfig,
  PolicyListQuery,
  UpdatePolicyInput,
  UpsertTenantPolicyConfigInput,
} from './policies.types';

export class PoliciesService {
  constructor(private readonly repository = new PoliciesRepository()) {}

  async createPolicy(input: CreatePolicyInput): Promise<IPolicy> {
    const version = input.version || '1.0';
    const existing = await this.repository.findDuplicate(input.companyId, input.title, version);
    if (existing) {
      throw new AppError(
        `Policy "${input.title}" (v${version}) already exists for this company`,
        409,
        'POLICY_EXISTS'
      );
    }

    return this.repository.create({ ...input, version });
  }

  async listPolicies(query: PolicyListQuery): Promise<IPolicy[]> {
    return this.repository.findAll(query);
  }

  async getPolicyById(id: string): Promise<IPolicy> {
    const policy = await this.repository.findById(id);
    if (!policy) {
      throw new AppError('Policy not found', 404, 'POLICY_NOT_FOUND');
    }
    return policy;
  }

  async updatePolicy(id: string, input: UpdatePolicyInput): Promise<IPolicy> {
    const updated = await this.repository.updateById(id, input);
    if (!updated) {
      throw new AppError('Policy not found', 404, 'POLICY_NOT_FOUND');
    }
    return updated;
  }

  async deletePolicy(id: string): Promise<void> {
    const deleted = await this.repository.deleteById(id);
    if (!deleted) {
      throw new AppError('Policy not found', 404, 'POLICY_NOT_FOUND');
    }
  }

  async getTenantConfig(companyId: string): Promise<ITenantPolicyConfig> {
    const existing = await this.repository.findTenantConfig(companyId);
    if (existing) return existing;
    return this.repository.upsertTenantConfig(companyId, {});
  }

  async upsertTenantConfig(
    companyId: string,
    input: UpsertTenantPolicyConfigInput
  ): Promise<ITenantPolicyConfig> {
    return this.repository.upsertTenantConfig(companyId, input);
  }
}
