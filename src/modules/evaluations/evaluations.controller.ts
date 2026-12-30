// DEV-16 | evaluations | Live Express HTTP Controllers & Zod v4 Validation Middleware
import type { NextFunction, RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import {
  type EvaluationActorContext,
  type EvaluationAuthenticatedRequest,
  sendEvaluationError,
} from './evaluations.auth';
import { EvaluationImmutabilityError } from './evaluations.model';
import { RepositoryError } from './evaluations.repository';
import {
  EvaluationServiceError,
  evaluationsService,
} from './evaluations.service';
import type {
  ApplicationIdParams,
  EvaluationIdParams,
  InternalEvaluationResultBody,
  JobRankingsParams,
  JobRankingsQuery,
  OverrideEvaluationBody,
  PatchQuestionBody,
  PatchQuestionParams,
  RescoreJobRankingsBody,
} from './evaluations.types';

export interface EvaluationValidatedRequest extends EvaluationAuthenticatedRequest {
  validatedParams?: unknown;
  validatedQuery?: unknown;
  validatedBody?: unknown;
}

export interface RequestValidationSchemas {
  params?: ZodType<unknown>;
  query?: ZodType<unknown>;
  body?: ZodType<unknown>;
}

function formatZodIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): string {
  return issues
    .map((issue) => {
      const pathPrefix =
        issue.path.length > 0 ? `${issue.path.map(String).join('.')}: ` : '';
      return `${pathPrefix}${issue.message}`;
    })
    .join('; ');
}

function readCorrelationId(req: EvaluationValidatedRequest): string | undefined {
  const raw = req.headers['x-correlation-id'];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function requireEvalActor(
  req: EvaluationValidatedRequest,
  res: Response,
): EvaluationActorContext | null {
  if (!req.evalActor) {
    sendEvaluationError(res, 401, 'UNAUTHORIZED', 'Authentication required');
    return null;
  }
  return req.evalActor;
}

/**
 * Central SRS §24.3 error mapper. Never exposes stack traces or internal details on 500.
 */
export function handleEvaluationControllerError(
  res: Response,
  err: unknown,
): Response {
  if (err instanceof EvaluationServiceError) {
    return sendEvaluationError(res, err.statusCode, err.code, err.message);
  }
  if (err instanceof RepositoryError) {
    return sendEvaluationError(res, err.statusCode, err.code, err.message);
  }
  if (err instanceof EvaluationImmutabilityError) {
    return sendEvaluationError(res, 409, err.code, err.message);
  }
  return sendEvaluationError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected error occurred while processing the evaluation request',
  );
}

/**
 * Validates `req.params`, `req.query`, and/or `req.body` against Zod v4 schemas
 * and returns a standards-compliant SRS §24.3 `400 VALIDATION_ERROR` on failure.
 * Express 5 safe: stores parsed values on `validatedParams`/`validatedQuery`/`validatedBody`
 * instead of mutating Express 5's read-only `req.query` getter.
 */
export function validateEvaluationRequest(
  schemas: RequestValidationSchemas,
): RequestHandler {
  return (req, res, next: NextFunction) => {
    const validatedReq = req as EvaluationValidatedRequest;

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
      validatedReq.validatedParams = parsedParams.data;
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
      validatedReq.validatedQuery = parsedQuery.data;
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
      validatedReq.validatedBody = parsedBody.data;
      req.body = parsedBody.data;
    }

    return next();
  };
}

// ============================================================================
// Live Route Handlers
// ============================================================================

/**
 * GET /api/evaluations/meta/reason-codes -> 200
 */
export const getReasonCodesHandler: RequestHandler = (_req, res) => {
  const payload = evaluationsService.getReasonCodes();
  return res.status(200).json(payload);
};

/**
 * GET /api/jobs/:id/rankings -> 200
 */
export const getJobRankingsHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as JobRankingsParams;
    const query = evalReq.validatedQuery as JobRankingsQuery;
    const leaderboard = await evaluationsService.getJobRankings(
      actor,
      params.id,
      query,
    );
    return res.status(200).json(leaderboard);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * POST /api/jobs/:id/rankings/rescore -> 202
 */
export const rescoreJobRankingsHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as JobRankingsParams;
    const body = (evalReq.validatedBody ?? {}) as RescoreJobRankingsBody;
    const result = await evaluationsService.rescoreJobRankings(
      actor,
      params.id,
      body,
      readCorrelationId(evalReq),
    );
    return res.status(202).json(result);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * GET /api/evaluations/:id -> 200
 */
export const getEvaluationHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as EvaluationIdParams;
    const evaluation = await evaluationsService.getEvaluationById(
      actor,
      params.id,
    );
    return res.status(200).json(evaluation);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * GET /api/evaluations/:id/history -> 200
 */
export const getEvaluationHistoryHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as EvaluationIdParams;
    const history = await evaluationsService.getEvaluationHistory(
      actor,
      params.id,
    );
    return res.status(200).json(history);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * POST /api/evaluations/:id/override -> 201
 */
export const overrideEvaluationHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as EvaluationIdParams;
    const body = evalReq.validatedBody as OverrideEvaluationBody;
    const createdOverride = await evaluationsService.createEvaluationOverride(
      actor,
      params.id,
      body,
      readCorrelationId(evalReq),
    );
    return res.status(201).json(createdOverride);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * PATCH /api/evaluations/:id/questions/:qid -> 200
 */
export const patchQuestionHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as PatchQuestionParams;
    const body = evalReq.validatedBody as PatchQuestionBody;
    const updatedQuestion = await evaluationsService.patchSuggestedQuestion(
      actor,
      params.id,
      params.qid,
      body,
    );
    return res.status(200).json(updatedQuestion);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * GET /api/applications/:id/assessment-summary -> 200
 */
export const getAssessmentSummaryHandler: RequestHandler = async (req, res) => {
  const evalReq = req as EvaluationValidatedRequest;
  const actor = requireEvalActor(evalReq, res);
  if (!actor) return;

  try {
    const params = evalReq.validatedParams as ApplicationIdParams;
    const summary = await evaluationsService.getAssessmentSummary(
      actor,
      params.id,
    );
    return res.status(200).json(summary);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};

/**
 * POST /internal/v1/evaluations/result -> 201
 */
export const ingestInternalEvaluationResultHandler: RequestHandler = async (
  req,
  res,
) => {
  const evalReq = req as EvaluationValidatedRequest;

  try {
    const body = evalReq.validatedBody as InternalEvaluationResultBody;
    const ack = await evaluationsService.ingestInternalEvaluationResult(body);
    return res.status(201).json(ack);
  } catch (err: unknown) {
    return handleEvaluationControllerError(res, err);
  }
};
