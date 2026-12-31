// DEV-08 | cv-management | validation
import { Types } from "mongoose";
import { z } from "zod";
import { AppError } from "../../utils/errors";

export const uploadCvSchema = z.object({
  versionName: z
    .string({ error: "Give this CV version a name." })
    .trim()
    .min(1, "Give this CV version a name.")
    .max(60, "Version name can be up to 60 characters."),
  isPrimary: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});

export type UploadCvBody = z.infer<typeof uploadCvSchema>;

export function parseUploadBody(body: unknown): UploadCvBody {
  const parsed = uploadCvSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const code = first?.path[0] === "versionName" ? "VERSION_NAME_REQUIRED" : "VALIDATION_ERROR";
    throw new AppError(first?.message || "Validation failed", 400, code);
  }
  return parsed.data;
}

export const renameCvSchema = z.object({
  versionName: z.string({ error: "Give this CV version a name." }).trim().min(1, "Give this CV version a name.").max(60, "Version name can be up to 60 characters."),
});

export function parseRenameBody(body: unknown): string {
  const parsed = renameCvSchema.safeParse(body ?? {});
  if (!parsed.success) throw new AppError(parsed.error.issues[0]?.message || "Validation failed", 400, "VERSION_NAME_REQUIRED");
  return parsed.data.versionName;
}

/** Bad ids get the same 404 as "not yours", so ids can't be probed. */
export function parseCvId(id: unknown): string {
  const value = Array.isArray(id) ? id[0] : id;
  if (typeof value !== "string" || !Types.ObjectId.isValid(value)) {
    throw new AppError("We couldn't find this CV.", 404, "CV_NOT_FOUND");
  }
  return value;
}