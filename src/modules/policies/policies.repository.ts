// DEV-06 | policies | repository
import mongoose, { Document, Schema } from 'mongoose';
import {
  CandidateSkillGapVisibility,
  CreatePolicyInput,
  EvaluationWeights,
  IPolicy,
  ITenantPolicyConfig,
  PolicyCategory,
  PolicyListQuery,
  UpdatePolicyInput,
  UpsertTenantPolicyConfigInput,
} from './policies.types';

interface PolicyDocument extends Document {
  companyId: string;
  title: string;
  category: PolicyCategory;
  content: string;
  version: string;
  isActive: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const policySchema = new Schema<PolicyDocument>(
  {
    companyId: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    category: {
      type: String,
      enum: ['RECRUITMENT', 'PRIVACY', 'AI_USAGE', 'DATA_RETENTION', 'COMPLIANCE'],
      required: true,
    },
    content: { type: String, required: true, trim: true },
    version: { type: String, default: '1.0', trim: true },
    isActive: { type: Boolean, default: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

policySchema.index({ companyId: 1, title: 1, version: 1 }, { unique: true });

export const PolicyModel =
  mongoose.models.Policy || mongoose.model<PolicyDocument>('Policy', policySchema);

interface TenantPolicyConfigDocument extends Document {
  companyId: string;
  blindScreeningEnabled: boolean;
  blindUnmaskStage: string;
  candidateSkillGapVisibility: CandidateSkillGapVisibility;
  retentionWindowMonths: number;
  defaultEvaluationWeights: EvaluationWeights;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const tenantPolicyConfigSchema = new Schema<TenantPolicyConfigDocument>(
  {
    companyId: { type: String, required: true, unique: true, index: true },
    blindScreeningEnabled: { type: Boolean, default: false },
    blindUnmaskStage: { type: String, default: 'INTERVIEW_SCHEDULED', trim: true },
    candidateSkillGapVisibility: {
      type: String,
      enum: ['DISABLED', 'AFTER_SCREENING', 'UPON_REJECTION', 'ALWAYS_VISIBLE'],
      default: 'AFTER_SCREENING',
    },
    retentionWindowMonths: { type: Number, default: 12 },
    defaultEvaluationWeights: {
      skills: { type: Number, default: 40 },
      experience: { type: Number, default: 30 },
      education: { type: Number, default: 15 },
      domainFit: { type: Number, default: 15 },
    },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const TenantPolicyConfigModel =
  mongoose.models.TenantPolicyConfig ||
  mongoose.model<TenantPolicyConfigDocument>('TenantPolicyConfig', tenantPolicyConfigSchema);

function toTenantPolicyConfig(doc: TenantPolicyConfigDocument): ITenantPolicyConfig {
  return {
    id: String(doc._id),
    companyId: doc.companyId,
    blindScreeningEnabled: doc.blindScreeningEnabled,
    blindUnmaskStage: doc.blindUnmaskStage,
    candidateSkillGapVisibility: doc.candidateSkillGapVisibility,
    retentionWindowMonths: doc.retentionWindowMonths,
    defaultEvaluationWeights: doc.defaultEvaluationWeights,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toPolicy(doc: PolicyDocument): IPolicy {
  return {
    id: String(doc._id),
    companyId: doc.companyId,
    title: doc.title,
    category: doc.category,
    content: doc.content,
    version: doc.version,
    isActive: doc.isActive,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class PoliciesRepository {
  async create(input: CreatePolicyInput): Promise<IPolicy> {
    const created = await PolicyModel.create(input);
    return toPolicy(created);
  }

  async findAll(query: PolicyListQuery = {}): Promise<IPolicy[]> {
    const filter: Record<string, unknown> = {};
    if (query.companyId) filter.companyId = query.companyId;
    if (query.category) filter.category = query.category;
    if (typeof query.isActive === 'boolean') filter.isActive = query.isActive;
    if (query.search) {
      filter.$or = [
        { title: { $regex: query.search, $options: 'i' } },
        { content: { $regex: query.search, $options: 'i' } },
      ];
    }

    const docs = await PolicyModel.find(filter).sort({ createdAt: -1 });
    return docs.map(toPolicy);
  }

  async findById(id: string): Promise<IPolicy | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await PolicyModel.findById(id);
    return doc ? toPolicy(doc) : null;
  }

  async findDuplicate(companyId: string, title: string, version: string): Promise<IPolicy | null> {
    const doc = await PolicyModel.findOne({ companyId, title, version });
    return doc ? toPolicy(doc) : null;
  }

  async updateById(id: string, input: UpdatePolicyInput): Promise<IPolicy | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await PolicyModel.findByIdAndUpdate(id, input, {
      new: true,
      runValidators: true,
    });
    return doc ? toPolicy(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const deleted = await PolicyModel.findByIdAndDelete(id);
    return Boolean(deleted);
  }

  async findTenantConfig(companyId: string): Promise<ITenantPolicyConfig | null> {
    const doc = await TenantPolicyConfigModel.findOne({ companyId });
    return doc ? toTenantPolicyConfig(doc) : null;
  }

  async upsertTenantConfig(
    companyId: string,
    input: UpsertTenantPolicyConfigInput
  ): Promise<ITenantPolicyConfig> {
    const doc = await TenantPolicyConfigModel.findOneAndUpdate(
      { companyId },
      { $set: input, $setOnInsert: { companyId } },
      { new: true, upsert: true, runValidators: true }
    );
    return toTenantPolicyConfig(doc);
  }
}
