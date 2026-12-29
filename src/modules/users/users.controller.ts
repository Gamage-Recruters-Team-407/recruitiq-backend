import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { UsersService } from './users.service';

export class UsersController {
  constructor(private readonly service = new UsersService()) {}

  me = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await this.service.getById(req.user!.id);
      return res.json({ data: user });
    } catch (err) {
      next(err);
    }
  };

  getRoles = (_req: AuthenticatedRequest, res: Response) => {
    return res.json({ data: this.service.getAvailableRoles() });
  };
}
