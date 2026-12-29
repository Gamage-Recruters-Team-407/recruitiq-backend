import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  CreateRecruitmentRequestInput,
  ListRecruitmentRequestsFilter,
  RecruitmentRequestStatus,
} from './recruitment-requests.types';

export interface RecruitmentRequestDocument extends Document {
  tenantId: string;
  requestedBy: string;
  title: string;
  departmentId: string;
  headcount: number;
  employmentType: string;
  location?: string;
  justification: string;
  jobTemplateId?: string;
  status: RecruitmentRequestStatus;
  reviewNote?: string;
  convertedJobId?: string;
  createdAt: Date;
  updatedAt: Date;
}

const RecruitmentRequestSchema = new Schema<RecruitmentRequestDocument>(
  {
    tenantId: { type: String, required: true, index: true },
    requestedBy: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    departmentId: { type: String, required: true, index: true },
    headcount: { type: Number, required: true, min: 1 },
    employmentType: {
      type: String,
      required: true,
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP'],
    },
    location: { type: String, trim: true },
    justification: { type: String, required: true, trim: true },
    jobTemplateId: { type: String, trim: true },
    status: {
      type: String,
      required: true,
      enum: [
        'DRAFT',
        'SUBMITTED',
        'NEEDS_CLARIFICATION',
        'APPROVED',
        'REJECTED',
        'CONVERTED',
      ],
      default: 'SUBMITTED',
      index: true,
    },
    reviewNote: { type: String, trim: true },
    convertedJobId: { type: String, trim: true },
  },
  { timestamps: true }
);

RecruitmentRequestSchema.index({ tenantId: 1, status: 1, createdAt: -1 });

export const RecruitmentRequestModel: Model<RecruitmentRequestDocument> =
  mongoose.models.RecruitmentRequest ||
  mongoose.model<RecruitmentRequestDocument>('RecruitmentRequest', RecruitmentRequestSchema);

export class RecruitmentRequestsRepository {
  async create(
    tenantId: string,
    requestedBy: string,
    input: CreateRecruitmentRequestInput
  ): Promise<RecruitmentRequestDocument> {
    return RecruitmentRequestModel.create({
      tenantId,
      requestedBy,
      ...input,
      status: 'SUBMITTED',
    });
  }

  async findAllByTenant(
    tenantId: string,
    filter: ListRecruitmentRequestsFilter
  ): Promise<RecruitmentRequestDocument[]> {
    const query: Record<string, unknown> = { tenantId };
    if (filter.status) query.status = filter.status;
    if (filter.departmentId) query.departmentId = filter.departmentId;

    return RecruitmentRequestModel.find(query).sort({ createdAt: -1 }).exec();
  }

  async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<RecruitmentRequestDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return RecruitmentRequestModel.findOne({ _id: id, tenantId }).exec();
  }

  async updateStatus(
    id: string,
    tenantId: string,
    status: RecruitmentRequestStatus,
    note?: string
  ): Promise<RecruitmentRequestDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return RecruitmentRequestModel.findOneAndUpdate(
      { _id: id, tenantId },
      { $set: { status, ...(note !== undefined ? { reviewNote: note } : {}) } },
      { new: true }
    ).exec();
  }
}