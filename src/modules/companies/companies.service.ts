// DEV-05 | companies | service
import { Types } from "mongoose";
import type { ICompanyProfile, ICompanyTenant } from "./companies.model";
import { companiesRepository } from "./companies.repository";
import {
  CompanyHttpError,
  type CompanyDetailsResponse,
  type PublicCompanyResponse,
  type RegisterCompanyInput,
  type UpdateCompanyProfileInput,
} from "./companies.types";
import {
  deleteLocalBrandingFile,
  type BrandingAssetType,
} from "./companies.upload";

function toCompanyDetailsResponse(
  tenant: ICompanyTenant,
  profile: ICompanyProfile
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
      displayName: profile.displayName,
      tagline: profile.tagline,
      description: profile.description,
      industry: profile.industry,
      companySize: profile.companySize,
      website: profile.website,
      location: profile.location,
      logoUrl: profile.logoUrl,
      bannerUrl: profile.bannerUrl,
      brandColor: profile.brandColor,
      socialLinks: profile.socialLinks,
      onboardingCompleted: profile.onboardingCompleted,
      isPublic: profile.isPublic,
    },
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}

function toPublicCompanyResponse(
  tenant: ICompanyTenant,
  profile: ICompanyProfile
): PublicCompanyResponse {
  return {
    id: tenant._id.toString(),
    displayName: profile.displayName,
    tagline: profile.tagline,
    description: profile.description,
    industry: profile.industry,
    companySize: profile.companySize,
    website: profile.website,
    location: profile.location,
    logoUrl: profile.logoUrl,
    bannerUrl: profile.bannerUrl,
    brandColor: profile.brandColor,
    socialLinks: profile.socialLinks,
  };
}

export class CompaniesService {
  async registerCompany(
    input: RegisterCompanyInput,
    ownerUserId: string
  ): Promise<CompanyDetailsResponse> {
    const existing = await companiesRepository.findDuplicateTenant(
      input.legalName,
      input.registrationNumber,
      input.businessEmail
    );

    if (existing) {
      throw new CompanyHttpError(
        409,
        "A company with the same legal name, registration number, or business email already exists"
      );
    }

    const { tenant, profile } =
      await companiesRepository.createCompanyWithProfile(input, ownerUserId);

    return toCompanyDetailsResponse(tenant, profile);
  }

  async getCompanyById(companyId: string): Promise<CompanyDetailsResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const result = await companiesRepository.findCompanyById(companyId);
    if (!result) {
      throw new CompanyHttpError(404, "Company not found");
    }

    return toCompanyDetailsResponse(result.tenant, result.profile);
  }

  async updateCompanyProfile(
    companyId: string,
    updates: UpdateCompanyProfileInput
  ): Promise<CompanyDetailsResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const existing = await companiesRepository.findCompanyById(companyId);
    if (!existing) {
      throw new CompanyHttpError(404, "Company not found");
    }

    if (existing.tenant.accountStatus !== "ACTIVE") {
      throw new CompanyHttpError(
        403,
        `Cannot update profile while company account is ${existing.tenant.accountStatus}`
      );
    }

    const updated = await companiesRepository.updateCompanyProfile(
      companyId,
      updates
    );
    if (!updated) {
      throw new CompanyHttpError(404, "Company not found");
    }

    return toCompanyDetailsResponse(updated.tenant, updated.profile);
  }

  async updateBrandingAsset(
    companyId: string,
    assetType: BrandingAssetType,
    assetUrl: string
  ): Promise<CompanyDetailsResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      deleteLocalBrandingFile(assetUrl);
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const existing = await companiesRepository.findCompanyById(companyId);
    if (!existing) {
      deleteLocalBrandingFile(assetUrl);
      throw new CompanyHttpError(404, "Company not found");
    }

    if (existing.tenant.accountStatus !== "ACTIVE") {
      deleteLocalBrandingFile(assetUrl);
      throw new CompanyHttpError(
        403,
        `Cannot upload ${assetType} while company account is ${existing.tenant.accountStatus}`
      );
    }

    const previousUrl =
      assetType === "logo"
        ? existing.profile.logoUrl
        : existing.profile.bannerUrl;

    const updates: UpdateCompanyProfileInput =
      assetType === "logo" ? { logoUrl: assetUrl } : { bannerUrl: assetUrl };

    const updated = await companiesRepository.updateCompanyProfile(
      companyId,
      updates
    );

    if (!updated) {
      deleteLocalBrandingFile(assetUrl);
      throw new CompanyHttpError(404, "Company not found");
    }

    // Remove replaced local asset file
    if (previousUrl && previousUrl !== assetUrl) {
      deleteLocalBrandingFile(previousUrl);
    }

    return toCompanyDetailsResponse(updated.tenant, updated.profile);
  }

  async getPublicCompanyById(companyId: string): Promise<PublicCompanyResponse> {
    if (!Types.ObjectId.isValid(companyId)) {
      throw new CompanyHttpError(400, "Invalid company ID format");
    }

    const result = await companiesRepository.findCompanyById(companyId);
    if (
      !result ||
      result.tenant.verificationStatus !== "APPROVED" ||
      result.tenant.accountStatus !== "ACTIVE" ||
      !result.profile.isPublic
    ) {
      throw new CompanyHttpError(404, "Public company profile not found");
    }

    return toPublicCompanyResponse(result.tenant, result.profile);
  }
}

export const companiesService = new CompaniesService();
