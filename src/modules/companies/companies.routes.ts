// DEV-05 | companies | routes
import { Router } from "express";
import { companiesController } from "./companies.controller";
import { requireAuth, requireTenantAccess } from "./companies.middleware";
import { handleBrandingUpload } from "./companies.upload";

// Protected routes mounted at /api/companies
export const companiesRouter = Router();

// POST /api/companies — Register a new corporate tenant
companiesRouter.post("/", requireAuth, (req, res) =>
  companiesController.registerCompany(req, res)
);

// GET /api/companies/:id — Get full tenant + profile (tenant-isolated)
companiesRouter.get(
  "/:id",
  requireAuth,
  requireTenantAccess([
    "SUPER_ADMIN",
    "COMPANY_ADMIN",
    "RECRUITER",
    "HIRING_MANAGER",
    "INTERVIEWER",
  ]),
  (req, res) => companiesController.getCompanyById(req, res)
);

// PATCH /api/companies/:id — Update company profile & onboarding (Company Admin / Super Admin)
companiesRouter.patch(
  "/:id",
  requireAuth,
  requireTenantAccess(["SUPER_ADMIN", "COMPANY_ADMIN"]),
  (req, res) => companiesController.updateCompanyProfile(req, res)
);

// POST /api/companies/:id/logo — Upload employer logo (PNG/JPG/WebP, max 2MB)
companiesRouter.post(
  "/:id/logo",
  requireAuth,
  requireTenantAccess(["SUPER_ADMIN", "COMPANY_ADMIN"]),
  handleBrandingUpload("logo"),
  (req, res) => companiesController.uploadBrandingAsset(req, res, "logo")
);

// POST /api/companies/:id/banner — Upload employer banner (PNG/JPG/WebP, max 5MB)
companiesRouter.post(
  "/:id/banner",
  requireAuth,
  requireTenantAccess(["SUPER_ADMIN", "COMPANY_ADMIN"]),
  handleBrandingUpload("banner"),
  (req, res) => companiesController.uploadBrandingAsset(req, res, "banner")
);

// Public routes mounted at /api/public/companies (consumed by DEV-03)
export const publicCompaniesRouter = Router();

// GET /api/public/companies/:id — Public safe company profile (no login required)
publicCompaniesRouter.get("/:id", (req, res) =>
  companiesController.getPublicCompanyById(req, res)
);
