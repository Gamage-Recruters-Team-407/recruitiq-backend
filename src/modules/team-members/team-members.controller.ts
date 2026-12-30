// DEV-06 | team-members | controller
import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/errors';
import { TeamMembersService } from './team-members.service';
import { TeamMemberRole, TeamMemberStatus } from './team-members.types';
import { createTeamMemberSchema, updateTeamMemberSchema } from './team-members.validation';

export class TeamMembersController {
  constructor(private readonly service = new TeamMembersService()) {}

  create = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const parsed = createTeamMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const member = await this.service.createTeamMember({
        ...parsed.data,
        invitedBy: req.user?.id,
      });
      return res.status(201).json({ data: member });
    } catch (error) {
      return next(error);
    }
  };

  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
      const departmentId =
        typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
      const role = typeof req.query.role === 'string' ? (req.query.role as TeamMemberRole) : undefined;
      const status =
        typeof req.query.status === 'string' ? (req.query.status as TeamMemberStatus) : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;

      const members = await this.service.listTeamMembers({
        companyId,
        departmentId,
        role,
        status,
        search,
      });
      return res.json({ data: members });
    } catch (error) {
      return next(error);
    }
  };

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const member = await this.service.getTeamMemberById(String(req.params.id));
      return res.json({ data: member });
    } catch (error) {
      return next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateTeamMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        return next(
          new AppError(parsed.error.issues[0]?.message || 'Validation failed', 400, 'VALIDATION_ERROR')
        );
      }

      const member = await this.service.updateTeamMember(String(req.params.id), parsed.data);
      return res.json({ data: member });
    } catch (error) {
      return next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      await this.service.deleteTeamMember(String(req.params.id));
      return res.status(204).send();
    } catch (error) {
      return next(error);
    }
  };
}
