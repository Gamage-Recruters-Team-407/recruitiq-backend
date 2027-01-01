// DEV-19 | comparisons | validation

import { z } from "zod";

export const createComparisonSchema = z.object({
  jobId: z.string().trim().min(1, "Job ID is required."),

  candidateIds: z
    .array(z.string().trim().min(1))
    .min(2, "Select at least 2 candidates.")
    .max(5, "You can compare a maximum of 5 candidates."),
}).superRefine((data, ctx) => {
  const uniqueIds = new Set(data.candidateIds);

  if (uniqueIds.size !== data.candidateIds.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Duplicate candidate IDs are not allowed.",
      path: ["candidateIds"],
    });
  }
});

export const updateComparisonSharingSchema = z.object({
  sharedWithUserIds: z
    .array(z.string().trim().min(1))
    .max(100, "Too many users selected."),
});

export const comparisonIdParamSchema = z.object({
  comparisonId: z.string().trim().min(1, "Comparison ID is required."),
});

