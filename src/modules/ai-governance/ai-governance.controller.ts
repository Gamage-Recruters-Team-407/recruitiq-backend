// DEV-06 | ai-governance | controller
import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/errors';
import { AIGovernanceService } from './ai-governance.service';
import { AIFeatureKey, AIIssueType, AITicketStatus } from './ai-governance.types';
import {
  aiFeatureKeyEnum,
  createAIGovernanceTicketSchema,
  toggleKillSwitchSchema,
  updateAIGovernanceTicketSchema,
  upsertAIModelConfigSchema,
} from './ai-governance.validation';

export class AIGovernanceController {
  constructor(private readonly service = new AIGovernanceService()) {}

  listModels = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const models = await this.service.listModelConfigs();
      return res.json({ data: models });
    } catch (error) {
      return next(error);
    }
  };

  getModel = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedKey = aiFeatureKeyEnum.safeParse(req.params.featureKey);
      if (!parsedKey.success) {
        return next(new AppError('Invalid AI feature key', 400, 'INVALID_FEATURE_KEY'));
      }

      const model = await this.service.getModelConfig(parsedKey.data);
      return res.json({ data: model });
    } catch (error) {
      return next(error);
    }
  };

  upsertModel = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedKey = aiFeatureKeyEnum.safeParse(req.params.featureKey);
      if (!parsedKey.success) {
        return next(new AppError('Invalid AI feature key', 400, 'INVALID_FEATURE_KEY'));
      }

      const parsed = upsertAIModelConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const model = await this.service.upsertModelConfig(parsedKey.data as AIFeatureKey, {
        ...parsed.data,
        updatedBy: req.user?.id,
      });
      return res.json({ data: model });
    } catch (error) {
      return next(error);
    }
  };

  toggleKillSwitch = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsedKey = aiFeatureKeyEnum.safeParse(req.params.featureKey);
      if (!parsedKey.success) {
        return next(new AppError('Invalid AI feature key', 400, 'INVALID_FEATURE_KEY'));
      }

      const parsed = toggleKillSwitchSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const model = await this.service.toggleKillSwitch(
        parsedKey.data,
        parsed.data.killSwitchFlag,
        req.user?.id
      );
      return res.json({ data: model });
    } catch (error) {
      return next(error);
    }
  };

  createTicket = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createAIGovernanceTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const ticket = await this.service.createTicket({
        ...parsed.data,
        reporterId: req.user?.id || 'anonymous',
      });
      return res.status(201).json({ data: ticket });
    } catch (error) {
      return next(error);
    }
  };

  listTickets = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const resolutionStatus =
        typeof req.query.resolutionStatus === 'string'
          ? (req.query.resolutionStatus as AITicketStatus)
          : undefined;
      const issueType =
        typeof req.query.issueType === 'string'
          ? (req.query.issueType as AIIssueType)
          : undefined;

      const tickets = await this.service.listTickets({ companyId, resolutionStatus, issueType });
      return res.json({ data: tickets });
    } catch (error) {
      return next(error);
    }
  };

  getTicketById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const ticket = await this.service.getTicketById(String(req.params.id));
      return res.json({ data: ticket });
    } catch (error) {
      return next(error);
    }
  };

  updateTicket = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = updateAIGovernanceTicketSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const ticket = await this.service.updateTicket(String(req.params.id), {
        ...parsed.data,
        resolvedBy: req.user?.id,
      });
      return res.json({ data: ticket });
    } catch (error) {
      return next(error);
    }
  };
}
