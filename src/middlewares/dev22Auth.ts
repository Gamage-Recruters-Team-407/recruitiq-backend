import type { NextFunction, Request, Response } from 'express';
import { authenticate, type AuthenticatedRequest } from './auth.middleware';
import { AppError } from '../utils/errors';
import { UsersRepository } from '../modules/users/users.repository';
import type { UserRole as GroupUserRole } from '../modules/users/users.types';
import type { UserRole as Dev22Role } from '../types/auth';

export interface Dev22User {
  id: string;
  name: string;
  email: string;
  role: Dev22Role;
  companyId: string | null;
  accountStatus: 'ACTIVE';
}

declare global {
  namespace Express {
    interface Request {
      dev22User?: Dev22User;
    }
  }
}

const usersRepository = new UsersRepository();

const ROLE_MAP: Record<GroupUserRole, Dev22Role> = {
  JOB_SEEKER: 'CANDIDATE',
  HR_MANAGER: 'HR_RECRUITER',
  ADMIN: 'COMPANY_ADMIN',
  HIRING_MANAGER: 'HIRING_MANAGER',
  INTERVIEWER: 'INTERVIEWER',
  SUPER_ADMIN: 'SUPER_ADMIN',
};

/**
 * DEV-22 adapter.
 * Group authenticate middleware must run before this middleware.
 * User details are loaded from MongoDB, not from client headers.
 */
export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authenticatedUser = (req as AuthenticatedRequest).user;

    if (!authenticatedUser) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    const user = await usersRepository.findById(authenticatedUser.id);

    if (!user) {
      next(new AppError('User account not found', 401, 'INVALID_USER'));
      return;
    }

    if (!user.isActive) {
      next(new AppError('Account is not active', 403, 'ACCOUNT_INACTIVE'));
      return;
    }

    if (user.role !== authenticatedUser.role) {
      next(new AppError('Authentication role is no longer valid', 401, 'INVALID_TOKEN'));
      return;
    }

    req.dev22User = {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: ROLE_MAP[user.role],
      companyId: null,
      accountStatus: 'ACTIVE',
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireRoles(...allowedRoles: Dev22Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.dev22User) {
      next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
      return;
    }

    if (!allowedRoles.includes(req.dev22User.role)) {
      next(new AppError('Forbidden for this role', 403, 'FORBIDDEN'));
      return;
    }

    next();
  };
}

// Re-export Group authentication for DEV-22 route integration.
export { authenticate };
