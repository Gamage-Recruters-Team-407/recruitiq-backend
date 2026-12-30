// DEV-06 | ai-governance | repository
import mongoose, { Document, Schema } from 'mongoose';
import {
  AIFeatureKey,
  AIGovernanceTicketQuery,
  AIIssueType,
  AITicketStatus,
  CreateAIGovernanceTicketInput,
  IAIGovernanceTicket,
  IAIModelConfig,
  UpdateAIGovernanceTicketInput,
  UpsertAIModelConfigInput,
} from './ai-governance.types';

interface AIModelConfigDocument extends Document {
  featureKey: AIFeatureKey;
  provider: string;
  modelId: string;
  promptVersionHash: string;
  confidenceThreshold: number;
  killSwitchFlag: boolean;
  isActive: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const aiModelConfigSchema = new Schema<AIModelConfigDocument>(
  {
    featureKey: {
      type: String,
      enum: [
        'CV_PARSING',
        'JD_ANALYSIS',
        'SEMANTIC_MATCHING',
        'CANDIDATE_RANKING',
        'SKILL_GAP',
        'RECOMMENDATIONS',
        'INTERVIEW_QUESTIONS',
      ],
      required: true,
      unique: true,
    },
    provider: { type: String, required: true, trim: true },
    modelId: { type: String, required: true, trim: true },
    promptVersionHash: { type: String, required: true, trim: true },
    confidenceThreshold: { type: Number, default: 0.7, min: 0, max: 1 },
    killSwitchFlag: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
    updatedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

export const AIModelConfigModel =
  mongoose.models.AIModelConfig ||
  mongoose.model<AIModelConfigDocument>('AIModelConfig', aiModelConfigSchema);

interface AIGovernanceTicketDocument extends Document {
  companyId?: string;
  reporterId: string;
  affectedEntityType: string;
  affectedEntityId: string;
  featureKey?: AIFeatureKey;
  modelVersion?: string;
  issueType: AIIssueType;
  description: string;
  anonymizedPayload?: Record<string, unknown>;
  resolutionStatus: AITicketStatus;
  investigationNotes?: string;
  resolvedBy?: string;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const aiGovernanceTicketSchema = new Schema<AIGovernanceTicketDocument>(
  {
    companyId: { type: String, trim: true, index: true },
    reporterId: { type: String, required: true, trim: true },
    affectedEntityType: { type: String, required: true, trim: true },
    affectedEntityId: { type: String, required: true, trim: true },
    featureKey: {
      type: String,
      enum: [
        'CV_PARSING',
        'JD_ANALYSIS',
        'SEMANTIC_MATCHING',
        'CANDIDATE_RANKING',
        'SKILL_GAP',
        'RECOMMENDATIONS',
        'INTERVIEW_QUESTIONS',
      ],
    },
    modelVersion: { type: String, trim: true },
    issueType: {
      type: String,
      enum: ['BIAS', 'HALLUCINATION', 'INACCURATE_OUTPUT', 'LOW_CONFIDENCE', 'OTHER'],
      required: true,
    },
    description: { type: String, required: true, trim: true },
    anonymizedPayload: { type: Schema.Types.Mixed },
    resolutionStatus: {
      type: String,
      enum: ['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED'],
      default: 'OPEN',
    },
    investigationNotes: { type: String, trim: true },
    resolvedBy: { type: String, trim: true },
    resolvedAt: { type: Date },
  },
  { timestamps: true }
);

export const AIGovernanceTicketModel =
  mongoose.models.AIGovernanceTicket ||
  mongoose.model<AIGovernanceTicketDocument>('AIGovernanceTicket', aiGovernanceTicketSchema);

function toAIModelConfig(doc: AIModelConfigDocument): IAIModelConfig {
  return {
    id: String(doc._id),
    featureKey: doc.featureKey,
    provider: doc.provider,
    modelId: doc.modelId,
    promptVersionHash: doc.promptVersionHash,
    confidenceThreshold: doc.confidenceThreshold,
    killSwitchFlag: doc.killSwitchFlag,
    isActive: doc.isActive,
    updatedBy: doc.updatedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toTicket(doc: AIGovernanceTicketDocument): IAIGovernanceTicket {
  return {
    id: String(doc._id),
    companyId: doc.companyId,
    reporterId: doc.reporterId,
    affectedEntityType: doc.affectedEntityType,
    affectedEntityId: doc.affectedEntityId,
    featureKey: doc.featureKey,
    modelVersion: doc.modelVersion,
    issueType: doc.issueType,
    description: doc.description,
    anonymizedPayload: doc.anonymizedPayload,
    resolutionStatus: doc.resolutionStatus,
    investigationNotes: doc.investigationNotes,
    resolvedBy: doc.resolvedBy,
    resolvedAt: doc.resolvedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class AIGovernanceRepository {
  async listModelConfigs(): Promise<IAIModelConfig[]> {
    const docs = await AIModelConfigModel.find().sort({ featureKey: 1 });
    return docs.map(toAIModelConfig);
  }

  async findModelConfigByFeature(featureKey: AIFeatureKey): Promise<IAIModelConfig | null> {
    const doc = await AIModelConfigModel.findOne({ featureKey });
    return doc ? toAIModelConfig(doc) : null;
  }

  async upsertModelConfig(
    featureKey: AIFeatureKey,
    input: UpsertAIModelConfigInput
  ): Promise<IAIModelConfig> {
    const doc = await AIModelConfigModel.findOneAndUpdate(
      { featureKey },
      { $set: input, $setOnInsert: { featureKey } },
      { new: true, upsert: true, runValidators: true }
    );
    return toAIModelConfig(doc);
  }

  async setKillSwitch(
    featureKey: AIFeatureKey,
    killSwitchFlag: boolean,
    updatedBy?: string
  ): Promise<IAIModelConfig | null> {
    const doc = await AIModelConfigModel.findOneAndUpdate(
      { featureKey },
      { $set: { killSwitchFlag, updatedBy } },
      { new: true }
    );
    return doc ? toAIModelConfig(doc) : null;
  }

  async createTicket(input: CreateAIGovernanceTicketInput): Promise<IAIGovernanceTicket> {
    const doc = await AIGovernanceTicketModel.create(input);
    return toTicket(doc);
  }

  async listTickets(query: AIGovernanceTicketQuery = {}): Promise<IAIGovernanceTicket[]> {
    const filter: Record<string, unknown> = {};
    if (query.companyId) filter.companyId = query.companyId;
    if (query.resolutionStatus) filter.resolutionStatus = query.resolutionStatus;
    if (query.issueType) filter.issueType = query.issueType;

    const docs = await AIGovernanceTicketModel.find(filter).sort({ createdAt: -1 });
    return docs.map(toTicket);
  }

  async findTicketById(id: string): Promise<IAIGovernanceTicket | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await AIGovernanceTicketModel.findById(id);
    return doc ? toTicket(doc) : null;
  }

  async updateTicketById(
    id: string,
    input: UpdateAIGovernanceTicketInput
  ): Promise<IAIGovernanceTicket | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await AIGovernanceTicketModel.findByIdAndUpdate(id, input, {
      new: true,
      runValidators: true,
    });
    return doc ? toTicket(doc) : null;
  }
}
