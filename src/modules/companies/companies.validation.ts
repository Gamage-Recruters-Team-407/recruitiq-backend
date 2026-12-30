// DEV-05 | companies | validation
import { z } from "zod";
import { COMPANY_SIZES } from "./companies.types";

const optionalUrlSchema = z
  .union([z.string().trim().url("Must be a valid URL"), z.literal("")])
  .optional();

const locationSchema = z
  .object({
    address: z.string().trim().max(250).optional(),
    city: z.string().trim().max(100).optional(),
    country: z.string().trim().max(100).optional(),
  })
  .optional();

const socialLinksSchema = z
  .object({
    linkedin: optionalUrlSchema,
    twitter: optionalUrlSchema,
    facebook: optionalUrlSchema,
    github: optionalUrlSchema,
  })
  .optional();

export const registerCompanySchema = z.object({
  legalName: z.string().trim().min(2, "Legal name must be at least 2 characters").max(150),
  displayName: z.string().trim().min(2).max(150).optional(),
  registrationNumber: z
    .string()
    .trim()
    .min(2, "Registration number is required")
    .max(80),
  businessEmail: z.string().trim().email("Valid business email is required"),
  domain: z.string().trim().max(120).optional(),
  industry: z.string().trim().min(2, "Industry is required").max(100),
  companySize: z.enum(COMPANY_SIZES),
  website: optionalUrlSchema,
  tagline: z.string().trim().max(160).optional(),
  description: z.string().trim().max(3000).optional(),
  location: locationSchema,
});

// Strict schema: prevents users from modifying verificationStatus or accountStatus
export const updateCompanyProfileSchema = z
  .object({
    displayName: z.string().trim().min(2).max(150).optional(),
    tagline: z.string().trim().max(160).optional(),
    description: z.string().trim().max(3000).optional(),
    industry: z.string().trim().min(2).max(100).optional(),
    companySize: z.enum(COMPANY_SIZES).optional(),
    website: optionalUrlSchema,
    location: locationSchema,
    brandColor: z
      .union([
        z.string().trim().regex(/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/, "Invalid hex color"),
        z.null(),
      ])
      .optional(),
    logoUrl: z.union([z.string().trim().url(), z.null()]).optional(),
    bannerUrl: z.union([z.string().trim().url(), z.null()]).optional(),
    socialLinks: socialLinksSchema,
    onboardingCompleted: z.boolean().optional(),
    isPublic: z.boolean().optional(),
  })
  .strict();
