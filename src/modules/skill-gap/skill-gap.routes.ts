import { randomUUID } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  authenticateEvaluationUser,
  requireTenantContext,
  type EvaluationAuthenticatedRequest,
} from '../evaluations/evaluations.auth';
import {
  createSkillGapHandlers,
  validateSkillGapRequest,
} from './skill-gap.controller';
import { SkillGapService, SkillGapServiceError } from './skill-gap.service';
import { SkillGapAiClient, type SkillGapAnalyzer } from './skill-gap.ai-client';
import { SkillGapReportRepository } from './skill-gap.repository';
import {
  skillGapApplicationParamsSchema,
  skillGapCorrectionInputSchema,
  skillGapPreApplicationCheckRequestSchema,
  skillGapReportParamsSchema,
} from './skill-gap.validation';
import type { SkillGapProviders } from './skill-gap.types';

const PRE_APPLICATION_WINDOW_MS = 60_000;
const PRE_APPLICATION_LIMIT = 10;

export interface SkillGapRouterOptions {
  providers?: SkillGapProviders;
  repository?: SkillGapReportRepository;
  analyzer?: SkillGapAnalyzer;
  preApplicationRateLimit?: {
    windowMs: number;
    limit: number;
  };
}

function unavailableDependency<T>(): Promise<T> {
  throw new SkillGapServiceError(
    503,
    'SKILL_GAP_DEPENDENCY_UNAVAILABLE',
    'A required skill-gap dependency is not configured',
  );
}

const defaultProviders: SkillGapProviders = {
  authContext: {
    async getContext(identity) {
      if (!identity) return unavailableDependency();
      return {
        ...identity,
        tenantId: identity.tenantSource === 'jwt' ? identity.tenantId : null,
        candidateId: null,
        assignedJobIds: [],
        assignedApplicationIds: [],
      };
    },
  },
  visibilityPolicy: {
    getPolicy: unavailableDependency,
  },
  aiConfiguration: {
    getConfiguration: unavailableDependency,
  },
  candidateSkills: {
    getSkills: unavailableDependency,
  },
  jobSkillMatrix: {
    getRequirements: unavailableDependency,
    getJobContext: unavailableDependency,
  },
  taxonomy: {
    getRelatedSkills: unavailableDependency,
  },
  customSkillSimilarity: {
    compare: unavailableDependency,
  },
  matchEvidence: {
    getEvidence: unavailableDependency,
  },
};

let configuredProviders = defaultProviders;
const runtimeProviders: SkillGapProviders = {
  authContext: {
    getContext: (identity) => configuredProviders.authContext.getContext(identity),
  },
  visibilityPolicy: {
    getPolicy: (input) => configuredProviders.visibilityPolicy.getPolicy(input),
  },
  aiConfiguration: {
    getConfiguration: (tenantId) =>
      configuredProviders.aiConfiguration.getConfiguration(tenantId),
  },
  candidateSkills: {
    getSkills: (input) => configuredProviders.candidateSkills.getSkills(input),
  },
  jobSkillMatrix: {
    getRequirements: (input) =>
      configuredProviders.jobSkillMatrix.getRequirements(input),
    getJobContext: (input) => {
      const getJobContext = configuredProviders.jobSkillMatrix.getJobContext;
      return getJobContext
        ? getJobContext(input)
        : unavailableDependency();
    },
  },
  taxonomy: {
    getRelatedSkills: (canonicalSkillId) =>
      configuredProviders.taxonomy.getRelatedSkills(canonicalSkillId),
  },
  customSkillSimilarity: {
    compare: (input) =>
      configuredProviders.customSkillSimilarity.compare(input),
  },
  matchEvidence: {
    getEvidence: (input) =>
      configuredProviders.matchEvidence.getEvidence(input),
  },
  applicantAverageComparison: {
    getComparison: (input) =>
      configuredProviders.applicantAverageComparison
        ? configuredProviders.applicantAverageComparison.getComparison(input)
        : Promise.resolve(null),
  },
};

export function configureSkillGapProviders(providers: SkillGapProviders): void {
  configuredProviders = providers;
}

const requireStaffTenantContext: RequestHandler = (req, res, next) => {
  const request = req as EvaluationAuthenticatedRequest;
  if (request.evalActor?.actorRole === 'CANDIDATE') return next();
  return requireTenantContext(req, res, next);
};

export function createSkillGapRouter(options: SkillGapRouterOptions = {}): Router {
  const service = new SkillGapService(
    options.providers ?? defaultProviders,
    options.repository ?? new SkillGapReportRepository(),
    options.analyzer ?? new SkillGapAiClient(),
  );
  const handlers = createSkillGapHandlers(service);
  const limiter = rateLimit({
    windowMs:
      options.preApplicationRateLimit?.windowMs ??
      readPositiveInt(process.env.SKILL_GAP_PREAPPLICATION_RATE_LIMIT_WINDOW_MS, PRE_APPLICATION_WINDOW_MS),
    limit:
      options.preApplicationRateLimit?.limit ??
      readPositiveInt(process.env.SKILL_GAP_PREAPPLICATION_RATE_LIMIT_MAX, PRE_APPLICATION_LIMIT),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const request = req as EvaluationAuthenticatedRequest;
      return `user:${request.user?.id ?? 'unauthenticated'}`;
    },
    handler: (_req, res) =>
      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many pre-application checks; please retry shortly',
          requestId: cryptoRandomId(),
        },
      }),
  });

  const router = Router();

  router.post(
    '/skill-gap/pre-application',
    authenticateEvaluationUser,
    limiter,
    validateSkillGapRequest({ body: skillGapPreApplicationCheckRequestSchema }),
    handlers.postPreApplicationCheck,
  );

  router.get(
    '/skill-gap/reports/:id/export',
    authenticateEvaluationUser,
    requireStaffTenantContext,
    validateSkillGapRequest({ params: skillGapReportParamsSchema }),
    handlers.exportReport,
  );

  router.patch(
    '/skill-gap/reports/:id/corrections',
    authenticateEvaluationUser,
    requireStaffTenantContext,
    validateSkillGapRequest({
      params: skillGapReportParamsSchema,
      body: skillGapCorrectionInputSchema,
    }),
    handlers.correctReport,
  );

  router.get(
    '/skill-gap/reports/:id',
    authenticateEvaluationUser,
    requireStaffTenantContext,
    validateSkillGapRequest({ params: skillGapReportParamsSchema }),
    handlers.getReport,
  );

  router.get(
    '/applications/:id/skill-gap',
    authenticateEvaluationUser,
    requireTenantContext,
    validateSkillGapRequest({ params: skillGapApplicationParamsSchema }),
    handlers.getApplicationReport,
  );

  router.get(
    '/candidates/me/skill-gap',
    authenticateEvaluationUser,
    handlers.getMyLatestReport,
  );

  return router;
}

function readPositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function cryptoRandomId(): string {
  return randomUUID();
}

const skillGapRouter = createSkillGapRouter({ providers: runtimeProviders });
export default skillGapRouter;
