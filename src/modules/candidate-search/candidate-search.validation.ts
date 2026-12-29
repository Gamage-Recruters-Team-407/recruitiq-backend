// DEV-19 | candidate-search | validation

import { z } from "zod";

const skillMatchModeSchema = z.enum(["AND", "OR"]);

const sortDirectionSchema = z.enum(["asc", "desc"]);

const candidateSearchSortBySchema = z.enum([
  "matchScore",
  "experience",
  "lastActivity",
]);

export const candidateSearchFiltersSchema = z.object({
  minMatchScore: z.number().min(0).max(100).optional(),
  maxMatchScore: z.number().min(0).max(100).optional(),

  matchTier: z.string().trim().optional(),
  roleReadinessTier: z.string().trim().optional(),

  maxCriticalSkillGaps: z.number().int().min(0).optional(),

  skills: z.array(z.string().trim().min(1)).optional(),
  skillsOperator: skillMatchModeSchema.optional(),

  minExperienceYears: z.number().min(0).optional(),
  maxExperienceYears: z.number().min(0).optional(),

  minimumEducationLevel: z.string().trim().optional(),
  location: z.string().trim().optional(),
  remotePreference: z.string().trim().optional(),
  pipelineStage: z.string().trim().optional(),
  sourcingChannel: z.string().trim().optional(),
  aiConfidenceBand: z.string().trim().optional(),

  tags: z.array(z.string().trim().min(1)).optional(),
}).superRefine((filters, ctx) => {
  if (
    filters.minMatchScore !== undefined &&
    filters.maxMatchScore !== undefined &&
    filters.minMatchScore > filters.maxMatchScore
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Minimum match score cannot exceed maximum match score.",
      path: ["minMatchScore"],
    });
  }

  if (
    filters.minExperienceYears !== undefined &&
    filters.maxExperienceYears !== undefined &&
    filters.minExperienceYears > filters.maxExperienceYears
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Minimum experience cannot exceed maximum experience.",
      path: ["minExperienceYears"],
    });
  }
});

const paginationSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(20),
});

const sortingSchema = z.object({
  sortBy: candidateSearchSortBySchema.optional(),
  sortDirection: sortDirectionSchema.optional(),
});

export const requisitionCandidateSearchSchema = z.object({
  jobId: z.string().trim().min(1, "Job ID is required."),
  filters: candidateSearchFiltersSchema.default({}),
  pagination: paginationSchema.default({
  page: 1,
  limit: 20,
}),
  sorting: sortingSchema.optional(),
});

export const talentPoolSearchSchema = z.object({
  queryText: z.string().trim().min(1, "Search query is required."),
  filters: candidateSearchFiltersSchema.optional(),
  pagination: paginationSchema.default({
  page: 1,
  limit: 20,
}),
  sorting: sortingSchema.optional(),
});
