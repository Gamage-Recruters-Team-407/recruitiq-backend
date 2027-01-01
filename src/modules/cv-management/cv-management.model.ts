// DEV-08 | cv-management | model
import { Schema, model, type Types } from "mongoose";
import {
  CV_FILE_TYPES,
  CV_PARSING_STATUSES,
  CV_RECORD_STATUSES,
  CV_SCAN_STATUSES,
  type CvFileType,
  type CvParsingStatus,
  type CvRecordStatus,
  type CvScanStatus,
} from "./cv-management.types";
import type { ParsedProfile } from "./cv-management.profile";

export interface ICvDocument {
  _id: Types.ObjectId;
  // Ownership
  userId: string; // DEV-04 user id (req.user.id)
  candidateId: string | null; // DEV-07 CandidateProfile id, filled in once that module exists
  tenantScopeId: string | null; // null = self-uploaded by the candidate
  uploadedBy: string;
  source: "CANDIDATE_UPLOAD" | "BULK_INGESTION";

  // File
  versionName: string;
  originalFileName: string;
  fileType: CvFileType;
  mimeType: string;
  fileSize: number;
  fileSha256: string; // hash of the original file, used to find duplicates
  storage: {
    provider: "local";
    key: string; // private path, never sent to the frontend
    encrypted: boolean;
    iv: string;
    authTag: string;
  };
  scanStatus: CvScanStatus;

  // State
  isPrimary: boolean;
  status: CvRecordStatus;
  parsingStatus: CvParsingStatus;
  confidence: number | null;
  errorMessage: string | null;
  parserModelVersion: string | null;
  ocrUsed: boolean | null;
  parsedAt: Date | null;
  verifiedAt: Date | null;

  // Review (SRS FR-CND-004): the AI result is kept as it was, the user's version is stored separately
  parsedProfile: ParsedProfile | null; // AI-extracted snapshot (written by DEV-09's parser)
  reviewedProfile: ParsedProfile | null; // user's draft / verified version
  reviewedFields: string[];
  draftSavedAt: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

const cvDocumentSchema = new Schema<ICvDocument>(
  {
    userId: { type: String, required: true, index: true },
    candidateId: { type: String, default: null, index: true },
    tenantScopeId: { type: String, default: null },
    uploadedBy: { type: String, required: true },
    source: { type: String, enum: ["CANDIDATE_UPLOAD", "BULK_INGESTION"], default: "CANDIDATE_UPLOAD" },

    versionName: { type: String, required: true, trim: true, maxlength: 60 },
    originalFileName: { type: String, required: true, trim: true, maxlength: 255 },
    fileType: { type: String, enum: CV_FILE_TYPES, required: true },
    mimeType: { type: String, required: true },
    fileSize: { type: Number, required: true },
    fileSha256: { type: String, required: true },
    storage: {
      provider: { type: String, enum: ["local"], default: "local" },
      key: { type: String, required: true },
      encrypted: { type: Boolean, default: true },
      iv: { type: String, required: true },
      authTag: { type: String, required: true },
    },
    scanStatus: { type: String, enum: CV_SCAN_STATUSES, required: true },

    isPrimary: { type: Boolean, default: false },
    status: { type: String, enum: CV_RECORD_STATUSES, default: "ACTIVE" },
    parsingStatus: { type: String, enum: CV_PARSING_STATUSES, default: "QUEUED" },
    confidence: { type: Number, min: 0, max: 1, default: null },
    errorMessage: { type: String, default: null },
    parserModelVersion: { type: String, default: null },
    ocrUsed: { type: Boolean, default: null },
    parsedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },

    parsedProfile: { type: Schema.Types.Mixed, default: null },
    reviewedProfile: { type: Schema.Types.Mixed, default: null },
    reviewedFields: { type: [String], default: [] },
    draftSavedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "cv_documents" }
);

cvDocumentSchema.index({ userId: 1, status: 1, createdAt: -1 });
cvDocumentSchema.index({ userId: 1, fileSha256: 1 });

export const CvDocument = model<ICvDocument>("CVDocument", cvDocumentSchema);