// DEV-11 | jobs | repository
import { randomUUID } from 'crypto';
import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  CreateJobInput,
  CreateJobTemplateInput,
  HiringTeamMember,
  JobStatus,
  ListJobsFilter,
  PublicJobsFilter,
  SalaryPeriod,
  ScreeningQuestion,
  SeniorityLevel,
  UpdateJobInput,
  WorkArrangement,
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
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  referenceNumber?: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  benefits: string[];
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
    questionId: { type: String, required: true, trim: true, default: () => randomUUID() },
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
    workArrangement: { type: String, enum: ['ON_SITE', 'HYBRID', 'REMOTE'], index: true },
    seniorityLevel: {
      type: String,
      enum: ['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'MANAGER', 'DIRECTOR'],
      index: true,
    },
    minExperienceYears: { type: Number, min: 0 },
    maxExperienceYears: { type: Number, min: 0 },
    salaryMin: { type: Number, min: 0 },
    salaryMax: { type: Number, min: 0 },
    salaryCurrency: { type: String, trim: true },
    salaryPeriod: { type: String, enum: ['HOURLY', 'MONTHLY', 'YEARLY'] },
    referenceNumber: { type: String, trim: true, index: true },
    location: { type: String, trim: true, index: true },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true, trim: true },
    requiredSkills: [{ type: String, trim: true }],
    niceToHaveSkills: [{ type: String, trim: true }],
    benefits: [{ type: String, trim: true }],
    responsibilities: [{ type: String, trim: true }],
    qualifications: [{ type: String, trim: true }],
    screeningQuestions: [ScreeningQuestionSchema],
    hiringTeam: [HiringTeamMemberSchema],
    recruitmentRequestId: { type: String, trim: true },
    jobRequirementVersionId: { type: String, trim: true, index: true },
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
    closingDate: { type: Date, index: true },
    closedAt: { type: Date },
  },
  { timestamps: true }
);

JobSchema.index({ tenantId: 1, status: 1, isPublic: 1, createdAt: -1 });

export const JobModel: Model<JobDocument> =
  mongoose.models.JobRequisition || mongoose.model<JobDocument>('JobRequisition', JobSchema);

const PUBLIC_PROJECTION =
  'tenantId companyName title departmentId category headcount employmentType workArrangement seniorityLevel minExperienceYears maxExperienceYears salaryMin salaryMax salaryCurrency salaryPeriod referenceNumber location isRemote description requiredSkills niceToHaveSkills benefits responsibilities qualifications screeningQuestions jobRequirementVersionId status isPublic version publishedAt closingDate';

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSearchAndLocationQuery(filter: ListJobsFilter): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (filter.status) query.status = filter.status;
  if (filter.departmentId) query.departmentId = filter.departmentId;
  if (filter.category) query.category = filter.category;
  if (filter.employmentType) query.employmentType = filter.employmentType;
  if (filter.workArrangement) query.workArrangement = filter.workArrangement;
  if (filter.seniorityLevel) query.seniorityLevel = filter.seniorityLevel;

  const andClauses: Record<string, unknown>[] = [];

  if (filter.location?.trim()) {
    const locRegex = new RegExp(escapeRegex(filter.location.trim()), 'i');
    andClauses.push({
      $or: [{ location: locRegex }, ...(filter.workArrangement ? [] : [{ workArrangement: 'REMOTE' }])],
    });
  }

  if (filter.q?.trim()) {
    const qRegex = new RegExp(escapeRegex(filter.q.trim()), 'i');
    andClauses.push({
      $or: [
        { title: qRegex },
        { companyName: qRegex },
        { referenceNumber: qRegex },
        { requiredSkills: qRegex },
        { niceToHaveSkills: qRegex },
      ],
    });
  }

  if (andClauses.length > 0) {
    query.$and = andClauses;
  }

  return query;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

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

  async setVersionId(id: string, tenantId: string, jobRequirementVersionId: string): Promise<void> {
    await JobModel.updateOne(
      { _id: id, tenantId },
      { $set: { jobRequirementVersionId } }
    ).exec();
  }

  async findAllByTenant(
    tenantId: string,
    filter: ListJobsFilter
  ): Promise<PaginatedResult<JobDocument>> {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;

    const query = { tenantId, ...buildSearchAndLocationQuery(filter) };
    const [items, total] = await Promise.all([
      JobModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).exec(),
      JobModel.countDocuments(query).exec(),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async findPublishedPublic(
    filter: PublicJobsFilter
  ): Promise<PaginatedResult<Partial<JobDocument>>> {
    const page = Math.max(1, filter.page ?? 1);
    const limit = Math.min(100, Math.max(1, filter.limit ?? 20));
    const skip = (page - 1) * limit;
    const now = new Date();

    const baseQuery = buildSearchAndLocationQuery({ ...filter, status: 'PUBLISHED' });
    const query: Record<string, unknown> = {
      ...baseQuery,
      status: 'PUBLISHED',
      isPublic: true,
      $and: [
        ...((baseQuery.$and as Record<string, unknown>[] | undefined) ?? []),
        { $or: [{ closingDate: { $exists: false } }, { closingDate: null }, { closingDate: { $gt: now } }] },
      ],
    };

    const [items, total] = await Promise.all([
      JobModel.find(query)
        .select(PUBLIC_PROJECTION)
        .sort({ publishedAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec(),
      JobModel.countDocuments(query).exec(),
    ]);

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async findPublishedPublicById(id: string): Promise<Partial<JobDocument> | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const now = new Date();

    return JobModel.findOne({
      _id: id,
      status: 'PUBLISHED',
      isPublic: true,
      $or: [{ closingDate: { $exists: false } }, { closingDate: null }, { closingDate: { $gt: now } }],
    })
      .select(PUBLIC_PROJECTION)
      .lean()
      .exec();
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<JobDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobModel.findOne({ _id: id, tenantId }).exec();
  }

  async findByRecruitmentRequestId(
    recruitmentRequestId: string,
    tenantId: string
  ): Promise<JobDocument | null> {
    return JobModel.findOne({ recruitmentRequestId, tenantId }).exec();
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
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  referenceNumber?: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  benefits: string[];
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
    workArrangement: { type: String },
    seniorityLevel: { type: String },
    minExperienceYears: { type: Number },
    maxExperienceYears: { type: Number },
    salaryMin: { type: Number },
    salaryMax: { type: Number },
    salaryCurrency: { type: String },
    salaryPeriod: { type: String },
    referenceNumber: { type: String },
    location: { type: String },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true },
    requiredSkills: [{ type: String }],
    niceToHaveSkills: [{ type: String }],
    benefits: [{ type: String }],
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
      workArrangement: job.workArrangement,
      seniorityLevel: job.seniorityLevel,
      minExperienceYears: job.minExperienceYears,
      maxExperienceYears: job.maxExperienceYears,
      salaryMin: job.salaryMin,
      salaryMax: job.salaryMax,
      salaryCurrency: job.salaryCurrency,
      salaryPeriod: job.salaryPeriod,
      referenceNumber: job.referenceNumber,
      location: job.location,
      isRemote: job.isRemote,
      description: job.description,
      requiredSkills: job.requiredSkills,
      niceToHaveSkills: job.niceToHaveSkills,
      benefits: job.benefits,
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

  async findById(id: string): Promise<JobRequisitionVersionDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobRequisitionVersionModel.findById(id).exec();
  }

  async findByIdAndTenant(
    id: string,
    tenantId: string
  ): Promise<JobRequisitionVersionDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return JobRequisitionVersionModel.findOne({ _id: id, tenantId }).exec();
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
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  referenceNumber?: string;
  location?: string;
  isRemote: boolean;
  description: string;
  requiredSkills: string[];
  niceToHaveSkills: string[];
  benefits: string[];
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
    workArrangement: { type: String, enum: ['ON_SITE', 'HYBRID', 'REMOTE'] },
    seniorityLevel: {
      type: String,
      enum: ['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'MANAGER', 'DIRECTOR'],
    },
    minExperienceYears: { type: Number, min: 0 },
    maxExperienceYears: { type: Number, min: 0 },
    salaryMin: { type: Number, min: 0 },
    salaryMax: { type: Number, min: 0 },
    salaryCurrency: { type: String, trim: true },
    salaryPeriod: { type: String, enum: ['HOURLY', 'MONTHLY', 'YEARLY'] },
    referenceNumber: { type: String, trim: true },
    location: { type: String, trim: true },
    isRemote: { type: Boolean, default: false },
    description: { type: String, required: true, trim: true },
    requiredSkills: [{ type: String, trim: true }],
    niceToHaveSkills: [{ type: String, trim: true }],
    benefits: [{ type: String, trim: true }],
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