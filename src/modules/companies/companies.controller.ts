// DEV-05 | companies | controller
import type { Request, Response } from "express";
import { companiesService } from "./companies.service";
import {
  CompanyHttpError,
  type AuthenticatedRequest,
} from "./companies.types";
import type { BrandingAssetType } from "./companies.upload";
import {
  registerCompanySchema,
  updateCompanyProfileSchema,
} from "./companies.validation";

function getParamId(req: Request): string {
  return Array.isArray(req.params.id)
    ? req.params.id[0] || ""
    : req.params.id || "";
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

  // Handle MongoDB duplicate key error (E11000)
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: number }).code === 11000
  ) {
    res.status(409).json({
      success: false,
      message: "Company with duplicate unique field already exists",
    });
    return;
  }

  console.error("[DEV-05 Companies Error]:", error);
  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}

export class CompaniesController {
  // POST /api/companies
  async registerCompany(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const parsed = registerCompanySchema.safeParse(req.body);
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

      const ownerUserId = req.user?.userId;
      if (!ownerUserId) {
        res.status(401).json({ success: false, message: "Authentication required" });
        return;
      }

      const company = await companiesService.registerCompany(
        parsed.data,
        ownerUserId
      );

      res.status(201).json({
        success: true,
        message: "Company registered successfully and pending verification",
        data: company,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // GET /api/companies/:id
  async getCompanyById(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const companyId = getParamId(req);
      const company = await companiesService.getCompanyById(companyId);

      res.status(200).json({
        success: true,
        data: company,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // PATCH /api/companies/:id
  async updateCompanyProfile(
    req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      const parsed = updateCompanyProfileSchema.safeParse(req.body);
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
      const updated = await companiesService.updateCompanyProfile(
        companyId,
        parsed.data
      );

      res.status(200).json({
        success: true,
        message: "Company profile updated successfully",
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // POST /api/companies/:id/logo & POST /api/companies/:id/banner
  async uploadBrandingAsset(
    req: AuthenticatedRequest,
    res: Response,
    assetType: BrandingAssetType
  ): Promise<void> {
    try {
      if (!req.file) {
        res.status(400).json({
          success: false,
          message: `Image file is required in form field 'file'`,
        });
        return;
      }

      const companyId = getParamId(req);
      const assetUrl = `/uploads/branding/${req.file.filename}`;

      const updated = await companiesService.updateBrandingAsset(
        companyId,
        assetType,
        assetUrl
      );

      res.status(200).json({
        success: true,
        message: `Company ${assetType} uploaded successfully`,
        data: updated,
      });
    } catch (error) {
      handleError(res, error);
    }
  }

  // GET /api/public/companies/:id
  async getPublicCompanyById(req: Request, res: Response): Promise<void> {
    try {
      const companyId = getParamId(req);
      const company = await companiesService.getPublicCompanyById(companyId);

      res.status(200).json({
        success: true,
        data: company,
      });
    } catch (error) {
      handleError(res, error);
    }
  }
}

export const companiesController = new CompaniesController();
