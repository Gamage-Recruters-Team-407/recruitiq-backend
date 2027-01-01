// DEV-08 | cv-management | routes (mounted at /api/cv)
import { Router } from "express";
import { authenticate, authorize } from "../../middlewares/auth.middleware";
import { cvController } from "./cv-management.controller";
import { CV_CANDIDATE_ROLES } from "./cv-management.types";
import { handleCvUpload } from "./cv-management.upload";

const router = Router();

router.use(authenticate, authorize(...CV_CANDIDATE_ROLES));

// GET /api/cv — the logged-in candidate's CV versions
router.get("/", cvController.listMyCvs);

// GET /api/cv/snapshots/:snapshotId — a locked copy sent with an application (owner only)
router.get("/snapshots/:snapshotId", cvController.snapshot);
router.get("/snapshots/:snapshotId/preview", cvController.snapshotPreview);

// POST /api/cv/upload — upload a CV (PDF/DOCX, max 10 MB)
router.post("/upload", handleCvUpload, cvController.uploadCv);

// GET /api/cv/:id/status — AI parsing status
router.get("/:id/status", cvController.getStatus);

// GET /api/cv/:id/versions — version history + locked copies
router.get("/:id/versions", cvController.history);

// GET /api/cv/:id/review — CV + AI-extracted data + saved draft
router.get("/:id/review", cvController.getReview);

// GET /api/cv/:id/preview — original file (owner only, private)
router.get("/:id/preview", cvController.preview);

// PATCH /api/cv/:id/parsed-data — save corrections as a draft
router.patch("/:id/parsed-data", cvController.saveDraft);

// POST /api/cv/:id/verify — confirm and mark as Verified
router.post("/:id/verify", cvController.verify);

// GET /api/cv/:id/download — original file as a download (owner only)
router.get("/:id/download", cvController.download);

// PATCH /api/cv/:id — rename a version
router.patch("/:id", cvController.rename);

// POST /api/cv/:id/primary — make this the primary CV
router.post("/:id/primary", cvController.makePrimary);

// POST /api/cv/:id/archive | /restore — hide or bring back a version
router.post("/:id/archive", cvController.archive);
router.post("/:id/restore", cvController.restore);

// DELETE /api/cv/:id — delete (blocked while used in an application)
router.delete("/:id", cvController.remove);

export default router;