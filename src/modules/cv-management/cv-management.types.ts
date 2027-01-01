// DEV-08 | cv-management | types
import type { UserRole } from "../users/users.types";
import type { ParsedProfile } from "./cv-management.profile";

// Roles allowed to manage their own CVs.
// Check this matches DEV-04's UserRole in users.types.ts (candidate role name).
export const CV_CANDIDATE_ROLES: UserRole[] = ["JOB_SEEKER"];

// SRS 8.4 parsing lifecycle
export const CV_PARSING_STATUSES = ["QUEUED", "PROCESSING", "PENDING_REVIEW", "PARTIAL", "VERIFIED", "FAILED"] as const;
export type CvParsingStatus = (typeof CV_PARSING_STATUSES)[number];

// Document lifecycle (archived / deleted versions don't count toward the limit)
export const CV_RECORD_STATUSES = ["ACTIVE", "ARCHIVED", "DELETED"] as const;
export type CvRecordStatus = (typeof CV_RECORD_STATUSES)[number];

export const CV_FILE_TYPES = ["PDF", "DOCX"] as const;
export type CvFileType = (typeof CV_FILE_TYPES)[number];

export const CV_SCAN_STATUSES = ["CLEAN", "NOT_CONFIGURED"] as const;
export type CvScanStatus = (typeof CV_SCAN_STATUSES)[number];

export const CV_MIME_TYPES: Record<CvFileType, string> = {
  PDF: "application/pdf",
  DOCX: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

export const CV_MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB (SRS FR-CND-001)

/** Below this AI confidence a field is highlighted for the candidate to check. Configurable, default 0.70. */
export function cvLowConfidenceThreshold(): number {
  const n = Number(process.env.CV_LOW_CONFIDENCE_THRESHOLD);
  return n > 0 && n < 1 ? n : 0.7;
}

/** Max active CV versions per candidate. Configurable, default 5. */
export function cvMaxVersions(): number {
  const n = Number(process.env.CV_MAX_VERSIONS);
  return Number.isInteger(n) && n > 0 ? n : 5;
}

// What the frontend receives (never includes storage keys or hashes)
export interface CvDocumentDto {
  id: string;
  versionName: string;
  originalFileName: string;
  fileType: CvFileType;
  fileSize: number;
  isPrimary: boolean;
  parsingStatus: CvParsingStatus;
  confidence: number | null;
  status: "ACTIVE" | "ARCHIVED";
  usedInApplications: number; // from CVSnapshot (DEV-13 applications)
  ocrUsed: boolean | null; // set by the parser for scanned CVs
  createdAt: string;
  updatedAt: string;
}

export interface CvListDto {
  items: CvDocumentDto[]; // active versions (count toward the limit)
  archived: CvDocumentDto[];
  limit: number;
}

export interface CvStatusDto {
  id: string;
  parsingStatus: CvParsingStatus;
  confidence: number | null;
  errorMessage: string | null;
  updatedAt: string;
}

export interface UploadCvInput {
  userId: string;
  versionName: string;
  isPrimary: boolean;
  originalFileName: string;
  buffer: Buffer;
}

// GET /api/cv/:id/review
export interface CvReviewDto {
  cv: CvDocumentDto;
  profile: ParsedProfile;
  aggregateConfidence: number | null;
  parserModelVersion: string | null;
  lowConfidenceThreshold: number;
  extractedAt: string | null;
  verifiedAt: string | null;
  draftSavedAt: string | null;
  reviewedFields: string[];
}


// ---------- Version history + locked copies (SRS FR-CND-006) ----------

export type CvHistoryEventType = "UPLOADED" | "PARSED" | "PARSE_FAILED" | "DRAFT_SAVED" | "VERIFIED" | "APPLIED";

export interface CvHistoryEventDto {
  type: CvHistoryEventType;
  at: string;
  confidence?: number | null;
  snapshotId?: string | null;
  jobTitle?: string | null;
  companyName?: string | null;
}

export interface CvSnapshotSummaryDto {
  id: string;
  createdAt: string;
  versionName: string;
  originalFileName: string;
  fileType: CvFileType;
  verifiedAt: string;
  skillCount: number;
  experienceCount: number;
  source: "APPLICATION" | "BULK_INGESTION";
  application: { id: string; reference: string | null; jobTitle: string | null; companyName: string | null } | null;
}

export interface CvSnapshotDetailDto extends CvSnapshotSummaryDto {
  cvDocumentId: string;
  profile: ParsedProfile;
}

// GET /api/cv/:id/versions
export interface CvHistoryDto {
  cv: CvDocumentDto;
  events: CvHistoryEventDto[];
  snapshots: CvSnapshotSummaryDto[];
  changedSinceLastSnapshot: boolean;
}