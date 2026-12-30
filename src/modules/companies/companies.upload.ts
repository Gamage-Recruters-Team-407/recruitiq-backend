// DEV-05 | companies | upload (Employer Logo & Banner Multer Middleware)
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "./companies.types";

export type BrandingAssetType = "logo" | "banner";

const ALLOWED_MIME_TYPES: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
};

const MAX_FILE_SIZE_BYTES: Record<BrandingAssetType, number> = {
  logo: 2 * 1024 * 1024, // 2 MB
  banner: 5 * 1024 * 1024, // 5 MB
};

export const BRANDING_UPLOAD_DIR = path.resolve(
  process.cwd(),
  "uploads",
  "branding"
);

function ensureUploadDir(): void {
  if (!fs.existsSync(BRANDING_UPLOAD_DIR)) {
    fs.mkdirSync(BRANDING_UPLOAD_DIR, { recursive: true });
  }
}

export function deleteLocalBrandingFile(fileUrl?: string | null): void {
  if (!fileUrl || !fileUrl.startsWith("/uploads/branding/")) {
    return;
  }

  const fileName = path.basename(fileUrl);
  const fullPath = path.join(BRANDING_UPLOAD_DIR, fileName);

  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {
      // Best-effort cleanup of replaced branding assets
    });
  }
}

function createUploader(assetType: BrandingAssetType) {
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureUploadDir();
      cb(null, BRANDING_UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
      const rawId = Array.isArray(req.params.id)
        ? req.params.id[0] || "company"
        : req.params.id || "company";
      const safeCompanyId = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
      const ext = ALLOWED_MIME_TYPES[file.mimetype] || ".png";
      cb(null, `${safeCompanyId}-${assetType}-${Date.now()}${ext}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: MAX_FILE_SIZE_BYTES[assetType],
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME_TYPES[file.mimetype]) {
        cb(
          new Error(
            "Invalid file format. Only PNG, JPG, and WebP images are allowed."
          )
        );
        return;
      }
      cb(null, true);
    },
  }).single("file");
}

export function handleBrandingUpload(assetType: BrandingAssetType) {
  const uploadSingle = createUploader(assetType);

  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    uploadSingle(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }

      if (err instanceof multer.MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          const maxMb = MAX_FILE_SIZE_BYTES[assetType] / (1024 * 1024);
          res.status(400).json({
            success: false,
            message: `File is too large. Maximum allowed size for ${assetType} is ${maxMb} MB.`,
          });
          return;
        }

        res.status(400).json({
          success: false,
          message: `Upload error: ${err.message}`,
        });
        return;
      }

      const message =
        err instanceof Error ? err.message : "Invalid image upload";
      res.status(400).json({
        success: false,
        message,
      });
    });
  };
}
