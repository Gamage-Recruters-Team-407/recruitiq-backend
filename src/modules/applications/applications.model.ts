import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const ACTIVE_STAGES = [
  'APPLIED', 'AI_SCREENED', 'SHORTLISTED', 'TECHNICAL_ASSESSMENT',
  'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'OFFER_EXTENDED',
] as const;
export const TERMINAL_STAGES = ['HIRED', 'WITHDRAWN', 'REJECTED'] as const;
export const APPLICATION_STAGES = [...ACTIVE_STAGES, ...TERMINAL_STAGES] as const;
export const ACTIVE_INDEX = 'uq_job_application_active_candidate_job';
export const REFERENCE_INDEX = 'uq_job_application_reference';

const answerSchema = new Schema({
  questionId: { type: String, required: true, trim: true },
  answer: {
    type: Schema.Types.Mixed, required: true,
    validate: (value: unknown) => typeof value === 'boolean' ||
      (typeof value === 'string' && value.trim().length > 0),
  },
}, { _id: false });

const reference = (ref: string) => ({
  type: Schema.Types.ObjectId, ref, required: true, immutable: true,
} as const);

const schema = new Schema({
  applicationReference: { type: String, required: true, trim: true, immutable: true },
  userId: reference('User'),
  candidateId: reference('CandidateProfile'),
  jobId: reference('JobRequisition'),
  tenantId: { type: String, required: true, trim: true, immutable: true },
  cvSnapshotId: reference('CVSnapshot'),
  cvDocumentId: { type: Schema.Types.ObjectId, required: true, immutable: true },
  jobRequirementVersionId: reference('JobRequisitionVersion'),
  jobRequisitionVersion: {
    type: Number, required: true, immutable: true, min: 1, validate: Number.isSafeInteger,
  },
  processingConsent: { type: Boolean, required: true, immutable: true, cast: false, validate: (v: boolean) => v === true },
  consentedAt: { type: Date, required: true, immutable: true },
  coverNote: { type: String, trim: true, immutable: true },
  screeningAnswers: { type: [answerSchema], default: [], immutable: true },
  submittedAt: { type: Date, required: true, immutable: true },
  currentStage: { type: String, enum: APPLICATION_STAGES, required: true, default: 'APPLIED' },
  currentStageId: { type: Schema.Types.ObjectId, ref: 'PipelineStage' },
  stageEnteredAt: { type: Date, required: true, default: Date.now },
  isPiiUnmasked: { type: Boolean, required: true, default: false },
  dispositionReasonCode: { type: String, default: null },
  isLocked: { type: Boolean, required: true, default: false },
  version: { type: Number, required: true, min: 1, default: 1, validate: Number.isSafeInteger },
  withdrawalReason: { type: String, trim: true },
  withdrawnAt: Date,
}, {
  collection: 'job_applications', timestamps: true, autoIndex: false, autoCreate: false,
  // DEV-14 starts at one. Writers compare and increment version explicitly.
  versionKey: false,
});

schema.pre('validate', function () {
  if ((this.currentStage === 'HIRED' || this.currentStage === 'WITHDRAWN') && !this.isLocked) {
    this.invalidate('isLocked', 'Final application must be locked');
  }
});

schema.index({ applicationReference: 1 }, { unique: true, name: REFERENCE_INDEX });
// BR-006: both inserts and DEV-14 reopenings compete across all active stages.
// Keep currentStage in the predicate only, never in the unique key.
schema.index({ candidateId: 1, jobId: 1 }, {
  name: ACTIVE_INDEX, unique: true,
  partialFilterExpression: { currentStage: { $in: [...ACTIVE_STAGES] } },
});
schema.index({ userId: 1, candidateId: 1, submittedAt: -1, _id: -1 });
schema.index({ tenantId: 1, jobId: 1, currentStage: 1 });

export type JobApplication = InferSchemaType<typeof schema>;
export const JobApplicationModel: Model<JobApplication> =
  mongoose.models.JobApplication ?? mongoose.model<JobApplication>('JobApplication', schema);
