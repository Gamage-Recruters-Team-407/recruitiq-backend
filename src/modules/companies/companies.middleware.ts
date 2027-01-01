// DEV-05 | companies | middleware (Auth + Tenant Isolation)
import type { NextFunction, Response } from "express";
import jwt from "jsonwebtoken";
import type {
  AuthenticatedRequest,
  AuthUserContext,
  UserRole,
} from "./companies.types";

const ALLOWED_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "COMPANY_ADMIN",
  "RECRUITER",
  "HIRING_MANAGER",
  "INTERVIEWER",
  "CANDIDATE",
];

// Maps DEV-04 auth role strings to DEV-05 canonical roles
const ROLE_ALIASES: Record<string, UserRole> = {
  ADMIN: "COMPANY_ADMIN",
  HR_MANAGER: "RECRUITER",
  JOB_SEEKER: "CANDIDATE",
};

function normalizeRole(value: unknown): UserRole | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  if (ALLOWED_ROLES.includes(upper as UserRole)) {
    return upper as UserRole;
  }
  return ROLE_ALIASES[upper] ?? null;
}

function getJwtAccessSecret(): string | null {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) return configured;
  if (process.env.NODE_ENV !== "production") {
    // Matches DEV-04 AuthService local development fallback secret
    return "recruitiq-dev-access-secret";
  }
  return null;
}

/**
 * Supports real JWT Bearer tokens from DEV-04 AuthService AND
 * dev-only headers (x-dev-user-id, x-dev-user-role, x-dev-tenant-id)
 * during local development so DEV-05 can be tested independently.
 */
export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const authHeader = req.headers.authorization;

  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    const secret = getJwtAccessSecret();

    if (!secret) {
      res.status(500).json({
        success: false,
        message: "JWT_SECRET is not configured on the server",
      });
      return;
    }

    try {
      const payload = jwt.verify(token, secret) as Record<string, unknown>;
      const userId = String(payload.sub || payload.userId || payload.id || "");
      const role = normalizeRole(payload.role);
      const headerTenantId =
        process.env.NODE_ENV !== "production" &&
        typeof req.headers["x-dev-tenant-id"] === "string" &&
        req.headers["x-dev-tenant-id"].trim()
          ? req.headers["x-dev-tenant-id"].trim()
          : null;
      const tenantId =
        payload.tenantId !== undefined && payload.tenantId !== null
          ? String(payload.tenantId)
          : headerTenantId;

      if (!userId || !role) {
        res.status(401).json({ success: false, message: "Invalid token payload" });
        return;
      }

      req.user = { userId, role, tenantId };
      next();
      return;
    } catch {
      res.status(401).json({ success: false, message: "Invalid or expired token" });
      return;
    }
  }

  // Dev fallback headers (ONLY active when NODE_ENV !== "production")
  if (process.env.NODE_ENV !== "production") {
    const devUserId = req.headers["x-dev-user-id"];
    const devRole = normalizeRole(req.headers["x-dev-user-role"]);
    const devTenantId = req.headers["x-dev-tenant-id"];

    if (typeof devUserId === "string" && devUserId.trim() && devRole) {
      const user: AuthUserContext = {
        userId: devUserId.trim(),
        role: devRole,
        tenantId:
          typeof devTenantId === "string" && devTenantId.trim()
            ? devTenantId.trim()
            : null,
      };
      req.user = user;
      next();
      return;
    }
  }

  res.status(401).json({
    success: false,
    message: "Authentication required",
  });
}

/**
 * Enforces multi-tenant isolation for /api/companies/:id routes.
 * - SUPER_ADMIN can access any company.
 * - Company users can only access their own tenantId.
 */
export function requireTenantAccess(allowedRoles?: UserRole[]) {
  return (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction
  ): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ success: false, message: "Authentication required" });
      return;
    }

    if (allowedRoles && !allowedRoles.includes(user.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action",
      });
      return;
    }

    if (user.role === "SUPER_ADMIN") {
      next();
      return;
    }

    const companyId = Array.isArray(req.params.id)
      ? req.params.id[0]
      : req.params.id;

    if (!user.tenantId || user.tenantId !== companyId) {
      res.status(403).json({
        success: false,
        message: "Access denied: cross-tenant access is not permitted",
      });
      return;
    }

    next();
  };
}
