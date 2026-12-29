// DEV-11 | jobs | repository
// DEV-11 | jobs | repository
import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  CreateJobInput,
  CreateJobTemplateInput,
  HiringTeamMember,
  JobStatus,
  ListJobsFilter,
  ScreeningQuestion,
  UpdateJobInput,
} from './jobs.types';

export interface JobDocument extends Document {
  tenantId: string;
  companyName?: string;
  createdBy: string;
  title: string;
  departmentId: string;
  category?: string;
  headcount: number;
  employmentType: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  screeningQuestions: ScreeningQuestion[];
  hiringTeam: HiringTeamMember[];
  recruitmentRequestId?: string;
  jobRequirementVersionId?: string;
  status: JobStatus;
  isPublic: boolean;
  version: number;
  publishedAt?: Date;
  closingDate?: Date;
  closedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ScreeningQuestionSchema = new Schema<ScreeningQuestion>(
  {
    question: { type: String, required: true, trim: true },
    type: { type: String, required: true, enum: ['TEXT', 'YES_NO', 'MULTIPLE_CHOICE'] },
    required: { type: Boolean, default: false },
    options: [{ type: String, trim: true }],
  },
  { _id: false }
);

const HiringTeamMemberSchema = new Schema<HiringTeamMember>(
  {
    userId: { type: String, required: true, trim: true },
    role: { type: String, required: true, enum: ['HIRING_MANAGER', 'RECRUITER', 'INTERVIEWER'] },
  },
  { _id: false }
);

const JobSchema = new Schema<JobDocument>(
  {
    tenantId: { type: String, required: true, index: true },
    companyName: { type: String, trim: true },
    createdBy: { type: String, required: true, index: true },
    title: { type: String, required: true, trim: true },
    departmentId: { type: String, required: true, index: true },
    category: { type: String, trim: true, index: true },
    headcount: { type: Number, required: true, min: 1 },
    employmentType: {
      type: String,
      required: true,
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP'],
    },
    location: { type: String, trim: true },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true, trim: true },
    requiredSkills: [{ type: String, trim: true }],
    responsibilities: [{ type: String, trim: true }],
    qualifications: [{ type: String, trim: true }],
    screeningQuestions: [ScreeningQuestionSchema],
    hiringTeam: [HiringTeamMemberSchema],
    recruitmentRequestId: { type: String, trim: true },
    jobRequirementVersionId: { type: String, trim: true },
    status: {
      type: String,
      required: true,
      enum: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'CLOSED'],
      default: 'DRAFT',
      index: true,
    },
    isPublic: { type: Boolean, default: true, index: true },
    version: { type: Number, default: 1 },
    publishedAt: { type: Date },
    closingDate: { type: Date },
    closedAt: { type: Date },
  },
  { timestamps: true }
);

JobSchema.index({ tenantId: 1, status: 1, isPublic: 1, createdAt: -1 });

export const JobModel: Model<JobDocument> =
  mongoose.models.JobRequisition || mongoose.model<JobDocument>('JobRequisition', JobSchema);

const PUBLIC_PROJECTION =
  'tenantId companyName title departmentId category headcount employmentType location isRemote description requiredSkills responsibilities qualifications screeningQuestions jobRequirementVersionId status isPublic version publishedAt closingDate';

export class JobsRepository {
  async create(
    tenantId: string,
    createdBy: string,
    input: CreateJobInput
  ): Promise<JobDocument> {
    return JobModel.create({
      tenantId,
      createdBy,
      ...input,
      status: 'DRAFT',
      version: 1,
    });
  }

  async findAllByTenant(tenantId: string, filter: ListJobsFilter): Promise<JobDocument[]> {
    const query: Record<string, unknown> = { tenantId };
    if (filter.status) query.status = filter.status;
    if (filter.departmentId) query.departmentId = filter.departmentId;
    if (filter.category) query.category = filter.category;
    if (filter.employmentType) query.employmentType = filter.employmentType;

    return JobModel.find(query).sort({ createdAt: -1 }).exec();
  }

  async findPublishedPublic(
    filter: Omit<ListJobsFilter, 'status'>
  ): Promise<Partial<JobDocument>[]> {
    const query: Record<string, unknown> = { status: 'PUBLISHED', isPublic: true };
    if (filter.departmentId) query.departmentId = filter.departmentId;
    if (filter.category) query.category = filter.category;
    if (filter.employmentType) query.employmentType = filter.employmentType;

    return JobModel.find(query)
      .select(PUBLIC_PROJECTION)
      .sort({ publishedAt: -1 })
      .lean()
      .exec();
  }

  async findPublishedPublicById(id: string): Promise<Partial<JobDocument> | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOne({ _id: id, status: 'PUBLISHED', isPublic: true })
      .select(PUBLIC_PROJECTION)
      .lean()
      .exec();
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<JobDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOne({ _id: id, tenantId }).exec();
  }

  async updateByIdAndTenant(
    id: string,
    tenantId: string,
    input: UpdateJobInput
  ): Promise<JobDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOneAndUpdate(
      { _id: id, tenantId },
      { $set: input, $inc: { version: 1 } },
      { new: true }
    ).exec();
  }

  async setHiringTeam(
    id: string,
    tenantId: string,
    members: HiringTeamMember[]
  ): Promise<JobDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOneAndUpdate(
      { _id: id, tenantId },
      { $set: { hiringTeam: members } },
      { new: true }
    ).exec();
  }

  async updateStatus(
    id: string,
    tenantId: string,
    status: JobStatus,
    extra: Partial<Pick<JobDocument, 'publishedAt' | 'closedAt'>> = {}
  ): Promise<JobDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOneAndUpdate(
      { _id: id, tenantId },
      { $set: { status, ...extra } },
      { new: true }
    ).exec();
  }
}

export interface JobRequisitionVersionDocument extends Document {
  tenantId: string;
  jobId: string;
  version: number;
  title: string;
  departmentId: string;
  category?: string;
  headcount: number;
  employmentType: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  screeningQuestions: ScreeningQuestion[];
  hiringTeam: HiringTeamMember[];
  status: JobStatus;
  isPublic: boolean;
  closingDate?: Date;
  createdBy: string;
  createdAt: Date;
}

const JobRequisitionVersionSchema = new Schema<JobRequisitionVersionDocument>(
  {
    tenantId: { type: String, required: true, index: true },
    jobId: { type: String, required: true, index: true },
    version: { type: Number, required: true },
    title: { type: String, required: true },
    departmentId: { type: String, required: true },
    category: { type: String },
    headcount: { type: Number, required: true },
    employmentType: { type: String, required: true },
    location: { type: String },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true },
    requiredSkills: [{ type: String }],
    responsibilities: [{ type: String }],
    qualifications: [{ type: String }],
    screeningQuestions: [{ type: Schema.Types.Mixed }],
    hiringTeam: [{ type: Schema.Types.Mixed }],
    status: { type: String, required: true },
    isPublic: { type: Boolean, default: true },
    closingDate: { type: Date },
    createdBy: { type: String, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

JobRequisitionVersionSchema.index({ tenantId: 1, jobId: 1, version: -1 });

export const JobRequisitionVersionModel: Model<JobRequisitionVersionDocument> =
  mongoose.models.JobRequisitionVersion ||
  mongoose.model<JobRequisitionVersionDocument>(
    'JobRequisitionVersion',
    JobRequisitionVersionSchema
  );

export class JobRequisitionVersionRepository {
  async createSnapshot(
    job: JobDocument,
    createdBy: string
  ): Promise<JobRequisitionVersionDocument> {
    return JobRequisitionVersionModel.create({
      tenantId: job.tenantId,
      jobId: String(job._id),
      version: job.version,
      title: job.title,
      departmentId: job.departmentId,
      category: job.category,
      headcount: job.headcount,
      employmentType: job.employmentType,
      location: job.location,
      isRemote: job.isRemote,
      description: job.description,
      requiredSkills: job.requiredSkills,
      responsibilities: job.responsibilities,
      qualifications: job.qualifications,
      screeningQuestions: job.screeningQuestions,
      hiringTeam: job.hiringTeam,
      status: job.status,
      isPublic: job.isPublic,
      closingDate: job.closingDate,
      createdBy,
    });
  }

  async findByJobId(
    jobId: string,
    tenantId: string
  ): Promise<JobRequisitionVersionDocument[]> {
    return JobRequisitionVersionModel.find({ jobId, tenantId })
      .sort({ version: -1 })
      .exec();
  }
}

export interface JobTemplateDocument extends Document {
  tenantId: string;
  createdBy: string;
  name: string;
  title: string;
  departmentId: string;
  category?: string;
  employmentType: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  responsibilities: string[];
  qualifications: string[];
  screeningQuestions: ScreeningQuestion[];
  createdAt: Date;
  updatedAt: Date;
}

const JobTemplateSchema = new Schema<JobTemplateDocument>(
  {
    tenantId: { type: String, required: true, index: true },
    createdBy: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    departmentId: { type: String, required: true, index: true },
    category: { type: String, trim: true },
    employmentType: {
      type: String,
      required: true,
      enum: ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP'],
    },
    location: { type: String, trim: true },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true, trim: true },
    requiredSkills: [{ type: String, trim: true }],
    responsibilities: [{ type: String, trim: true }],
    qualifications: [{ type: String, trim: true }],
    screeningQuestions: [ScreeningQuestionSchema],
  },
  { timestamps: true }
);

export const JobTemplateModel: Model<JobTemplateDocument> =
  mongoose.models.JobTemplate ||
  mongoose.model<JobTemplateDocument>('JobTemplate', JobTemplateSchema);

export class JobTemplateRepository {
  async create(
    tenantId: string,
    createdBy: string,
    input: CreateJobTemplateInput
  ): Promise<JobTemplateDocument> {
    return JobTemplateModel.create({ tenantId, createdBy, ...input });
  }

  async findAllByTenant(tenantId: string): Promise<JobTemplateDocument[]> {
    return JobTemplateModel.find({ tenantId }).sort({ createdAt: -1 }).exec();
  }

  async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<JobTemplateDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobTemplateModel.findOne({ _id: id, tenantId }).exec();
  }
}