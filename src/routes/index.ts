import { Router } from "express";
import scorecardsRoutes from "../modules/scorecards/scorecards.routes";

const router = Router();
router.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "recruitiq-backend" });
});

// DEV-21: Interview Scorecards & AI Interview Questions
router.use(scorecardsRoutes);

export default router;