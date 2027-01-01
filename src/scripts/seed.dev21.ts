// src/scripts/seed.dev21.ts
// Run once from recruitiq-backend root: npx ts-node src/scripts/seed.dev21.ts

import dotenv from "dotenv";
import dns from "node:dns";
import mongoose from "mongoose";
import { InterviewQuestionBank } from "../modules/scorecards/scorecards.models";

dotenv.config();

// Apply DNS_SERVERS from .env so Node.js can resolve MongoDB Atlas SRV records
if (process.env.DNS_SERVERS) {
  const servers = process.env.DNS_SERVERS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (servers.length > 0) {
    dns.setServers(servers);
  }
}

const APPROVED_QUESTIONS = [
  {
    competencyCategory: "Technical",
    skillName: "React",
    difficultyLevel: "MID" as const,
    questionText:
      "How do you identify and prevent unnecessary component re-renders in a large React application?",
    expectedRubric:
      "Look for React.memo, useMemo, useCallback, proper keys, and state colocation.",
    isApproved: true,
  },
  {
    competencyCategory: "Technical",
    skillName: "Node.js",
    difficultyLevel: "MID" as const,
    questionText:
      "Explain how you handle async errors and centralized error handling in an Express API.",
    expectedRubric:
      "Should mention try/catch or async wrappers, error-handling middleware, and proper HTTP status codes.",
    isApproved: true,
  },
  {
    competencyCategory: "Technical",
    skillName: "MongoDB",
    difficultyLevel: "MID" as const,
    questionText:
      "A MongoDB query on a collection with millions of documents suddenly slowed down. How would you diagnose and optimize it?",
    expectedRubric:
      "Look for explain(), compound indexing, projection, avoiding unbounded scans, and pagination.",
    isApproved: true,
  },
  {
    competencyCategory: "System Design",
    skillName: "Docker",
    difficultyLevel: "MID" as const,
    questionText:
      "How would you design a multi-stage Dockerfile to keep a production Node.js image small and secure?",
    expectedRubric:
      "Look for build vs runtime stages, Alpine/slim images, non-root user, and .dockerignore.",
    isApproved: true,
  },
  {
    competencyCategory: "System Design",
    skillName: "System Design",
    difficultyLevel: "SENIOR" as const,
    questionText:
      "How would you architect a backend feature that depends on an external AI API so the app stays usable when AI is down?",
    expectedRubric:
      "Look for request timeouts, graceful error handling, retries, and deterministic static fallbacks.",
    isApproved: true,
  },
  {
    competencyCategory: "Behavioral",
    skillName: "Communication",
    difficultyLevel: "MID" as const,
    questionText:
      "Describe a technical disagreement you had with a teammate and how you worked together to resolve it.",
    expectedRubric:
      "Look for active listening, objective reasoning, respect, and focus on team outcomes.",
    isApproved: true,
  },
  {
    competencyCategory: "Problem Solving",
    skillName: "Debugging",
    difficultyLevel: "MID" as const,
    questionText:
      "Walk us through a tricky production bug you investigated. What steps did you take to find and fix the root cause?",
    expectedRubric:
      "Look for structured reproduction, log analysis, hypothesis testing, and regression prevention.",
    isApproved: true,
  },
];

async function runSeed() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI is missing in your .env file!");
  }

  await mongoose.connect(mongoUri);
  console.log("Connected to MongoDB for DEV-21 seeding...");

  const existingCount = await InterviewQuestionBank.countDocuments();
  if (existingCount > 0) {
    console.log(`Bank already has ${existingCount} approved questions. Skipping insert.`);
  } else {
    await InterviewQuestionBank.insertMany(APPROVED_QUESTIONS);
    console.log(`Successfully seeded ${APPROVED_QUESTIONS.length} approved questions.`);
  }

  await mongoose.disconnect();
  console.log("Disconnected cleanly.");
}

runSeed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});