// DEV-08 | cv-management | controller
// Errors are thrown as AppError; Express 5 passes them to the global errorHandler,
// which replies with { message, code }.
import type { Response } from "express";
import type { AuthenticatedRequest } from "../../middlewares/auth.middleware";
import { AppError } from "../../utils/errors";
import { cvService } from "./cv-management.service";
import { cvSnapshotService } from "./cv-management.snapshot.service";
import { parseSaveReviewBody } from "./cv-management.profile";
import { parseCvId, parseRenameBody, parseUploadBody } from "./cv-management.validation";

function currentUserId(req: AuthenticatedRequest): string {
  if (!req.user?.id) throw new AppError("Authentication required", 401, "UNAUTHORIZED");
  return req.user.id;
}

type FileOut = { buffer: Buffer; mimeType: string; fileName: string };

function writeFile(res: Response, file: FileOut, disposition: "inline" | "attachment"): void {
  const asciiName = file.fileName.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
  res.setHeader("Content-Type", file.mimeType);
  res.setHeader("Content-Length", String(file.buffer.length));
  res.setHeader("Content-Disposition", `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.status(200).end(file.buffer);
}

async function sendFile(req: AuthenticatedRequest, res: Response, disposition: "inline" | "attachment"): Promise<void> {
  writeFile(res, await cvService.getFile(parseCvId(req.params.id), currentUserId(req)), disposition);
}

const snapshotIdOf = (req: AuthenticatedRequest) => String(Array.isArray(req.params.snapshotId) ? req.params.snapshotId[0] : req.params.snapshotId);

export const cvController = {
  // GET /api/cv
  async listMyCvs(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.listMyCvs(currentUserId(req));
    res.status(200).json({ success: true, message: "CVs retrieved successfully", data });
  },

  // POST /api/cv/upload  (multipart/form-data: file, versionName, isPrimary)
  async uploadCv(req: AuthenticatedRequest, res: Response): Promise<void> {
    const userId = currentUserId(req);
    const body = parseUploadBody(req.body);
    if (!req.file) {
      throw new AppError("Choose a CV file to upload (form field 'file').", 400, "FILE_REQUIRED");
    }
    const data = await cvService.uploadCv({
      userId,
      versionName: body.versionName,
      isPrimary: body.isPrimary,
      originalFileName: req.file.originalname,
      buffer: req.file.buffer,
    });
    res.status(201).json({ success: true, message: "CV uploaded. AI will read it shortly.", data });
  },

  // GET /api/cv/:id/review
  async getReview(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.getReview(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV review retrieved successfully", data });
  },

  // PATCH /api/cv/:id/parsed-data  (save draft)
  async saveDraft(req: AuthenticatedRequest, res: Response): Promise<void> {
    const id = parseCvId(req.params.id);
    const data = await cvService.saveDraft(id, currentUserId(req), parseSaveReviewBody(req.body));
    res.status(200).json({ success: true, message: "Draft saved", data });
  },

  // POST /api/cv/:id/verify
  async verify(req: AuthenticatedRequest, res: Response): Promise<void> {
    const id = parseCvId(req.params.id);
    const data = await cvService.verify(id, currentUserId(req), parseSaveReviewBody(req.body));
    res.status(200).json({ success: true, message: "CV verified", data });
  },

  // PATCH /api/cv/:id  (rename)
  async rename(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.rename(parseCvId(req.params.id), currentUserId(req), parseRenameBody(req.body));
    res.status(200).json({ success: true, message: "CV renamed", data });
  },

  // POST /api/cv/:id/primary
  async makePrimary(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.makePrimary(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "Primary CV updated", data });
  },

  // POST /api/cv/:id/archive
  async archive(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.archive(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV archived", data });
  },

  // POST /api/cv/:id/restore
  async restore(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.restore(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV restored", data });
  },

  // DELETE /api/cv/:id
  async remove(req: AuthenticatedRequest, res: Response): Promise<void> {
    await cvService.remove(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV deleted", data: null });
  },

  // GET /api/cv/:id/download  (same file as preview, saved instead of shown)
  async download(req: AuthenticatedRequest, res: Response): Promise<void> {
    await sendFile(req, res, "attachment");
  },

  // GET /api/cv/:id/preview  (the original file, owner only)
  async preview(req: AuthenticatedRequest, res: Response): Promise<void> {
    await sendFile(req, res, "inline");
  },

  // GET /api/cv/:id/versions
  async history(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.getHistory(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV history retrieved successfully", data });
  },

  // GET /api/cv/snapshots/:snapshotId  (locked copy, owner only)
  async snapshot(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvSnapshotService.getOwned(snapshotIdOf(req), currentUserId(req));
    res.status(200).json({ success: true, message: "Locked copy retrieved successfully", data });
  },

  // GET /api/cv/snapshots/:snapshotId/preview  (locked copy file, owner only)
  async snapshotPreview(req: AuthenticatedRequest, res: Response): Promise<void> {
    writeFile(res, await cvSnapshotService.getOwnedFile(snapshotIdOf(req), currentUserId(req)), "inline");
  },

  // GET /api/cv/:id/status
  async getStatus(req: AuthenticatedRequest, res: Response): Promise<void> {
    const data = await cvService.getStatus(parseCvId(req.params.id), currentUserId(req));
    res.status(200).json({ success: true, message: "CV status retrieved successfully", data });
  },
};