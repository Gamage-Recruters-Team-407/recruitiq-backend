// DEV-06 | departments | controller
import { NextFunction, Request, Response } from 'express';
import { AppError } from '../../utils/errors';
import { DepartmentsService } from './departments.service';
import { createDepartmentSchema, updateDepartmentSchema } from './departments.validation';

export class DepartmentsController {
  constructor(private readonly service = new DepartmentsService()) {}

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createDepartmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const department = await this.service.createDepartment(parsed.data);
      return res.status(201).json({ data: department });
    } catch (error) {
      return next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const isActive =
        req.query.isActive === 'true'
          ? true
          : req.query.isActive === 'false'
            ? false
            : undefined;

      const departments = await this.service.listDepartments({ companyId, isActive, search });
      return res.json({ data: departments });
    } catch (error) {
      return next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const department = await this.service.getDepartmentById(String(req.params.id));
      return res.json({ data: department });
    } catch (error) {
      return next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateDepartmentSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const department = await this.service.updateDepartment(String(req.params.id), parsed.data);
      return res.json({ data: department });
    } catch (error) {
      return next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deleteDepartment(String(req.params.id));
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  };
}
