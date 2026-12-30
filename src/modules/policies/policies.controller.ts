// DEV-06 | policies | controller
import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/errors';
import { PoliciesService } from './policies.service';
import { PolicyCategory } from './policies.types';
import {
  createPolicySchema,
  updatePolicySchema,
  upsertTenantPolicyConfigSchema,
} from './policies.validation';

export class PoliciesController {
  constructor(private readonly service = new PoliciesService()) {}

  create = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createPolicySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const policy = await this.service.createPolicy({
        ...parsed.data,
        updatedBy: req.user?.id,
      });
      return res.status(201).json({ data: policy });
    } catch (error) {
      return next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const category =
        typeof req.query.category === 'string' ? (req.query.category as PolicyCategory) : undefined;
      const isActive =
        req.query.isActive === 'true'
          ? true
          : req.query.isActive === 'false'
            ? false
            : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;

      const policies = await this.service.listPolicies({ companyId, category, isActive, search });
      return res.json({ data: policies });
    } catch (error) {
      return next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const policy = await this.service.getPolicyById(String(req.params.id));
      return res.json({ data: policy });
    } catch (error) {
      return next(error);
    }
  };

  update = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = updatePolicySchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const policy = await this.service.updatePolicy(String(req.params.id), {
        ...parsed.data,
        updatedBy: req.user?.id,
      });
      return res.json({ data: policy });
    } catch (error) {
      return next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deletePolicy(String(req.params.id));
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  };

  getTenantConfig = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const config = await this.service.getTenantConfig(String(req.params.companyId));
      return res.json({ data: config });
    } catch (error) {
      return next(error);
    }
  };

  upsertTenantConfig = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = upsertTenantPolicyConfigSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const config = await this.service.upsertTenantConfig(String(req.params.companyId), {
        ...parsed.data,
        updatedBy: req.user?.id,
      });
      return res.json({ data: config });
    } catch (error) {
      return next(error);
    }
  };
}
