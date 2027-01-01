// DEV-16 | evaluations | DEV-04 User Authentication, Tenant Context & Internal Service JWT Middleware
import crypto from 'node:crypto';
import type { NextFunction, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import {
  authenticate,
  type AuthenticatedRequest,
} from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/errors';
import type { UserRole } from '../users/users.types';
import {
  type EvaluationAction,
  isRoleEligibleForAction,
  mapUserRoleToActorRole,
} from './evaluations.rbac';
import type { ActorRole, ApiErrorResponse } from './evaluations.types';
import { EntityIdSchema } from './evaluations.validation';

const DEV_SERVICE_JWT_SECRET = 'recruitiq-dev-ai-service-secret';
const SERVICE_JWT_CLOCK_TOLERANCE_SECONDS = 30;

export interface EvaluationActorContext {
  userId: string;
  email: string;
  userRole: UserRole;
  actorRole: ActorRole;
  tenantId?: string;
  tenantSource?: 'jwt' | 'header';
}

export interface ServicePrincipalContext {
  sub: string;
  iss: string;
  aud: string;
  tokenType: 'service';
  jti?: string;
}

export interface EvaluationAuthenticatedRequest extends AuthenticatedRequest {
  evalActor?: EvaluationActorContext;
  servicePrincipal?: ServicePrincipalContext;
}

export interface MintServiceJwtOptions {
  sub?: string;
  iss?: string;
  aud?: string;
  expiresInSeconds?: number;
  jti?: string;
}

/**
 * Emits a standards-compliant SRS §24.3 error envelope (`{ error: { code, message, referenceId } }`).
 */
export function sendEvaluationError(
  res: Response,
  status: number,
  code: string,
  message: string,
): Response<ApiErrorResponse> {
  return res.status(status).json({
    error: {
      code,
      message,
      referenceId: crypto.randomUUID(),
    },
  });
}

function extractBearerToken(req: AuthenticatedRequest): string | undefined {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return undefined;
  }
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : undefined;
}

function readJwtTenantClaim(token: string | undefined): unknown {
  if (!token) return undefined;
  const decoded = jwt.decode(token);
  if (!decoded || typeof decoded !== 'object') {
    return undefined;
  }
  const claims = decoded as Record<string, unknown>;
  return claims.tenantId ?? claims.tenant_id ?? claims.companyId;
}

/**
 * Resolves the shared HS256 secret used for Express <-> FastAPI service-to-service JWTs.
 * Fails closed in production if neither `AI_SERVICE_JWT_SECRET` nor `AI_SERVICE_TOKEN` is set.
 */
export function getServiceJwtSecret(): string {
  const primary = process.env.AI_SERVICE_JWT_SECRET?.trim();
  if (primary && primary.length > 0) return primary;

  const fallbackEnv = process.env.AI_SERVICE_TOKEN?.trim();
  if (fallbackEnv && fallbackEnv.length > 0) return fallbackEnv;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('AI_SERVICE_JWT_SECRET or AI_SERVICE_TOKEN is required in production');
  }
  return DEV_SERVICE_JWT_SECRET;
}

/**
 * Mints a short-lived HS256 service JWT for Express -> FastAPI calls (and tests).
 * Interoperates directly with `ai-service/app/modules/candidate_ranking/auth.py`.
 */
export function mintServiceJwt(options: MintServiceJwtOptions = {}): string {
  const {
    sub = 'recruitiq-express-api',
    iss = 'recruitiq-backend',
    aud = 'recruitiq-ai-service',
    expiresInSeconds = 300,
    jti = crypto.randomUUID(),
  } = options;

  return jwt.sign(
    {
      sub,
      iss,
      aud,
      token_type: 'service',
      jti,
    },
    getServiceJwtSecret(),
    {
      algorithm: 'HS256',
      expiresIn: expiresInSeconds,
    },
  );
}

/**
 * Delegates bearer token verification directly to DEV-04's `authenticate` middleware,
 * maps `req.user.role` to SRS `ActorRole`, and resolves tenant context from:
 *   1. Verified JWT claims (`tenantId` / `tenant_id` / `companyId`) for DEV-05 forward compatibility
 *   2. `x-tenant-id` request header validated via `EntityIdSchema`
 * Formats any auth error in SRS §24.3 `{ error: { code, message, referenceId } }`.
 */
export const authenticateEvaluationUser: RequestHandler = (
  req,
  res,
  next: NextFunction,
) => {
  const evalReq = req as EvaluationAuthenticatedRequest;

  authenticate(evalReq, res, (err?: unknown) => {
    if (err) {
      if (err instanceof AppError) {
        return sendEvaluationError(res, err.statusCode, err.code, err.message);
      }
      return sendEvaluationError(res, 401, 'UNAUTHORIZED', 'Authentication required');
    }

    if (!evalReq.user) {
      return sendEvaluationError(res, 401, 'UNAUTHORIZED', 'Authentication required');
    }

    const actorRole = mapUserRoleToActorRole(evalReq.user.role);
    if (!actorRole) {
      return sendEvaluationError(
        res,
        403,
        'FORBIDDEN',
        'Your account role is not authorized for candidate evaluations',
      );
    }

    let tenantId: string | undefined;
    let tenantSource: 'jwt' | 'header' | undefined;

    const bearerToken = extractBearerToken(evalReq);
    const jwtTenantClaim = readJwtTenantClaim(bearerToken);
    if (jwtTenantClaim !== undefined && jwtTenantClaim !== null && jwtTenantClaim !== '') {
      const parsedClaim = EntityIdSchema.safeParse(jwtTenantClaim);
      if (!parsedClaim.success) {
        return sendEvaluationError(
          res,
          400,
          'INVALID_TENANT_CLAIM',
          'Authenticated token contains a malformed tenant identifier',
        );
      }
      tenantId = parsedClaim.data;
      tenantSource = 'jwt';
    } else {
      const rawHeader = evalReq.headers['x-tenant-id'];
      const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
      if (headerValue !== undefined && headerValue !== '') {
        const parsedHeader = EntityIdSchema.safeParse(headerValue);
        if (!parsedHeader.success) {
          return sendEvaluationError(
            res,
            400,
            'INVALID_TENANT_HEADER',
            'x-tenant-id header must be a valid entity identifier',
          );
        }
        tenantId = parsedHeader.data;
        tenantSource = 'header';
      }
    }

    evalReq.evalActor = {
      userId: evalReq.user.id,
      email: evalReq.user.email,
      userRole: evalReq.user.role,
      actorRole,
      ...(tenantId !== undefined ? { tenantId, tenantSource } : {}),
    };

    return next();
  });
};

/**
 * Fails closed with SRS `403 TENANT_CONTEXT_REQUIRED` if no tenant context was resolved.
 */
export const requireTenantContext: RequestHandler = (
  req,
  res,
  next: NextFunction,
) => {
  const evalReq = req as EvaluationAuthenticatedRequest;
  if (!evalReq.evalActor) {
    return sendEvaluationError(res, 401, 'UNAUTHORIZED', 'Authentication required');
  }
  if (!evalReq.evalActor.tenantId) {
    return sendEvaluationError(
      res,
      403,
      'TENANT_CONTEXT_REQUIRED',
      'Tenant context is required (provide tenantId JWT claim or x-tenant-id header)',
    );
  }
  return next();
};

/**
 * Enforces role eligibility in the SRS §12.6 RBAC matrix for a route action.
 */
export function requireEvaluationAction(action: EvaluationAction): RequestHandler {
  return (req, res, next: NextFunction) => {
    const evalReq = req as EvaluationAuthenticatedRequest;
    if (!evalReq.evalActor) {
      return sendEvaluationError(res, 401, 'UNAUTHORIZED', 'Authentication required');
    }
    if (!isRoleEligibleForAction(evalReq.evalActor.actorRole, action)) {
      return sendEvaluationError(
        res,
        403,
        'FORBIDDEN',
        'You do not have permission to perform this action',
      );
    }
    return next();
  };
}

/**
 * Verifies internal HS256 Service-to-Service JWTs sent by FastAPI (`recruitiq-ai-service`)
 * to Express (`recruitiq-backend`). Rejects human user JWTs, wrong secrets, expired tokens,
 * and claim mismatches with SRS `401`.
 */
export const authenticateServiceJwt: RequestHandler = (
  req,
  res,
  next: NextFunction,
) => {
  const evalReq = req as EvaluationAuthenticatedRequest;
  const token = extractBearerToken(evalReq);

  if (!token) {
    return sendEvaluationError(
      res,
      401,
      'SERVICE_UNAUTHORIZED',
      'Service authentication token is required',
    );
  }

  let secret: string;
  try {
    secret = getServiceJwtSecret();
  } catch {
    return sendEvaluationError(
      res,
      500,
      'SERVICE_AUTH_MISCONFIGURED',
      'Internal service authentication is not configured',
    );
  }

  try {
    const verified = jwt.verify(token, secret, {
      algorithms: ['HS256'],
      clockTolerance: SERVICE_JWT_CLOCK_TOLERANCE_SECONDS,
    });

    if (!verified || typeof verified !== 'object') {
      return sendEvaluationError(
        res,
        401,
        'INVALID_SERVICE_TOKEN',
        'Invalid internal service token',
      );
    }

    const claims = verified as Record<string, unknown>;
    const tokenType = claims.token_type;
    const iss = claims.iss;
    const aud = claims.aud;
    const sub = claims.sub;
    const jti = claims.jti;

    if (
      tokenType !== 'service' ||
      iss !== 'recruitiq-ai-service' ||
      aud !== 'recruitiq-backend' ||
      typeof sub !== 'string' ||
      sub.trim().length === 0
    ) {
      return sendEvaluationError(
        res,
        401,
        'INVALID_SERVICE_TOKEN',
        'Token is not a valid recruitiq-ai-service internal JWT',
      );
    }

    evalReq.servicePrincipal = {
      sub: sub.trim(),
      iss,
      aud,
      tokenType: 'service',
      ...(typeof jti === 'string' && jti.trim().length > 0 ? { jti: jti.trim() } : {}),
    };

    return next();
  } catch {
    return sendEvaluationError(
      res,
      401,
      'INVALID_SERVICE_TOKEN',
      'Invalid or expired internal service token',
    );
  }
};
