// DEV-16 | evaluations | HTTP controllers & Zod v4 request validation middleware
import type { NextFunction, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import {
  type EvaluationAuthenticatedRequest,
  sendEvaluationError,
} from './evaluations.auth';
import { evaluationsService } from './evaluations.service';

export interface RequestValidationSchemas {
  params?: ZodType<unknown>;
  query?: ZodType<unknown>;
  body?: ZodType<unknown>;
}

function formatZodIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  return issues
    .map((issue) => {
      const pathPrefix = issue.path.length > 0 ? `${issue.path.map(String).join('.')}: ` : '';
      return `${pathPrefix}${issue.message}`;
    })
    .join('; ');
}

/**
 * Validates `req.params`, `req.query`, and/or `req.body` against Zod v4 schemas
 * and returns a standards-compliant SRS §24.3 `400 VALIDATION_ERROR` on failure.
 */
export function validateEvaluationRequest(
  schemas: RequestValidationSchemas,
): RequestHandler {
  return (req, res, next: NextFunction) => {
    if (schemas.params) {
      const parsedParams = schemas.params.safeParse(req.params);
      if (!parsedParams.success) {
        return sendEvaluationError(
          res,
          400,
          'VALIDATION_ERROR',
          formatZodIssues(parsedParams.error.issues),
        );
      }
    }

    if (schemas.query) {
      const parsedQuery = schemas.query.safeParse(req.query);
      if (!parsedQuery.success) {
        return sendEvaluationError(
          res,
          400,
          'VALIDATION_ERROR',
          formatZodIssues(parsedQuery.error.issues),
        );
      }
    }

    if (schemas.body) {
      const parsedBody = schemas.body.safeParse(req.body ?? {});
      if (!parsedBody.success) {
        return sendEvaluationError(
          res,
          400,
          'VALIDATION_ERROR',
          formatZodIssues(parsedBody.error.issues),
        );
      }
      req.body = parsedBody.data;
    }

    return next();
  };
}

function createPhase1NotImplementedHandler(endpointLabel: string): RequestHandler {
  return (req, res: Response) => {
    const evalReq = req as EvaluationAuthenticatedRequest;
    const contextSuffix = evalReq.evalActor
      ? ` [verified actor_role=${evalReq.evalActor.actorRole}, tenant_id=${evalReq.evalActor.tenantId ?? 'none'}]`
      : evalReq.servicePrincipal
        ? ` [verified service_sub=${evalReq.servicePrincipal.sub}]`
        : '';

    return sendEvaluationError(
      res,
      501,
      'NOT_IMPLEMENTED',
      `${endpointLabel} is a Phase 1 contract stub (auth, RBAC, tenant, and Zod validation succeeded)${contextSuffix}`,
    );
  };
}

/**
 * Live endpoint: GET /api/evaluations/meta/reason-codes
 */
export const getReasonCodesHandler: RequestHandler = (_req, res) => {
  const payload = evaluationsService.getReasonCodes();
  return res.status(200).json(payload);
};

export const getJobRankingsHandler = createPhase1NotImplementedHandler(
  'GET /api/jobs/:id/rankings',
);

export const rescoreJobRankingsHandler = createPhase1NotImplementedHandler(
  'POST /api/jobs/:id/rankings/rescore',
);

export const getEvaluationHandler = createPhase1NotImplementedHandler(
  'GET /api/evaluations/:id',
);

export const getEvaluationHistoryHandler = createPhase1NotImplementedHandler(
  'GET /api/evaluations/:id/history',
);

export const overrideEvaluationHandler = createPhase1NotImplementedHandler(
  'POST /api/evaluations/:id/override',
);

export const patchQuestionHandler = createPhase1NotImplementedHandler(
  'PATCH /api/evaluations/:id/questions/:qid',
);

export const getAssessmentSummaryHandler = createPhase1NotImplementedHandler(
  'GET /api/applications/:id/assessment-summary',
);

export const ingestInternalEvaluationResultHandler = createPhase1NotImplementedHandler(
  'POST /internal/v1/evaluations/result',
);
