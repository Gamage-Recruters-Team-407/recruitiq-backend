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

/* Saved Search Validation */
 
export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(1, "Search name is required.").max(100),

  scope: z.enum(["requisition", "talent-pool"]),

  jobId: z.string().trim().min(1).optional(),

  queryText: z.string().trim().min(1).optional(),

  filters: candidateSearchFiltersSchema,

  sorting: sortingSchema.optional(),
}).superRefine((data, ctx) => {
  if (data.scope === "requisition" && !data.jobId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Job ID is required for requisition searches.",
      path: ["jobId"],
    });
  }

  if (data.scope === "talent-pool" && !data.queryText) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Search query is required for talent pool searches.",
      path: ["queryText"],
    });
  }
});

export const updateSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  queryText: z.string().trim().min(1).optional(),
  filters: candidateSearchFiltersSchema.optional(),
  sorting: sortingSchema.optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided for an update." },
);

/* Candidate Tag Validation */

export const createCandidateTagSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Tag name is required.")
    .max(100, "Tag name cannot exceed 100 characters."),
});

export const updateCandidateTagSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "Tag name is required.")
    .max(100, "Tag name cannot exceed 100 characters."),
});

export const candidateTagIdParamSchema = z.object({
  tagId: z.string().trim().min(1, "Tag ID is required."),
});

