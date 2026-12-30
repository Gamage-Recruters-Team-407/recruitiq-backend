// DEV-05 | administration | controller
import type { Request, Response } from "express";
import {
  ACCOUNT_STATUSES,
  CompanyHttpError,
  VERIFICATION_STATUSES,
  type AccountStatus,
  type AuthenticatedRequest,
  type UserRole,
  type VerificationStatus,
} from "../companies/companies.types";
import { administrationService } from "./administration.service";
import {
  USER_ACCOUNT_STATUSES,
  type UserAccountStatus,
} from "./administration.types";
import {
  updateCompanyStatusSchema,
  updatePlatformConfigSchema,
  updateUserStatusSchema,
  verifyCompanySchema,
} from "./administration.validation";

function getParamId(req: Request): string {
  return Array.isArray(req.params.id)
    ? req.params.id[0] || ""
    : req.params.id || "";
}

function getQueryString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function getPositiveInt(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.min(parsed, max);
}

function handleError(res: Response, error: unknown): void {
  if (error instanceof CompanyHttpError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }

  console.error("[DEV-05 Administration Error]:", error);
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}

export class AdministrationController {
  // GET /api/admin/companies
  async listCompanies(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const q = getQueryString(req.query.q);
      const rawVerification = getQueryString(req.query.verificationStatus);
      const rawAccountStatus = getQueryString(req.query.accountStatus);

      const verificationStatus =
        rawVerification &&
        VERIFICATION_STATUSES.includes(rawVerification as VerificationStatus)
          ? (rawVerification as VerificationStatus)
          : undefined;

      const accountStatus =
        rawAccountStatus &&
        ACCOUNT_STATUSES.includes(rawAccountStatus as AccountStatus)
          ? (rawAccountStatus as AccountStatus)
          : undefined;

      const page = getPositiveInt(req.query.page, 1, 1000);
      const limit = getPositiveInt(req.query.limit, 20, 100);

      const data = await administrationService.listCompanies({
        q,
        verificationStatus,
        accountStatus,
        page,
        limit,
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      handleError(res, error);
    }
  }

  // PATCH /api/admin/companies/:id/verification
  async verifyCompany(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const parsed = verifyCompanySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const adminUserId = req.user?.userId || "";
      const companyId = getParamId(req);

      const updated = await administrationService.verifyCompany(
        companyId,
        parsed.data,
        adminUserId
      );

      res.status(200).json({
        success: true,
        message: `Company verification updated to ${updated.verificationStatus}`,
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // PATCH /api/admin/companies/:id/status
  async updateCompanyStatus(
    req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      const parsed = updateCompanyStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const companyId = getParamId(req);
      const updated = await administrationService.updateCompanyStatus(
        companyId,
        parsed.data
      );

      res.status(200).json({
        success: true,
        message: `Company status updated to ${updated.accountStatus}`,
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // GET /api/admin/users
  async listUsers(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const q = getQueryString(req.query.q);
      const rawRole = getQueryString(req.query.role);
      const rawStatus = getQueryString(req.query.status);

      const status =
        rawStatus &&
        USER_ACCOUNT_STATUSES.includes(rawStatus as UserAccountStatus)
          ? (rawStatus as UserAccountStatus)
          : undefined;

      const page = getPositiveInt(req.query.page, 1, 1000);
      const limit = getPositiveInt(req.query.limit, 20, 100);

      const data = await administrationService.listUsers({
        q,
        role: rawRole as UserRole | undefined,
        status,
        page,
        limit,
      });

      res.status(200).json({ success: true, data });
    } catch (error) {
      handleError(res, error);
    }
  }

  // PATCH /api/admin/users/:id/status
  async updateUserStatus(
    req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      const parsed = updateUserStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const adminUserId = req.user?.userId || "";
      const userId = getParamId(req);

      const updated = await administrationService.updateUserStatus(
        userId,
        parsed.data,
        adminUserId
      );

      res.status(200).json({
        success: true,
        message: `User account status updated to ${updated.status}`,
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // GET /api/admin/platform-config
  async getPlatformConfig(
    _req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      const config = await administrationService.getPlatformConfig();
      res.status(200).json({ success: true, data: config });
    } catch (error) {
      handleError(res, error);
    }
  }

  // PATCH /api/admin/platform-config
  async updatePlatformConfig(
    req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      const parsed = updatePlatformConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.issues.map((issue) => ({
            field: issue.path.join("."),
            message: issue.message,
          })),
        });
        return;
      }

      const adminUserId = req.user?.userId || "";
      const updated = await administrationService.updatePlatformConfig(
        parsed.data,
        adminUserId
      );

      res.status(200).json({
        success: true,
        message: "Platform configuration updated successfully",
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }
}

export const administrationController = new AdministrationController();
