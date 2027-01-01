// src/modules/scorecards/scorecards.routes.ts
// DEV-21 | scorecards | Express routes (per-route auth ONLY — NEVER root router.use!)
import { Router } from "express";
import { dev21AuthMiddleware } from "./scorecards.dependencies";
import {
  getMyDev21Overview,
  getInterviewQuestions,
  regenerateInterviewQuestions,
  editInterviewQuestion,
  createScorecard,
  updateScorecard,
  submitScorecard,
  getFeedbackSummary,
  getPanelScorecardSummary,
} from "./scorecards.controller";

const router = Router();

// Interviewer Listing Overview
router.get("/scorecards/me", dev21AuthMiddleware, getMyDev21Overview);

// AI Interview Questions (AI-SPEC-06)
router.get("/interviews/:id/questions", dev21AuthMiddleware, getInterviewQuestions);
router.post("/interviews/:id/questions/regenerate", dev21AuthMiddleware, regenerateInterviewQuestions);
router.patch("/interviews/:id/questions/:questionId", dev21AuthMiddleware, editInterviewQuestion);

// Structured Interview Scorecards
router.post("/interviews/:id/scorecards", dev21AuthMiddleware, createScorecard);
router.patch("/scorecards/:id", dev21AuthMiddleware, updateScorecard);
router.post("/scorecards/:id/submit", dev21AuthMiddleware, submitScorecard);

// Consolidated Panel Feedback Summary (feeds DEV-14 & DEV-23)
router.get("/interviews/:id/feedback-summary", dev21AuthMiddleware, getFeedbackSummary);
router.get("/applications/:id/panel-scorecard-summary", dev21AuthMiddleware, getPanelScorecardSummary);

export default router;