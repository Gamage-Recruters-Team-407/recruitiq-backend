// DEV-05 | administration | repository
import mongoose, { Types } from "mongoose";
import {
  CompanyProfile,
  CompanyTenant,
  type ICompanyProfile,
  type ICompanyTenant,
} from "../companies/companies.model";
import { CompanyHttpError } from "../companies/companies.types";
import { PlatformConfig, type IPlatformConfig } from "./administration.model";
import type {
  AdminUserSummary,
  ListCompaniesQuery,
  ListUsersQuery,
  UpdateCompanyStatusInput,
  UpdatePlatformConfigInput,
  UpdateUserStatusInput,
  VerifyCompanyInput,
} from "./administration.types";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getUsersCollection() {
  const db = mongoose.connection.db;
  if (!db) {
    throw new CompanyHttpError(503, "Database connection is not ready");
  }
  // Matches DEV-04 UserModel ('User' -> MongoDB 'users' collection)
  return db.collection("users");
}

function mapRawUser(doc: Record<string, unknown>): AdminUserSummary {
  const firstName = typeof doc.firstName === "string" ? doc.firstName : "";
  const lastName = typeof doc.lastName === "string" ? doc.lastName : "";
  const fullName =
    typeof doc.fullName === "string" && doc.fullName.trim()
      ? doc.fullName
      : typeof doc.name === "string" && doc.name.trim()
        ? doc.name
        : `${firstName} ${lastName}`.trim() || "Unknown User";

  const derivedStatus =
    typeof doc.status === "string" && doc.status.trim()
      ? doc.status
      : doc.isActive === false
        ? "DEACTIVATED"
        : "ACTIVE";

  return {
    id: String(doc._id || ""),
    email: typeof doc.email === "string" ? doc.email : "",
    fullName,
    role: typeof doc.role === "string" ? doc.role : "JOB_SEEKER",
    status: derivedStatus,
    tenantId: doc.tenantId ? String(doc.tenantId) : null,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt : null,
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt : null,
  };
}

export class AdministrationRepository {
  async listCompanies(query: ListCompaniesQuery): Promise<{
    rows: Array<{ tenant: ICompanyTenant; profile: ICompanyProfile | null }>;
    total: number;
  }> {
    const filter: Record<string, unknown> = {};

    if (query.verificationStatus) {
      filter.verificationStatus = query.verificationStatus;
    }

    if (query.accountStatus) {
      filter.accountStatus = query.accountStatus;
    }

    if (query.q && query.q.trim()) {
      const regex = new RegExp(escapeRegex(query.q.trim()), "i");
      filter.$or = [
        { legalName: regex },
        { registrationNumber: regex },
        { businessEmail: regex },
        { domain: regex },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [tenants, total] = await Promise.all([
      CompanyTenant.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit),
      CompanyTenant.countDocuments(filter),
    ]);

    const tenantIds = tenants.map((t) => t._id);
    const profiles = await CompanyProfile.find({ tenantId: { $in: tenantIds } });
    const profileMap = new Map(
      profiles.map((p) => [p.tenantId.toString(), p])
    );

    const rows = tenants.map((tenant) => ({
      tenant,
      profile: profileMap.get(tenant._id.toString()) || null,
    }));

    return { rows, total };
  }

  async updateCompanyVerification(
    companyId: string,
    input: VerifyCompanyInput,
    adminUserId: string
  ): Promise<{ tenant: ICompanyTenant; profile: ICompanyProfile } | null> {
    if (!Types.ObjectId.isValid(companyId)) {
      return null;
    }

    const updatePayload =
      input.verificationStatus === "APPROVED"
        ? {
            verificationStatus: "APPROVED" as const,
            rejectionReason: null,
            verifiedBy: adminUserId,
            verifiedAt: new Date(),
          }
        : {
            verificationStatus: "REJECTED" as const,
            rejectionReason: input.rejectionReason || null,
            verifiedBy: adminUserId,
            verifiedAt: new Date(),
          };

    const tenant = await CompanyTenant.findByIdAndUpdate(
      companyId,
      { $set: updatePayload },
      { new: true, runValidators: true }
    );

    if (!tenant) {
      return null;
    }

    const profile = await CompanyProfile.findOne({ tenantId: tenant._id });
    if (!profile) {
      return null;
    }

    return { tenant, profile };
  }

  async updateCompanyAccountStatus(
    companyId: string,
    input: UpdateCompanyStatusInput
  ): Promise<{ tenant: ICompanyTenant; profile: ICompanyProfile } | null> {
    if (!Types.ObjectId.isValid(companyId)) {
      return null;
    }

    const tenant = await CompanyTenant.findByIdAndUpdate(
      companyId,
      {
        $set: {
          accountStatus: input.accountStatus,
          statusReason:
            input.accountStatus === "ACTIVE" ? null : input.statusReason || null,
        },
      },
      { new: true, runValidators: true }
    );

    if (!tenant) {
      return null;
    }

    const profile = await CompanyProfile.findOne({ tenantId: tenant._id });
    if (!profile) {
      return null;
    }

    return { tenant, profile };
  }

  async listUsers(query: ListUsersQuery): Promise<{
    items: AdminUserSummary[];
    total: number;
  }> {
    const collection = getUsersCollection();
    const filter: Record<string, unknown> = {};

    if (query.role) {
      filter.role = query.role;
    }

    if (query.status) {
      if (query.status === "ACTIVE") {
        filter.$and = [
          {
            $or: [
              { status: "ACTIVE" },
              { status: { $exists: false }, isActive: { $ne: false } },
            ],
          },
        ];
      } else {
        filter.status = query.status;
      }
    }

    if (query.q && query.q.trim()) {
      const regex = new RegExp(escapeRegex(query.q.trim()), "i");
      filter.$or = [
        { email: regex },
        { name: regex },
        { fullName: regex },
        { firstName: regex },
        { lastName: regex },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const [docs, total] = await Promise.all([
      collection
        .find(filter, {
          projection: {
            password: 0,
            passwordHash: 0,
            refreshToken: 0,
            refreshTokenHash: 0,
            mfaSecret: 0,
          },
        })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .toArray(),
      collection.countDocuments(filter),
    ]);

    return {
      items: docs.map((doc) => mapRawUser(doc as Record<string, unknown>)),
      total,
    };
  }

  async updateUserStatus(
    userId: string,
    input: UpdateUserStatusInput,
    adminUserId: string
  ): Promise<AdminUserSummary | null> {
    if (!Types.ObjectId.isValid(userId)) {
      return null;
    }

    const collection = getUsersCollection();
    const updatedDoc = await collection.findOneAndUpdate(
      { _id: new Types.ObjectId(userId) },
      {
        $set: {
          status: input.status,
          isActive: input.status === "ACTIVE",
          statusReason: input.status === "ACTIVE" ? null : input.reason || null,
          statusUpdatedBy: adminUserId,
          updatedAt: new Date(),
        },
      },
      {
        returnDocument: "after",
        projection: {
          password: 0,
          passwordHash: 0,
          refreshToken: 0,
          refreshTokenHash: 0,
          mfaSecret: 0,
        },
      }
    );

    if (!updatedDoc) {
      return null;
    }

    return mapRawUser(updatedDoc as Record<string, unknown>);
  }

  async getOrCreatePlatformConfig(): Promise<IPlatformConfig> {
    const existing = await PlatformConfig.findOne({
      singletonKey: "GLOBAL_CONFIG",
    });
    if (existing) {
      return existing;
    }

    return PlatformConfig.create({ singletonKey: "GLOBAL_CONFIG" });
  }

  async updatePlatformConfig(
    updates: UpdatePlatformConfigInput,
    adminUserId: string
  ): Promise<IPlatformConfig> {
    await this.getOrCreatePlatformConfig();

    const updated = await PlatformConfig.findOneAndUpdate(
      { singletonKey: "GLOBAL_CONFIG" },
      { $set: { ...updates, updatedBy: adminUserId } },
      { new: true, runValidators: true }
    );

    if (!updated) {
      throw new CompanyHttpError(500, "Failed to update platform configuration");
    }

    return updated;
  }
}

export const administrationRepository = new AdministrationRepository();
