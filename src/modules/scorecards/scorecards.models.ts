// src/modules/scorecards/scorecards.models.ts
// DEV-21: MongoDB (Mongoose) Schemas for Scorecards & Interview Questions
import mongoose, { Schema, Document, Model } from "mongoose";

const cleanJsonTransform = {
  virtuals: true,
  versionKey: false,
  transform: (_doc: any, ret: any) => {
    ret.id = ret._id.toString();
    return ret;
  },
};

export interface ICompetencyRating {
  competency: string;
  rating: number;
  justification: string;
}

export interface ISkillGapVerification {
  skillName: string;
  severity: "CRITICAL" | "MODERATE" | "MINOR" | string;
  evidence?: string;
  status: "VERIFIED" | "STILL_A_GAP" | "NOT_ASSESSED";
  notes?: string;
}

export type ScorecardStatus = "DRAFT" | "SUBMITTED";
export type HiringRecommendation = "STRONG_HIRE" | "HIRE" | "NO_HIRE" | "STRONG_NO_HIRE";

export interface IInterviewScorecard extends Document {
  interviewId: string;
  panelistId: string;
  candidateEvaluationId?: string | null;
  applicationId?: string | null;
  tenantId: string;
  competencyRatings: ICompetencyRating[];
  skillGapVerifications: ISkillGapVerification[];
  overallScore: number | null;
  recommendation: HiringRecommendation | null;
  finalComments: string;
  status: ScorecardStatus;
  isLocked: boolean;
  submittedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const CompetencyRatingSchema = new Schema<ICompetencyRating>(
  {
    competency: { type: String, required: true, trim: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    justification: { type: String, required: true, trim: true },
  },
  { _id: false }
);

const SkillGapVerificationSchema = new Schema<ISkillGapVerification>(
  {
    skillName: { type: String, required: true, trim: true },
    severity: { type: String, default: "MODERATE" },
    evidence: { type: String, default: "" },
    status: {
      type: String,
      enum: ["VERIFIED", "STILL_A_GAP", "NOT_ASSESSED"],
      default: "NOT_ASSESSED",
    },
    notes: { type: String, default: "" },
  },
  { _id: false }
);

const InterviewScorecardSchema = new Schema<IInterviewScorecard>(
  {
    interviewId: { type: String, required: true, index: true },
    panelistId: { type: String, required: true },
    candidateEvaluationId: { type: String, default: null },
    applicationId: { type: String, default: null, index: true },
    tenantId: { type: String, required: true, index: true },
    competencyRatings: { type: [CompetencyRatingSchema], default: [] },
    skillGapVerifications: { type: [SkillGapVerificationSchema], default: [] },
    overallScore: { type: Number, default: null },
    recommendation: {
      type: String,
      enum: ["STRONG_HIRE", "HIRE", "NO_HIRE", "STRONG_NO_HIRE", null],
      default: null,
    },
    finalComments: { type: String, default: "" },
    status: { type: String, enum: ["DRAFT", "SUBMITTED"], default: "DRAFT" },
    isLocked: { type: Boolean, default: false },
    submittedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    collection: "dev21_interview_scorecards",
    toJSON: cleanJsonTransform,
    toObject: cleanJsonTransform,
  }
);

InterviewScorecardSchema.index({ interviewId: 1, panelistId: 1 }, { unique: true });

export interface IInterviewQuestionBank extends Document {
  competencyCategory: string;
  skillName: string;
  difficultyLevel: "JUNIOR" | "MID" | "SENIOR";
  questionText: string;
  expectedRubric: string;
  isApproved: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const InterviewQuestionBankSchema = new Schema<IInterviewQuestionBank>(
  {
    competencyCategory: { type: String, required: true, trim: true },
    skillName: { type: String, required: true, trim: true, index: true },
    difficultyLevel: { type: String, enum: ["JUNIOR", "MID", "SENIOR"], default: "MID" },
    questionText: { type: String, required: true },
    expectedRubric: { type: String, required: true },
    isApproved: { type: Boolean, default: true, index: true },
  },
  {
    timestamps: true,
    collection: "dev21_interview_question_bank",
    toJSON: cleanJsonTransform,
    toObject: cleanJsonTransform,
  }
);

export type QuestionSource = "AI_GENERATED" | "BANK_FALLBACK" | "CUSTOM_EDITED";

export interface IInterviewQuestion extends Document {
  interviewId: string;
  tenantId: string;
  questionText: string;
  category: string;
  targetSkillGap: string | null;
  evidenceUsed: string | null;
  expectedRubric: string | null;
  source: QuestionSource;
  isEdited: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const InterviewQuestionSchema = new Schema<IInterviewQuestion>(
  {
    interviewId: { type: String, required: true, index: true },
    tenantId: { type: String, required: true, default: "tenant-team407-001", index: true },
    questionText: { type: String, required: true },
    category: { type: String, default: "Technical" },
    targetSkillGap: { type: String, default: null },
    evidenceUsed: { type: String, default: null },
    expectedRubric: { type: String, default: null },
    source: {
      type: String,
      enum: ["AI_GENERATED", "BANK_FALLBACK", "CUSTOM_EDITED"],
      default: "AI_GENERATED",
    },
    isEdited: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    collection: "dev21_interview_questions",
    toJSON: cleanJsonTransform,
    toObject: cleanJsonTransform,
  }
);

export const InterviewScorecard: Model<IInterviewScorecard> =
  mongoose.models.InterviewScorecard ||
  mongoose.model<IInterviewScorecard>("InterviewScorecard", InterviewScorecardSchema);

export const InterviewQuestionBank: Model<IInterviewQuestionBank> =
  mongoose.models.InterviewQuestionBank ||
  mongoose.model<IInterviewQuestionBank>("InterviewQuestionBank", InterviewQuestionBankSchema);

export const InterviewQuestion: Model<IInterviewQuestion> =
  mongoose.models.InterviewQuestion ||
  mongoose.model<IInterviewQuestion>("InterviewQuestion", InterviewQuestionSchema);