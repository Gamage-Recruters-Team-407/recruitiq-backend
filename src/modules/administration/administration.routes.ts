// DEV-05 | administration | routes
import { Router, type NextFunction, type Response } from "express";
import { requireAuth } from "../companies/companies.middleware";
import type { AuthenticatedRequest } from "../companies/companies.types";
import { administrationController } from "./administration.controller";

function requireSuperAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.user) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }

  if (req.user.role !== "SUPER_ADMIN") {
    res.status(403).json({
      success: false,
      message: "Access denied: Super Admin privileges required",
    });
    return;
  }

  next();
}

// Mounted at /api/admin
export const administrationRouter = Router();

administrationRouter.use(requireAuth, requireSuperAdmin);

// Company administration
administrationRouter.get("/companies", (req, res) =>
  administrationController.listCompanies(req, res)
);
administrationRouter.patch("/companies/:id/verification", (req, res) =>
  administrationController.verifyCompany(req, res)
);
administrationRouter.patch("/companies/:id/status", (req, res) =>
  administrationController.updateCompanyStatus(req, res)
);

// Platform user administration
administrationRouter.get("/users", (req, res) =>
  administrationController.listUsers(req, res)
);
administrationRouter.patch("/users/:id/status", (req, res) =>
  administrationController.updateUserStatus(req, res)
);

// Platform configuration & usage limits
administrationRouter.get("/platform-config", (req, res) =>
  administrationController.getPlatformConfig(req, res)
);
administrationRouter.patch("/platform-config", (req, res) =>
  administrationController.updatePlatformConfig(req, res)
);
