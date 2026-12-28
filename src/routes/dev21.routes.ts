// src/routes/dev21.routes.ts
import { Router } from "express";
import { dev21MockAuthMiddleware } from "../adapters/dev21.dependencies";
import {
  getMyDev21Overview,
  getInterviewQuestions,
  regenerateInterviewQuestions,
  editInterviewQuestion,
  createScorecard,
  updateScorecard,
  submitScorecard,
  getFeedbackSummary,
} from "../controllers/dev21.scorecard.controller";

const router = Router();

// Auto-Sync Auth Middleware (Uses DEV-04 JWT automatically when present; falls back to mock headers)
router.use(dev21MockAuthMiddleware);

// Interviewer Listing Overview
router.get("/scorecards/me", getMyDev21Overview);

// AI Interview Questions
router.get("/interviews/:id/questions", getInterviewQuestions);
router.post("/interviews/:id/questions/regenerate", regenerateInterviewQuestions);
router.patch("/interviews/:id/questions/:questionId", editInterviewQuestion);

// Structured Interview Scorecards
router.post("/interviews/:id/scorecards", createScorecard);
router.patch("/scorecards/:id", updateScorecard);
router.post("/scorecards/:id/submit", submitScorecard);

// Consolidated Panel Feedback Summary (feeds DEV-14)
router.get("/interviews/:id/feedback-summary", getFeedbackSummary);

export default router;