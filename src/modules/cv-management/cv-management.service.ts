// DEV-08 | cv-management | service
import crypto from "node:crypto";
import { AppError } from "../../utils/errors";
import { sampleParsedProfile } from "./cv-management.fake-parser";
import { checkCvFile, safeFileName } from "./cv-management.file-check";
import type { ICvDocument } from "./cv-management.model";
import { cvRepository } from "./cv-management.repository";
import { cvSnapshotService } from "./cv-management.snapshot.service";
import { scanForMalware } from "./cv-management.scanner";
import { emptyProfile, findBlockingProblems, type SaveReviewBody } from "./cv-management.profile";
import { readDecrypted, removeStored, saveEncrypted } from "./cv-management.storage";
import {
  CV_MIME_TYPES,
  cvLowConfidenceThreshold,
  cvMaxVersions,
  type CvHistoryDto,
  type CvReviewDto,
  type CvDocumentDto,
  type CvListDto,
  type CvStatusDto,
  type UploadCvInput,
} from "./cv-management.types";

export function toCvDto(doc: ICvDocument, usedInApplications = 0): CvDocumentDto {
  return {
    id: String(doc._id),
    versionName: doc.versionName,
    originalFileName: doc.originalFileName,
    fileType: doc.fileType,
    fileSize: doc.fileSize,
    isPrimary: doc.isPrimary,
    parsingStatus: doc.parsingStatus,
    confidence: doc.confidence ?? null,
    status: doc.status === "ARCHIVED" ? "ARCHIVED" : "ACTIVE",
    usedInApplications,
    ocrUsed: doc.ocrUsed ?? null,
    createdAt: new Date(doc.createdAt).toISOString(),
    updatedAt: new Date(doc.updatedAt).toISOString(),
  };
}

const notFound = () => new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");

async function findManageable(cvId: string, userId: string): Promise<ICvDocument> {
  const doc = await cvRepository.findOwned(cvId, userId);
  if (!doc || (doc.status !== "ACTIVE" && doc.status !== "ARCHIVED")) throw notFound();
  return doc;
}

async function withUsage(doc: ICvDocument): Promise<CvDocumentDto> {
  const counts = await cvRepository.countApplications([String(doc._id)]);
  return toCvDto(doc, counts.get(String(doc._id)) ?? 0);
}

/** When the primary CV leaves the active list, the newest other active CV becomes primary. */
async function promoteNextPrimary(userId: string, leavingId: string): Promise<void> {
  const next = await cvRepository.findNewestActive(userId, leavingId);
  if (next) await cvRepository.setPrimary(String(next._id), userId);
}

/**
 * Hands the CV to the AI parser (DEV-09).
 * Until DEV-09's queue is ready the CV stays QUEUED. For local testing,
 * CV_FAKE_PARSER=true moves it to PROCESSING and then PENDING_REVIEW.
 */
function queueForParsing(cvId: string): void {
  if (process.env.CV_FAKE_PARSER !== "true" || process.env.NODE_ENV === "production") return;
  setTimeout(() => {
    cvRepository.setParsing(cvId, { parsingStatus: "PROCESSING" }).catch(() => undefined);
  }, 3000).unref();
  setTimeout(() => {
    cvRepository
      .setParsing(cvId, {
        parsingStatus: "PENDING_REVIEW",
        confidence: 0.86,
        parsedAt: new Date(),
        parsedProfile: sampleParsedProfile(),
        parserModelVersion: "fake-parser-dev",
      })
      .catch(() => undefined);
  }, 8000).unref();
}

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

async function findReviewable(cvId: string, userId: string): Promise<ICvDocument> {
  const doc = await cvRepository.findOwned(cvId, userId);
  if (!doc || doc.status !== "ACTIVE") throw new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
  if (doc.parsingStatus === "QUEUED" || doc.parsingStatus === "PROCESSING") {
    throw new AppError("AI is still reading this CV. Try again in a moment.", 409, "CV_NOT_READY");
  }
  return doc;
}

function toReviewDto(doc: ICvDocument): CvReviewDto {
  return {
    cv: toCvDto(doc, 0),
    // the user's version if they saved one, otherwise what AI found, otherwise blank for manual entry
    profile: doc.reviewedProfile ?? doc.parsedProfile ?? emptyProfile(),
    aggregateConfidence: doc.confidence ?? null,
    parserModelVersion: doc.parserModelVersion ?? null,
    lowConfidenceThreshold: cvLowConfidenceThreshold(),
    extractedAt: iso(doc.parsedAt),
    verifiedAt: iso(doc.verifiedAt),
    draftSavedAt: iso(doc.draftSavedAt),
    reviewedFields: doc.reviewedFields ?? [],
  };
}

export const cvService = {
  async listMyCvs(userId: string): Promise<CvListDto> {
    const docs = await cvRepository.listByUser(userId);
    const counts = await cvRepository.countApplications(docs.map((d) => String(d._id)));
    const dto = (d: ICvDocument) => toCvDto(d, counts.get(String(d._id)) ?? 0);
    return {
      items: docs.filter((d) => d.status === "ACTIVE").map(dto),
      archived: docs.filter((d) => d.status === "ARCHIVED").map(dto),
      limit: cvMaxVersions(),
    };
  },

  // ---------- Version management (My CVs page) ----------

  /** GET /api/cv/:id/versions — timeline + locked copies sent with applications */
  async getHistory(cvId: string, userId: string): Promise<CvHistoryDto> {
    const doc = await findManageable(cvId, userId);
    return cvSnapshotService.getHistory(cvId, userId, await withUsage(doc), doc);
  },

  async rename(cvId: string, userId: string, versionName: string): Promise<CvDocumentDto> {
    await findManageable(cvId, userId);
    const doc = await cvRepository.rename(cvId, userId, versionName);
    if (!doc) throw notFound();
    return withUsage(doc);
  },

  async makePrimary(cvId: string, userId: string): Promise<CvDocumentDto> {
    const doc = await findManageable(cvId, userId);
    if (doc.status !== "ACTIVE") throw new AppError("Restore this CV before making it your primary CV.", 409, "CV_ARCHIVED");
    await cvRepository.setPrimary(cvId, userId);
    return withUsage({ ...doc, isPrimary: true });
  },

  async archive(cvId: string, userId: string): Promise<CvDocumentDto> {
    const doc = await findManageable(cvId, userId);
    if (doc.status === "ARCHIVED") return withUsage(doc);
    const wasPrimary = doc.isPrimary;
    const saved = await cvRepository.setStatus(cvId, userId, "ARCHIVED", false);
    if (!saved) throw notFound();
    if (wasPrimary) await promoteNextPrimary(userId, cvId);
    return withUsage(saved);
  },

  async restore(cvId: string, userId: string): Promise<CvDocumentDto> {
    const doc = await findManageable(cvId, userId);
    if (doc.status === "ACTIVE") return withUsage(doc);
    const limit = cvMaxVersions();
    if ((await cvRepository.countActiveByUser(userId)) >= limit) {
      throw new AppError(`You already have ${limit} active CVs. Archive one before restoring this.`, 409, "VERSION_LIMIT_REACHED");
    }
    const hasPrimary = (await cvRepository.listActiveByUser(userId)).some((d) => d.isPrimary);
    const saved = await cvRepository.setStatus(cvId, userId, "ACTIVE", !hasPrimary);
    if (!saved) throw notFound();
    return withUsage(saved);
  },

  /** Soft delete. Blocked while an application uses this CV (its snapshot keeps the file). */
  async remove(cvId: string, userId: string): Promise<void> {
    const doc = await findManageable(cvId, userId);
    const used = (await cvRepository.countApplications([cvId])).get(cvId) ?? 0;
    if (used > 0) {
      throw new AppError(
        `This CV is attached to ${used} application${used === 1 ? "" : "s"}, so it can't be deleted. You can archive it instead.`,
        409,
        "CV_IN_USE"
      );
    }
    const wasActivePrimary = doc.isPrimary && doc.status === "ACTIVE";
    await cvRepository.setStatus(cvId, userId, "DELETED", false);
    if (wasActivePrimary) await promoteNextPrimary(userId, cvId);
  },

  async uploadCv(input: UploadCvInput): Promise<CvDocumentDto> {
    const limit = cvMaxVersions();
    const activeCount = await cvRepository.countActiveByUser(input.userId);
    if (activeCount >= limit) {
      throw new AppError(`You can keep ${limit} CV versions. Archive or delete one in My CVs first.`, 409, "VERSION_LIMIT_REACHED");
    }

    const originalFileName = safeFileName(input.originalFileName);
    const fileType = checkCvFile(input.buffer, originalFileName);

    const fileSha256 = crypto.createHash("sha256").update(input.buffer).digest("hex");
    const duplicate = await cvRepository.findActiveDuplicate(input.userId, fileSha256);
    if (duplicate) {
      throw new AppError(`You already uploaded this file as "${duplicate.versionName}".`, 409, "DUPLICATE_CV");
    }

    const scanStatus = await scanForMalware(input.buffer);
    const stored = await saveEncrypted(input.userId, fileType === "PDF" ? "pdf" : "docx", input.buffer);

    const makePrimary = input.isPrimary || activeCount === 0; // first CV is always primary
    let created: ICvDocument;
    try {
      created = await cvRepository.create({
        userId: input.userId,
        candidateId: null,
        tenantScopeId: null,
        uploadedBy: input.userId,
        source: "CANDIDATE_UPLOAD",
        versionName: input.versionName,
        originalFileName,
        fileType,
        mimeType: CV_MIME_TYPES[fileType],
        fileSize: input.buffer.length,
        fileSha256,
        storage: { provider: "local", key: stored.key, encrypted: true, iv: stored.iv, authTag: stored.authTag },
        scanStatus,
        isPrimary: makePrimary,
      });
    } catch (err) {
      await removeStored(stored.key).catch(() => undefined); // don't leave an orphan file behind
      throw err;
    }

    if (makePrimary) await cvRepository.clearOtherPrimary(input.userId, String(created._id));
    queueForParsing(String(created._id));
    return toCvDto(created, 0);
  },

  // ---------- Review (SRS FR-CND-004) ----------

  async getReview(cvId: string, userId: string): Promise<CvReviewDto> {
    const doc = await findReviewable(cvId, userId);
    return toReviewDto(doc);
  },

  async saveDraft(cvId: string, userId: string, body: SaveReviewBody): Promise<CvReviewDto> {
    await findReviewable(cvId, userId);
    const saved = await cvRepository.saveDraft(cvId, userId, body.profile, body.reviewedFields);
    if (!saved) throw new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
    return toReviewDto(saved);
  },

  async verify(cvId: string, userId: string, body: SaveReviewBody): Promise<CvReviewDto> {
    await findReviewable(cvId, userId);
    const problems = findBlockingProblems(body.profile);
    if (problems.length) {
      throw new AppError(`Please fix these before verifying: ${problems.join(" ")}`, 422, "REVIEW_INCOMPLETE");
    }
    const saved = await cvRepository.markVerified(cvId, userId, body.profile, body.reviewedFields);
    if (!saved) throw new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
    // Next steps owned by other modules:
    //  - DEV-07: copy the verified profile into CandidateProfile
    //  - DEV-10: send new skill tags (skillId: null) to the taxonomy review queue
    return toReviewDto(saved);
  },

  /** Decrypted file for the owner's preview. Never served from a public URL. */
  async getFile(cvId: string, userId: string): Promise<{ buffer: Buffer; mimeType: string; fileName: string }> {
    const doc = await cvRepository.findOwned(cvId, userId);
    if (!doc || doc.status === "DELETED") throw notFound();
    try {
      const buffer = await readDecrypted(doc.storage);
      return { buffer, mimeType: doc.mimeType, fileName: doc.originalFileName };
    } catch {
      throw new AppError("We couldn't open this CV file.", 500, "CV_FILE_UNAVAILABLE");
    }
  },

  async getStatus(cvId: string, userId: string): Promise<CvStatusDto> {
    const doc = await cvRepository.findOwned(cvId, userId);
    if (!doc) throw new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
    return {
      id: String(doc._id),
      parsingStatus: doc.parsingStatus,
      confidence: doc.confidence ?? null,
      errorMessage: doc.errorMessage ?? null,
      updatedAt: new Date(doc.updatedAt).toISOString(),
    };
  },
};