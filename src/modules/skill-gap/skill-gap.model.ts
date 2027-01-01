import mongoose, { Schema, type Model } from 'mongoose';
import {
  skillGapContractVersion,
  type EvidenceReference,
  type GapSeverity,
  type GapStatus,
  type EvidenceState,
  type RampUp,
  type ReadinessTier,
  type RequirementType,
  type SkillLevel,
  type SkillGapCorrectionSource,
} from './skill-gap.types';

export const SKILL_GAP_REPORT_COLLECTION = 'skillGapReports';
export const SKILL_GAP_IDEMPOTENCY_INDEX = 'uq_skill_gap_tenant_idempotency';
export const SKILL_GAP_TENANT_REPORT_INDEX = 'idx_skill_gap_tenant_report';
export const SKILL_GAP_CANDIDATE_JOB_INDEX = 'idx_skill_gap_candidate_job_created';
export const SKILL_GAP_APPLICATION_INDEX = 'idx_skill_gap_application_created';
export const SKILL_GAP_REQUIREMENT_VERSION_INDEX = 'idx_skill_gap_requirement_version';

export interface SkillGapReportItemRecord {
  canonicalSkillId: string | null;
  skillName: string;
  requirementType: RequirementType;
  gapStatus: GapStatus;
  evidenceState: EvidenceState;
  targetLevel: SkillLevel;
  actualLevel: SkillLevel | null;
  severity: GapSeverity | null;
  rampUp: RampUp | null;
  evidence: EvidenceReference[];
  rationale: string;
  verificationQuestion: string | null;
}

export interface SkillGapStoredCorrection {
  correctionId: string;
  itemSkillName: string | null;
  field: 'gapStatus' | 'evidenceState' | 'targetLevel' | 'actualLevel';
  previousValue: string | null;
  correctedValue: string | null;
  source: SkillGapCorrectionSource;
  reviewerId: string;
  correctedAt: Date;
}

export interface SkillGapReportRecord {
  schemaVersion: typeof skillGapContractVersion;
  tenantId: string;
  applicationId: string | null;
  candidateId: string | null;
  jobId: string;
  requirementVersion: string;
  idempotencyKey: string;
  readinessScore: number | null;
  readinessTier: ReadinessTier | null;
  mandatoryCoveragePct: number | null;
  preferredCoveragePct: number | null;
  recruiterTrainabilityBrief: string | null;
  candidateGrowthReport: string | null;
  criticalCount: number;
  moderateCount: number;
  minorCount: number;
  candidateVisibleAt: Date | null;
  isOutdated: boolean;
  isErased: boolean;
  erasedAt: Date | null;
  items: SkillGapReportItemRecord[];
  corrections: SkillGapStoredCorrection[];
  createdAt: Date;
  updatedAt: Date;
}

export interface NewSkillGapReportInput {
  schemaVersion: typeof skillGapContractVersion;
  tenantId: string;
  applicationId: string | null;
  candidateId: string;
  jobId: string;
  requirementVersion: string;
  idempotencyKey: string;
  readinessScore: number;
  readinessTier: ReadinessTier;
  mandatoryCoveragePct: number;
  preferredCoveragePct: number;
  recruiterTrainabilityBrief?: string | null;
  candidateGrowthReport?: string | null;
  criticalCount: number;
  moderateCount: number;
  minorCount: number;
  candidateVisibleAt: Date | null;
  items: SkillGapReportItemRecord[];
}

const evidenceReferenceSchema = new Schema<EvidenceReference>(
  {
    source: {
      type: String,
      enum: ['VERIFIED_SKILL', 'CV', 'MATCH', 'TAXONOMY', 'HUMAN_REVIEW'],
      required: true,
    },
    referenceId: { type: String, trim: true, maxlength: 128 },
    summary: { type: String, required: true, trim: true, maxlength: 1000 },
    confidence: { type: Number, min: 0, max: 1 },
  },
  { _id: false, strict: 'throw' },
);

const skillGapItemSchema = new Schema<SkillGapReportItemRecord>(
  {
    canonicalSkillId: { type: String, trim: true, default: null, maxlength: 128 },
    skillName: { type: String, required: true, trim: true, maxlength: 160 },
    requirementType: {
      type: String,
      enum: ['MANDATORY', 'PREFERRED'],
      required: true,
    },
    gapStatus: {
      type: String,
      enum: [
        'FULLY_MET',
        'TRANSFERABLE_ADJACENT',
        'PROFICIENCY_DEFICIT',
        'MISSING',
      ],
      required: true,
    },
    evidenceState: {
      type: String,
      enum: ['EVIDENCED', 'NOT_EVIDENCED_IN_CV', 'CONFIRMED_MISSING'],
      required: true,
    },
    targetLevel: {
      type: String,
      enum: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'],
      required: true,
    },
    actualLevel: {
      type: String,
      enum: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT'],
      default: null,
    },
    severity: {
      type: String,
      enum: ['CRITICAL', 'MODERATE', 'MINOR'],
      default: null,
    },
    rampUp: {
      type: String,
      enum: ['SHORT', 'MEDIUM', 'LONG'],
      default: null,
    },
    evidence: { type: [evidenceReferenceSchema], default: [] },
    rationale: { type: String, required: true, trim: true, maxlength: 2000 },
    verificationQuestion: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
  },
  { _id: false, strict: 'throw' },
);

const storedCorrectionSchema = new Schema<SkillGapStoredCorrection>(
  {
    correctionId: { type: String, required: true, trim: true, maxlength: 128 },
    itemSkillName: { type: String, trim: true, maxlength: 160, default: null },
    field: {
      type: String,
      enum: ['gapStatus', 'evidenceState', 'targetLevel', 'actualLevel'],
      required: true,
    },
    previousValue: { type: String, default: null },
    correctedValue: { type: String, default: null },
    source: {
      type: String,
      enum: ['CANDIDATE', 'RECRUITER', 'HIRING_MANAGER', 'ADMIN'],
      required: true,
    },
    reviewerId: { type: String, required: true, trim: true, maxlength: 128 },
    correctedAt: { type: Date, required: true },
  },
  { _id: false, strict: 'throw' },
);

function requiredUnlessErased(this: SkillGapReportRecord): boolean {
  return !this.isErased;
}

export const skillGapReportSchema = new Schema<SkillGapReportRecord>(
  {
    schemaVersion: {
      type: String,
      enum: [skillGapContractVersion],
      required: true,
      default: skillGapContractVersion,
    },
    tenantId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
      immutable: true,
    },
    applicationId: { type: String, trim: true, maxlength: 128, default: null },
    candidateId: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
      required: requiredUnlessErased,
    },
    jobId: { type: String, required: true, trim: true, maxlength: 128 },
    requirementVersion: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
      immutable: true,
    },
    idempotencyKey: { type: String, required: true, trim: true, maxlength: 256 },
    readinessScore: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
      required: requiredUnlessErased,
    },
    readinessTier: {
      type: String,
      enum: [
        'ROLE_READY',
        'NEAR_READY_TRAINABLE',
        'DEVELOPING_FIT',
        'SIGNIFICANT_GAP',
      ],
      default: null,
      required: requiredUnlessErased,
    },
    mandatoryCoveragePct: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
      required: requiredUnlessErased,
    },
    preferredCoveragePct: {
      type: Number,
      min: 0,
      max: 100,
      default: null,
      required: requiredUnlessErased,
    },
    recruiterTrainabilityBrief: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: null,
    },
    candidateGrowthReport: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: null,
    },
    criticalCount: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    moderateCount: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    minorCount: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
    candidateVisibleAt: { type: Date, default: null },
    isOutdated: { type: Boolean, required: true, default: false },
    isErased: { type: Boolean, required: true, default: false },
    erasedAt: { type: Date, default: null },
    items: { type: [skillGapItemSchema], default: [] },
    corrections: { type: [storedCorrectionSchema], default: [] },
  },
  {
    collection: SKILL_GAP_REPORT_COLLECTION,
    timestamps: true,
    versionKey: false,
  },
);

skillGapReportSchema.pre('validate', function () {
  if (!this.isErased) {
    if (this.erasedAt !== null) {
      this.invalidate('erasedAt', 'Non-erased reports cannot have an erasure timestamp');
    }
    return;
  }

  if (this.candidateId !== null) {
    this.invalidate('candidateId', 'Erased reports cannot retain candidate identifiers');
  }
  if (this.applicationId !== null) {
    this.invalidate('applicationId', 'Erased reports cannot retain application identifiers');
  }
  if (
    this.readinessScore !== null ||
    this.readinessTier !== null ||
    this.mandatoryCoveragePct !== null ||
    this.preferredCoveragePct !== null
  ) {
    this.invalidate('readinessScore', 'Erased reports retain anonymous counts only');
  }
  if (this.candidateVisibleAt !== null || !this.erasedAt) {
    this.invalidate('erasedAt', 'Erased reports require an erasure timestamp and no visibility date');
  }
  if (
    typeof this.idempotencyKey !== 'string' ||
    !this.idempotencyKey.startsWith('erased:')
  ) {
    this.invalidate('idempotencyKey', 'Erased reports require a non-identifying key');
  }
  if (this.items.length > 0) {
    this.invalidate('items', 'Erased reports cannot retain candidate evidence');
  }
  this.corrections.forEach((correction, index) => {
    if (
      correction.itemSkillName !== null ||
      correction.previousValue !== null ||
      correction.correctedValue !== null
    ) {
      this.invalidate(
        `corrections.${index}`,
        'Erased reports can retain correction audit metadata only',
      );
    }
  });
});

skillGapReportSchema.index(
  { tenantId: 1, idempotencyKey: 1 },
  { unique: true, name: SKILL_GAP_IDEMPOTENCY_INDEX },
);
skillGapReportSchema.index(
  { tenantId: 1, _id: 1 },
  { name: SKILL_GAP_TENANT_REPORT_INDEX },
);
skillGapReportSchema.index(
  { tenantId: 1, candidateId: 1, jobId: 1, createdAt: -1 },
  {
    name: SKILL_GAP_CANDIDATE_JOB_INDEX,
    partialFilterExpression: { candidateId: { $type: 'string' }, isErased: false },
  },
);
skillGapReportSchema.index(
  { tenantId: 1, applicationId: 1, createdAt: -1 },
  {
    name: SKILL_GAP_APPLICATION_INDEX,
    partialFilterExpression: { applicationId: { $type: 'string' }, isErased: false },
  },
);
skillGapReportSchema.index(
  { tenantId: 1, jobId: 1, requirementVersion: 1, isOutdated: 1 },
  { name: SKILL_GAP_REQUIREMENT_VERSION_INDEX },
);

export const SkillGapReportModel: Model<SkillGapReportRecord> =
  (mongoose.models.SkillGapReport as Model<SkillGapReportRecord> | undefined) ??
  mongoose.model<SkillGapReportRecord>(
    'SkillGapReport',
    skillGapReportSchema,
    SKILL_GAP_REPORT_COLLECTION,
  );
