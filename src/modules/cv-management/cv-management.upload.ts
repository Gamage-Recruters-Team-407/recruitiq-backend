// DEV-08 | cv-management | upload (multer)
// Files are kept in memory (max 10 MB) so they can be checked, hashed and
// encrypted before anything is written to disk.
import multer from "multer";
import type { NextFunction, Request, Response } from "express";
import { AppError } from "../../utils/errors";
import { CV_MAX_FILE_BYTES } from "./cv-management.types";

const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: CV_MAX_FILE_BYTES, files: 1, fields: 5 },
}).single("file");

export function handleCvUpload(req: Request, res: Response, next: NextFunction): void {
  uploadSingle(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        return next(new AppError("This file is bigger than 10 MB.", 413, "FILE_TOO_LARGE"));
      }
      if (err.code === "LIMIT_UNEXPECTED_FILE" || err.code === "LIMIT_FILE_COUNT") {
        return next(new AppError("Send one CV file in the form field 'file'.", 400, "BAD_REQUEST"));
      }
      return next(new AppError(`Upload error: ${err.message}`, 400, "BAD_REQUEST"));
    }
    return next(err);
  });
}