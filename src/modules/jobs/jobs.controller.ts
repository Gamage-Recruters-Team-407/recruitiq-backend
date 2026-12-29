// DEV-11 | jobs | controller
// DEV-11 | jobs | controller
import { NextFunction, Request, Response } from 'express';
import { JobsService } from './jobs.service';
import {
  assignHiringTeamSchema,
  createJobSchema,
  createJobTemplateSchema,
  updateJobSchema,
} from './jobs.validation';
import { EmploymentType, JobStatus } from './jobs.types';

export interface DevAuthRequest extends Request {
  devUser?: { id: string; role: string; tenantId: string };
}

export class JobsController {
  constructor(private readonly service = new JobsService()) {}

  private getParamId(req: Request): string {
    return Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  }

  create = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createJobSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const { tenantId, id: userId } = req.devUser!;
      const created = await this.service.create(tenantId, userId, parsed.data);
      return res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  };

  list = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const { tenantId } = req.devUser!;
      const items = await this.service.listByTenant(tenantId, {
        status: typeof req.query.status === 'string' ? (req.query.status as JobStatus) : undefined,
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        employmentType:
          typeof req.query.employmentType === 'string'
            ? (req.query.employmentType as EmploymentType)
            : undefined,
      });
      return res.json({ data: items });
    } catch (err) {
      next(err);
    }
  };

  listPublic = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const items = await this.service.listPublishedPublic({
        departmentId: typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        employmentType:
          typeof req.query.employmentType === 'string'
            ? (req.query.employmentType as EmploymentType)
            : undefined,
      });
      return res.json({ data: items });
    } catch (err) {
      next(err);
    }
  };

  getPublicById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const job = await this.service.getPublishedPublicById(this.getParamId(req));
      return res.json({ data: job });
    } catch (err) {
      next(err);
    }
  };

  listVersions = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const versions = await this.service.listVersions(
        this.getParamId(req),
        req.devUser!.tenantId
      );
      return res.json({ data: versions });
    } catch (err) {
      next(err);
    }
  };

  update = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = updateJobSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const updated = await this.service.update(
        this.getParamId(req),
        req.devUser!.tenantId,
        parsed.data,
        req.devUser!.id
      );
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };

  assignHiringTeam = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = assignHiringTeamSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const updated = await this.service.assignHiringTeam(
        this.getParamId(req),
        req.devUser!.tenantId,
        parsed.data.members
      );
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };

  createTemplate = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createJobTemplateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const created = await this.service.createTemplate(
        req.devUser!.tenantId,
        req.devUser!.id,
        parsed.data
      );
      return res.status(201).json({ data: created });
    } catch (err) {
      next(err);
    }
  };

  listTemplates = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const items = await this.service.listTemplates(req.devUser!.tenantId);
      return res.json({ data: items });
    } catch (err) {
      next(err);
    }
  };

  approve = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.service.approve(this.getParamId(req), req.devUser!.tenantId);
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };

  publish = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.service.publish(this.getParamId(req), req.devUser!.tenantId);
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };

  close = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const updated = await this.service.close(this.getParamId(req), req.devUser!.tenantId);
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };
}