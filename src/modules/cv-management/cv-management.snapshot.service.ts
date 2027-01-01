// DEV-08 | cv-management | CVSnapshot service (SRS FR-CND-006)
//
// Used by DEV-13 (job applications):
//   import { cvSnapshotService } from "../cv-management/cv-management.snapshot.service";
//
//   const applicationId = new mongoose.Types.ObjectId();
//   const snapshot = await cvSnapshotService.createForApplication({
//     cvDocumentId, userId: req.user.id, applicationId, session,
//   });
//   await JobApplication.create([{ _id: applicationId, cvSnapshotId: snapshot.snapshotId, cvDocumentId, ... }], { session });
//
// Errors (AppError): CV_NOT_FOUND 404, CV_NOT_VERIFIED 409, CV_ARCHIVED 409.
import { Types, type ClientSession } from "mongoose";
import { AppError } from "../../utils/errors";
import type { ICvDocument } from "./cv-management.model";
import type { ParsedProfile } from "./cv-management.profile";
import type { ICvSnapshot } from "./cv-management.snapshot.model";
import { cvSnapshotRepository } from "./cv-management.snapshot.repository";
import { copyStored, readDecrypted, removeStored } from "./cv-management.storage";
import type { CvHistoryDto, CvHistoryEventDto, CvSnapshotDetailDto, CvSnapshotSummaryDto } from "./cv-management.types";

export interface CreateSnapshotInput {
  cvDocumentId: string | Types.ObjectId;
  userId: string; // req.user.id of the candidate who is applying
  applicationId: string | Types.ObjectId; // the JobApplication _id you are about to save
  session?: ClientSession | null; // pass your transaction session so both saves succeed or fail together
}

export interface CreatedSnapshot {
  snapshotId: string;
  cvDocumentId: string;
  versionName: string;
  createdAt: string;
}

const cvNotFound = () => new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
const snapshotNotFound = () => new AppError("We couldn't find this locked copy.", 404, "SNAPSHOT_NOT_FOUND");
const iso = (d: Date) => new Date(d).toISOString();

function isId(v: unknown): v is string | Types.ObjectId {
  return (typeof v === "string" || v instanceof Types.ObjectId) && Types.ObjectId.isValid(String(v));
}

export function toSnapshotSummary(s: ICvSnapshot): CvSnapshotSummaryDto {
  const profile = s.parsedProfile;
  return {
    id: String(s._id),
    createdAt: iso(s.createdAt),
    versionName: s.versionName,
    originalFileName: s.file.originalFileName,
    fileType: s.file.fileType,
    verifiedAt: iso(s.verifiedAt),
    skillCount: profile?.skills?.length ?? 0,
    experienceCount: profile?.workExperience?.length ?? 0,
    source: s.source.type,
    // Job title and company live in DEV-13's JobApplication; filled in once that lookup is agreed
    application: s.source.applicationId
      ? { id: String(s.source.applicationId), reference: null, jobTitle: null, companyName: null }
      : null,
  };
}

function toSnapshotDetail(s: ICvSnapshot): CvSnapshotDetailDto {
  return { ...toSnapshotSummary(s), cvDocumentId: String(s.cvDocumentId), profile: s.parsedProfile };
}

async function fileOf(s: ICvSnapshot): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
  try {
    const buffer = await readDecrypted({ key: s.file.storageKey, iv: s.file.iv, authTag: s.file.authTag });
    return { buffer, mimeType: s.file.mimeType, fileName: s.file.originalFileName };
  } catch {
    throw new AppError("We couldn't open this locked copy.", 500, "SNAPSHOT_FILE_UNAVAILABLE");
  }
}

const sameProfile = (a: ParsedProfile | null, b: ParsedProfile | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function buildEvents(cv: ICvDocument, snapshots: ICvSnapshot[]): CvHistoryEventDto[] {
  const events: CvHistoryEventDto[] = [{ type: "UPLOADED", at: iso(cv.createdAt) }];
  if (cv.parsingStatus === "FAILED") events.push({ type: "PARSE_FAILED", at: iso(cv.updatedAt) });
  else if (cv.parsedAt) events.push({ type: "PARSED", at: iso(cv.parsedAt), confidence: cv.confidence ?? null });
  if (cv.verifiedAt) events.push({ type: "VERIFIED", at: iso(cv.verifiedAt) });
  // A draft only matters if it is newer than the last verify
  if (cv.draftSavedAt && (!cv.verifiedAt || new Date(cv.draftSavedAt) > new Date(cv.verifiedAt))) {
    events.push({ type: "DRAFT_SAVED", at: iso(cv.draftSavedAt) });
  }
  for (const s of snapshots) {
    events.push({ type: "APPLIED", at: iso(s.createdAt), snapshotId: String(s._id), jobTitle: null, companyName: null });
  }
  return events.sort((a, b) => b.at.localeCompare(a.at));
}

export const cvSnapshotService = {
  /**
   * DEV-13: call this when a candidate submits an application.
   * Copies the CV file and its verified details into a locked CVSnapshot.
   * Calling it again with the same applicationId returns the existing snapshot.
   */
  async createForApplication(input: CreateSnapshotInput): Promise<CreatedSnapshot> {
    const { cvDocumentId, userId, applicationId, session } = input;
    if (!isId(cvDocumentId) || !userId) throw cvNotFound();
    if (!isId(applicationId)) throw new AppError("A valid applicationId is required.", 400, "VALIDATION_ERROR");

    const existing = await cvSnapshotRepository.findByApplication(String(applicationId), session);
    if (existing) {
      if (existing.userId !== userId || String(existing.cvDocumentId) !== String(cvDocumentId)) {
        throw new AppError("This application already has a different CV attached.", 409, "SNAPSHOT_EXISTS");
      }
      return { snapshotId: String(existing._id), cvDocumentId: String(existing.cvDocumentId), versionName: existing.versionName, createdAt: iso(existing.createdAt) };
    }

    const cv = await cvSnapshotRepository.findCv(String(cvDocumentId), userId, session);
    if (!cv) throw cvNotFound();
    if (cv.status === "ARCHIVED") throw new AppError("This CV is archived. Restore it in My CVs before applying with it.", 409, "CV_ARCHIVED");
    if (cv.parsingStatus !== "VERIFIED" || !cv.reviewedProfile || !cv.verifiedAt) {
      throw new AppError("Check and verify this CV in My CVs before applying with it.", 409, "CV_NOT_VERIFIED");
    }

    // The snapshot gets its own copy of the file, so it survives CV deletion
    const storageKey = await copyStored(cv.storage.key, userId);
    try {
      const created = await cvSnapshotRepository.create(
        {
          userId: cv.userId,
          candidateId: cv.candidateId ?? null,
          tenantScopeId: cv.tenantScopeId ?? null,
          cvDocumentId: cv._id,
          versionName: cv.versionName,
          file: {
            storageKey,
            iv: cv.storage.iv,
            authTag: cv.storage.authTag,
            fileSha256: cv.fileSha256,
            originalFileName: cv.originalFileName,
            mimeType: cv.mimeType,
            fileType: cv.fileType,
            fileSize: cv.fileSize,
          },
          parsedProfile: structuredClone(cv.reviewedProfile),
          verifiedAt: cv.verifiedAt,
          source: { type: "APPLICATION", applicationId: new Types.ObjectId(String(applicationId)) },
        },
        session
      );
      return { snapshotId: String(created._id), cvDocumentId: String(cv._id), versionName: created.versionName, createdAt: iso(created.createdAt) };
    } catch (err) {
      await removeStored(storageKey).catch(() => undefined);
      throw err;
    }
  },

  /**
   * DEV-13: details of a snapshot for the recruiter's application view.
   * Check that the recruiter may see this application BEFORE calling this.
   */
  async getForApplication(snapshotId: string): Promise<CvSnapshotDetailDto> {
    if (!isId(snapshotId)) throw snapshotNotFound();
    const s = await cvSnapshotRepository.findById(snapshotId);
    if (!s) throw snapshotNotFound();
    return toSnapshotDetail(s);
  },

  /** DEV-13: the snapshot's file (decrypted). Check access BEFORE calling this. */
  async getFileForApplication(snapshotId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    if (!isId(snapshotId)) throw snapshotNotFound();
    const s = await cvSnapshotRepository.findById(snapshotId);
    if (!s) throw snapshotNotFound();
    return fileOf(s);
  },

  // ---------- Candidate's own views ----------

  /** GET /api/cv/:id/versions */
  async getHistory(cvId: string, userId: string, cvDto: CvHistoryDto["cv"], cv: ICvDocument): Promise<CvHistoryDto> {
    const snapshots = await cvSnapshotRepository.listByCv(cvId, userId);
    return {
      cv: cvDto,
      events: buildEvents(cv, snapshots),
      snapshots: snapshots.map(toSnapshotSummary),
      changedSinceLastSnapshot: snapshots.length > 0 && !sameProfile(cv.reviewedProfile, snapshots[0].parsedProfile),
    };
  },

  /** GET /api/cv/snapshots/:id (owner only) */
  async getOwned(snapshotId: string, userId: string): Promise<CvSnapshotDetailDto> {
    if (!isId(snapshotId)) throw snapshotNotFound();
    const s = await cvSnapshotRepository.findOwned(snapshotId, userId);
    if (!s) throw snapshotNotFound();
    return toSnapshotDetail(s);
  },

  /** GET /api/cv/snapshots/:id/preview (owner only) */
  async getOwnedFile(snapshotId: string, userId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    if (!isId(snapshotId)) throw snapshotNotFound();
    const s = await cvSnapshotRepository.findOwned(snapshotId, userId);
    if (!s) throw snapshotNotFound();
    return fileOf(s);
  },
};