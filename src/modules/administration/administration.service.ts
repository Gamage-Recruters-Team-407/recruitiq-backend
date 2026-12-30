// DEV-05 | administration | service
import { Types } from "mongoose";
import type { ICompanyProfile, ICompanyTenant } from "../companies/companies.model";
import {
  CompanyHttpError,
  type CompanyDetailsResponse,
} from "../companies/companies.types";
import type { IPlatformConfig } from "./administration.model";
import { administrationRepository } from "./administration.repository";
import type {
  AdminCompanyListResponse,
  AdminUserListResponse,
  AdminUserSummary,
  ListCompaniesQuery,
  ListUsersQuery,
  PlatformConfigResponse,
  UpdateCompanyStatusInput,
  UpdatePlatformConfigInput,
  UpdateUserStatusInput,
  VerifyCompanyInput,
} from "./administration.types";

function mapCompanyRow(
  tenant: ICompanyTenant,
  profile: ICompanyProfile | null
): CompanyDetailsResponse {
  return {
    id: tenant._id.toString(),
    legalName: tenant.legalName,
    registrationNumber: tenant.registrationNumber,
    businessEmail: tenant.businessEmail,
    domain: tenant.domain,
    verificationStatus: tenant.verificationStatus,
    rejectionReason: tenant.rejectionReason,
    verifiedBy: tenant.verifiedBy,
    verifiedAt: tenant.verifiedAt,
    accountStatus: tenant.accountStatus,
    statusReason: tenant.statusReason,
    ownerUserId: tenant.ownerUserId,
    profile: {
      displayName: profile?.displayName || tenant.legalName,
      tagline: profile?.tagline || "",
      description: profile?.description || "",
      industry: profile?.industry || "",
      companySize: profile?.companySize || "1-10",
      website: profile?.website || "",
      location: profile?.location || {},
      logoUrl: profile?.logoUrl || null,
      bannerUrl: profile?.bannerUrl || null,
      brandColor: profile?.brandColor || null,
      socialLinks: profile?.socialLinks || {},
      onboardingCompleted: profile?.onboardingCompleted || false,
      isPublic: profile?.isPublic ?? true,
    },
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}

function mapPlatformConfig(doc: IPlatformConfig): PlatformConfigResponse {
  return {
    id: doc._id.toString(),
    maxJobPostsPerCompany: doc.maxJobPostsPerCompany,
    maxCvFileSizeMB: doc.maxCvFileSizeMB,
    maxBulkCvUploadCount: doc.maxBulkCvUploadCount,
    allowedCvFileTypes: doc.allowedCvFileTypes,
    requireCompanyVerification: doc.requireCompanyVerification,
    maintenanceMode: doc.maintenanceMode,
    updatedBy: doc.updatedBy,
    updatedAt: doc.updatedAt,
  };
}

export class AdministrationService {
  async listCompanies(
    query: ListCompaniesQuery
  ): Promise<AdminCompanyListResponse> {
    const { rows, total } = await administrationRepository.listCompanies(query);

    return {
      items: rows.map((row) => mapCompanyRow(row.tenant, row.profile)),
      pagination: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async verifyCompany(
    companyId: string,
    input: VerifyCompanyInput,
    adminUserId: string
  ): Promise<CompanyDetailsResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const updated = await administrationRepository.updateCompanyVerification(
      companyId,
      input,
      adminUserId
    );

    if (!updated) {
      throw new CompanyHttpError(404, "Company not found");
    }

    // Integration hook for DEV-22 (Company approval/rejection email notifications)
    // TODO: Emit COMPANY_VERIFICATION_UPDATED event once DEV-22 notification bus is merged.

    return mapCompanyRow(updated.tenant, updated.profile);
  }

  async updateCompanyStatus(
    companyId: string,
    input: UpdateCompanyStatusInput
  ): Promise<CompanyDetailsResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const updated = await administrationRepository.updateCompanyAccountStatus(
      companyId,
      input
    );

    if (!updated) {
      throw new CompanyHttpError(404, "Company not found");
    }

    return mapCompanyRow(updated.tenant, updated.profile);
  }

  async listUsers(query: ListUsersQuery): Promise<AdminUserListResponse> {
    const { items, total } = await administrationRepository.listUsers(query);

    return {
      items,
      pagination: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async updateUserStatus(
    userId: string,
    input: UpdateUserStatusInput,
    adminUserId: string
  ): Promise<AdminUserSummary> {
    if (!Types.ObjectId.isValid(userId)) {
      throw new CompanyHttpError(400, "Invalid user ID format");
    }

    if (userId === adminUserId && input.status !== "ACTIVE") {
      throw new CompanyHttpError(
        400,
        "Super Admin cannot suspend or deactivate their own account"
      );
    }

    const updated = await administrationRepository.updateUserStatus(
      userId,
      input,
      adminUserId
    );

    if (!updated) {
      throw new CompanyHttpError(404, "User account not found");
    }

    return updated;
  }

  async getPlatformConfig(): Promise<PlatformConfigResponse> {
    const config = await administrationRepository.getOrCreatePlatformConfig();
    return mapPlatformConfig(config);
  }

  async updatePlatformConfig(
    input: UpdatePlatformConfigInput,
    adminUserId: string
  ): Promise<PlatformConfigResponse> {
    const config = await administrationRepository.updatePlatformConfig(
      input,
      adminUserId
    );
    return mapPlatformConfig(config);
  }
}

export const administrationService = new AdministrationService();
