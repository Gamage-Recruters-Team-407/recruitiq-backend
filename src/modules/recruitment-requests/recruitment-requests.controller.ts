// DEV-11 | recruitment-requests | controller
import { NextFunction, Request, Response } from 'express';
import { RecruitmentRequestsService } from './recruitment-requests.service';
import {
  createRecruitmentRequestSchema,
  updateRequestStatusSchema,
} from './recruitment-requests.validation';
import { RecruitmentRequestStatus } from './recruitment-requests.types';

export interface DevAuthRequest extends Request {
  devUser?: { id: string; role: string; tenantId: string };
}

export class RecruitmentRequestsController {
  constructor(private readonly service = new RecruitmentRequestsService()) {}

  create = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createRecruitmentRequestSchema.safeParse(req.body);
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
      const status =
        typeof req.query.status === 'string'
          ? (req.query.status as RecruitmentRequestStatus)
          : undefined;
      const departmentId =
        typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;

      const items = await this.service.list(tenantId, { status, departmentId });
      return res.json({ data: items });
    } catch (err) {
      next(err);
    }
  };

  updateStatus = async (req: DevAuthRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = updateRequestStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const { tenantId } = req.devUser!;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const updated = await this.service.updateStatus(id, tenantId, parsed.data);
      return res.json({ data: updated });
    } catch (err) {
      next(err);
    }
  };
}