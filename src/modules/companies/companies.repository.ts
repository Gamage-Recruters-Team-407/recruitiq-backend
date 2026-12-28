// DEV-05 | companies | repository
import { Types } from "mongoose";
import {
  CompanyProfile,
  CompanyTenant,
  type ICompanyProfile,
  type ICompanyTenant,
} from "./companies.model";
import type {
  RegisterCompanyInput,
  UpdateCompanyProfileInput,
} from "./companies.types";

export class CompaniesRepository {
  async findDuplicateTenant(
    legalName: string,
    registrationNumber: string,
    businessEmail: string
  ): Promise<ICompanyTenant | null> {
    return CompanyTenant.findOne({
      $or: [
        { legalName: new RegExp(`^${escapeRegex(legalName)}$`, "i") },
        { registrationNumber },
        { businessEmail: businessEmail.toLowerCase() },
      ],
    });
  }

  async createCompanyWithProfile(
    input: RegisterCompanyInput,
    ownerUserId: string
  ): Promise<{ tenant: ICompanyTenant; profile: ICompanyProfile }> {
    const tenant = await CompanyTenant.create({
      legalName: input.legalName,
      registrationNumber: input.registrationNumber,
      businessEmail: input.businessEmail.toLowerCase(),
      domain: input.domain ? input.domain.toLowerCase() : null,
      ownerUserId,
      verificationStatus: "PENDING",
      accountStatus: "ACTIVE",
    });

    try {
      const profile = await CompanyProfile.create({
        tenantId: tenant._id,
        displayName: input.displayName || input.legalName,
        tagline: input.tagline || "",
        description: input.description || "",
        industry: input.industry,
        companySize: input.companySize,
        website: input.website || "",
        location: input.location || {},
        onboardingCompleted: false,
        isPublic: true,
      });

      return { tenant, profile };
    } catch (error) {
      // Roll back tenant if profile creation fails
      await CompanyTenant.findByIdAndDelete(tenant._id);
      throw error;
    }
  }

  async findCompanyById(
    companyId: string
  ): Promise<{ tenant: ICompanyTenant; profile: ICompanyProfile } | null> {
    if (!Types.ObjectId.isValid(companyId)) {
      return null;
    }

    const tenant = await CompanyTenant.findById(companyId);
    if (!tenant) {
      return null;
    }

    const profile = await CompanyProfile.findOne({ tenantId: tenant._id });
    if (!profile) {
      return null;
    }

    return { tenant, profile };
  }

  async updateCompanyProfile(
    companyId: string,
    updates: UpdateCompanyProfileInput
  ): Promise<{ tenant: ICompanyTenant; profile: ICompanyProfile } | null> {
    if (!Types.ObjectId.isValid(companyId)) {
      return null;
    }

    const tenant = await CompanyTenant.findById(companyId);
    if (!tenant) {
      return null;
    }

    const profile = await CompanyProfile.findOneAndUpdate(
      { tenantId: tenant._id },
      { $set: updates },
      { new: true, runValidators: true }
    );

    if (!profile) {
      return null;
    }

    return { tenant, profile };
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const companiesRepository = new CompaniesRepository();
