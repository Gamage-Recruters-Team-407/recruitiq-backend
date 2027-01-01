// DEV-16 | evaluations | Express routes (per-route auth/RBAC/tenant/validation — NEVER root router.use!)
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import {
  authenticateEvaluationUser,
  authenticateServiceJwt,
  requireEvaluationAction,
  requireTenantContext,
  sendEvaluationError,
} from './evaluations.auth';
import {
  getAssessmentSummaryHandler,
  getEvaluationHandler,
  getEvaluationHistoryHandler,
  getJobRankingsHandler,
  getReasonCodesHandler,
  ingestInternalEvaluationResultHandler,
  overrideEvaluationHandler,
  patchQuestionHandler,
  rescoreJobRankingsHandler,
  validateEvaluationRequest,
} from './evaluations.controller';
import {
  ApplicationIdParamsSchema,
  EvaluationIdParamsSchema,
  GetReasonCodesQuerySchema,
  InternalEvaluationResultBodySchema,
  JobRankingsParamsSchema,
  JobRankingsQuerySchema,
  OverrideEvaluationBodySchema,
  PatchQuestionBodySchema,
  PatchQuestionParamsSchema,
  RescoreJobRankingsBodySchema,
} from './evaluations.validation';

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function loadOpenApiSpec(): Record<string, unknown> {
  const specPath = path.resolve(
    __dirname,
    '../../../docs/api/dev16-evaluations-openapi.json',
  );
  const raw = fs.readFileSync(specPath, 'utf-8');
  return JSON.parse(raw) as Record<string, unknown>;
}

const openApiSpec = loadOpenApiSpec();

const evaluationWriteRateLimiter = rateLimit({
  windowMs: parsePositiveInt(process.env.EVAL_WRITE_RATE_LIMIT_WINDOW_MS, 60_000),
  limit: parsePositiveInt(process.env.EVAL_WRITE_RATE_LIMIT_MAX, 120),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.EVAL_DISABLE_RATE_LIMIT === 'true',
  handler: (_req, res) => {
    sendEvaluationError(
      res,
      429,
      'RATE_LIMITED',
      'Too many evaluation write requests; please retry shortly',
    );
  },
});

/**
 * Public DEV-16 router mounted under `/api` BEFORE DEV-11 `/jobs`.
 * CRITICAL: Never use `router.use(middleware)` at root so unrelated `/api/*` routes
 * (DEV-04 `/auth`, `/users`, DEV-11 `/jobs`, `/health`) are never intercepted.
 */
export const evaluationsRouter = Router();

// 0. DEV-16 Swagger UI & OpenAPI 3.1.0 Spec (scoped under /api/evaluations/docs so DEV-05 /api/docs stays untouched)
evaluationsRouter.get('/docs.json', (_req, res) => {
  return res.status(200).json(openApiSpec);
});
evaluationsRouter.get('/evaluations/docs.json', (_req, res) => {
  return res.status(200).json(openApiSpec);
});
evaluationsRouter.use(
  '/evaluations/docs',
  swaggerUi.serve,
  swaggerUi.setup(openApiSpec, {
    customSiteTitle: 'RecruitIQ DEV-16 API Docs',
  }),
);

// 1. GET /api/evaluations/meta/reason-codes (any authenticated staff role; no tenant header required)
evaluationsRouter.get(
  '/evaluations/meta/reason-codes',
  authenticateEvaluationUser,
  requireEvaluationAction('VIEW_REASON_CODES'),
  validateEvaluationRequest({ query: GetReasonCodesQuerySchema }),
  getReasonCodesHandler,
);

// 2. GET /api/jobs/:id/rankings
evaluationsRouter.get(
  '/jobs/:id/rankings',
  authenticateEvaluationUser,
  requireEvaluationAction('VIEW_LEADERBOARD'),
  requireTenantContext,
  validateEvaluationRequest({
    params: JobRankingsParamsSchema,
    query: JobRankingsQuerySchema,
  }),
  getJobRankingsHandler,
);

// 3. POST /api/jobs/:id/rankings/rescore (Recruiter only, BR-008)
evaluationsRouter.post(
  '/jobs/:id/rankings/rescore',
  authenticateEvaluationUser,
  requireEvaluationAction('TRIGGER_RESCORE'),
  requireTenantContext,
  evaluationWriteRateLimiter,
  validateEvaluationRequest({
    params: JobRankingsParamsSchema,
    body: RescoreJobRankingsBodySchema,
  }),
  rescoreJobRankingsHandler,
);

// 4. GET /api/evaluations/:id/history (registered before /evaluations/:id)
evaluationsRouter.get(
  '/evaluations/:id/history',
  authenticateEvaluationUser,
  requireEvaluationAction('VIEW_HISTORY'),
  requireTenantContext,
  validateEvaluationRequest({ params: EvaluationIdParamsSchema }),
  getEvaluationHistoryHandler,
);

// 5. GET /api/evaluations/:id
evaluationsRouter.get(
  '/evaluations/:id',
  authenticateEvaluationUser,
  requireEvaluationAction('VIEW_SCORECARD'),
  requireTenantContext,
  validateEvaluationRequest({ params: EvaluationIdParamsSchema }),
  getEvaluationHandler,
);

// 6. POST /api/evaluations/:id/override
evaluationsRouter.post(
  '/evaluations/:id/override',
  authenticateEvaluationUser,
  requireEvaluationAction('SUBMIT_OVERRIDE'),
  requireTenantContext,
  evaluationWriteRateLimiter,
  validateEvaluationRequest({
    params: EvaluationIdParamsSchema,
    body: OverrideEvaluationBodySchema,
  }),
  overrideEvaluationHandler,
);

// 7. PATCH /api/evaluations/:id/questions/:qid
evaluationsRouter.patch(
  '/evaluations/:id/questions/:qid',
  authenticateEvaluationUser,
  requireEvaluationAction('MANAGE_QUESTIONS'),
  requireTenantContext,
  evaluationWriteRateLimiter,
  validateEvaluationRequest({
    params: PatchQuestionParamsSchema,
    body: PatchQuestionBodySchema,
  }),
  patchQuestionHandler,
);

// 8. GET /api/applications/:id/assessment-summary
evaluationsRouter.get(
  '/applications/:id/assessment-summary',
  authenticateEvaluationUser,
  requireEvaluationAction('VIEW_ASSESSMENT_SUMMARY'),
  requireTenantContext,
  validateEvaluationRequest({ params: ApplicationIdParamsSchema }),
  getAssessmentSummaryHandler,
);

/**
 * Internal DEV-16 service-to-service router mounted under `/internal`.
 * Protected strictly by HS256 ServiceJWT (`iss: recruitiq-ai-service`, `aud: recruitiq-backend`).
 */
export const internalEvaluationsRouter = Router();

// 9. POST /internal/v1/evaluations/result (FastAPI -> Express callback)
internalEvaluationsRouter.post(
  '/v1/evaluations/result',
  authenticateServiceJwt,
  validateEvaluationRequest({ body: InternalEvaluationResultBodySchema }),
  ingestInternalEvaluationResultHandler,
);

export default evaluationsRouter;
