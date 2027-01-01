// DEV-05 | administration | types
import type {
  AccountStatus,
  CompanyDetailsResponse,
  UserRole,
  VerificationStatus,
} from "../companies/companies.types";

export const USER_ACCOUNT_STATUSES = [
  "ACTIVE",
  "SUSPENDED",
  "DEACTIVATED",
] as const;
export type UserAccountStatus = (typeof USER_ACCOUNT_STATUSES)[number];

export interface ListCompaniesQuery {
  q?: string;
  verificationStatus?: VerificationStatus;
  accountStatus?: AccountStatus;
  page: number;
  limit: number;
}

export interface VerifyCompanyInput {
  verificationStatus: "APPROVED" | "REJECTED";
  rejectionReason?: string;
}

export interface UpdateCompanyStatusInput {
  accountStatus: AccountStatus;
  statusReason?: string;
}

export interface ListUsersQuery {
  q?: string;
  role?: UserRole;
  status?: UserAccountStatus;
  page: number;
  limit: number;
}

export interface UpdateUserStatusInput {
  status: UserAccountStatus;
  reason?: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  fullName: string;
  role: string;
  status: string;
  tenantId: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface UpdatePlatformConfigInput {
  maxJobPostsPerCompany?: number;
  maxCvFileSizeMB?: number;
  maxBulkCvUploadCount?: number;
  allowedCvFileTypes?: string[];
  requireCompanyVerification?: boolean;
  maintenanceMode?: boolean;
}

export interface PlatformConfigResponse {
  id: string;
  maxJobPostsPerCompany: number;
  maxCvFileSizeMB: number;
  maxBulkCvUploadCount: number;
  allowedCvFileTypes: string[];
  requireCompanyVerification: boolean;
  maintenanceMode: boolean;
  updatedBy: string | null;
  updatedAt: Date;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

export type AdminCompanyListResponse = PaginatedResult<CompanyDetailsResponse>;
export type AdminUserListResponse = PaginatedResult<AdminUserSummary>;
