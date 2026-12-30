// DEV-05 | companies | types
import type { Request } from "express";

export const VERIFICATION_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const ACCOUNT_STATUSES = [
  "ACTIVE",
  "SUSPENDED",
  "DEACTIVATED",
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const COMPANY_SIZES = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1000+",
] as const;
export type CompanySize = (typeof COMPANY_SIZES)[number];

export type UserRole =
  | "SUPER_ADMIN"
  | "COMPANY_ADMIN"
  | "RECRUITER"
  | "HIRING_MANAGER"
  | "INTERVIEWER"
  | "CANDIDATE";

export interface AuthUserContext {
  userId: string;
  role: UserRole;
  tenantId?: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUserContext;
}

export interface CompanyLocation {
  address?: string;
  city?: string;
  country?: string;
}

export interface CompanySocialLinks {
  linkedin?: string;
  twitter?: string;
  facebook?: string;
  github?: string;
}

export interface RegisterCompanyInput {
  legalName: string;
  displayName?: string;
  registrationNumber: string;
  businessEmail: string;
  domain?: string;
  industry: string;
  companySize: CompanySize;
  website?: string;
  tagline?: string;
  description?: string;
  location?: CompanyLocation;
}

export interface UpdateCompanyProfileInput {
  displayName?: string;
  tagline?: string;
  description?: string;
  industry?: string;
  companySize?: CompanySize;
  website?: string;
  location?: CompanyLocation;
  brandColor?: string | null;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  socialLinks?: CompanySocialLinks;
  onboardingCompleted?: boolean;
  isPublic?: boolean;
}

export interface CompanyDetailsResponse {
  id: string;
  legalName: string;
  registrationNumber: string;
  businessEmail: string;
  domain: string | null;
  verificationStatus: VerificationStatus;
  rejectionReason: string | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  accountStatus: AccountStatus;
  statusReason: string | null;
  ownerUserId: string;
  profile: {
    displayName: string;
    tagline: string;
    description: string;
    industry: string;
    companySize: CompanySize;
    website: string;
    location: CompanyLocation;
    logoUrl: string | null;
    bannerUrl: string | null;
    brandColor: string | null;
    socialLinks: CompanySocialLinks;
    onboardingCompleted: boolean;
    isPublic: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicCompanyResponse {
  id: string;
  displayName: string;
  tagline: string;
  description: string;
  industry: string;
  companySize: CompanySize;
  website: string;
  location: CompanyLocation;
  logoUrl: string | null;
  bannerUrl: string | null;
  brandColor: string | null;
  socialLinks: CompanySocialLinks;
}

export class CompanyHttpError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = "CompanyHttpError";
    this.statusCode = statusCode;
    this.details = details;
  }
}
