// DEV-05 | administration | validation
import { z } from "zod";
import { ACCOUNT_STATUSES } from "../companies/companies.types";
import { USER_ACCOUNT_STATUSES } from "./administration.types";

export const verifyCompanySchema = z
  .object({
    verificationStatus: z.enum(["APPROVED", "REJECTED"]),
    rejectionReason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.verificationStatus === "REJECTED" &&
      (!data.rejectionReason || data.rejectionReason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["rejectionReason"],
        message: "Rejection reason (at least 5 characters) is required when rejecting a company",
      });
    }
  });

export const updateCompanyStatusSchema = z
  .object({
    accountStatus: z.enum(ACCOUNT_STATUSES),
    statusReason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.accountStatus !== "ACTIVE" &&
      (!data.statusReason || data.statusReason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["statusReason"],
        message: "A reason (at least 5 characters) is required when suspending or deactivating a company",
      });
    }
  });

export const updateUserStatusSchema = z
  .object({
    status: z.enum(USER_ACCOUNT_STATUSES),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.status !== "ACTIVE" &&
      (!data.reason || data.reason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "A reason (at least 5 characters) is required when suspending or deactivating a user",
      });
    }
  });

export const updatePlatformConfigSchema = z
  .object({
    maxJobPostsPerCompany: z.number().int().min(1).max(10000).optional(),
    maxCvFileSizeMB: z.number().int().min(1).max(50).optional(),
    maxBulkCvUploadCount: z.number().int().min(1).max(1000).optional(),
    allowedCvFileTypes: z
      .array(z.enum(["pdf", "docx", "doc"]))
      .min(1)
      .optional(),
    requireCompanyVerification: z.boolean().optional(),
    maintenanceMode: z.boolean().optional(),
  })
  .strict();
