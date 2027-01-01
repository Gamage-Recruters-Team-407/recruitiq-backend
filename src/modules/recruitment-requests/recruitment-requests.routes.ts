// DEV-11 | recruitment-requests | routes
import { NextFunction, Response, Router } from 'express';
import {
  DevAuthRequest,
  RecruitmentRequestsController,
} from './recruitment-requests.controller';

const router = Router();
const controller = new RecruitmentRequestsController();

// Temporary local DEV-11 guard until DEV-04 auth middleware is ready
const tempDevAuth = (req: DevAuthRequest, res: Response, next: NextFunction) => {
  const userId = req.header('x-user-id');
  const tenantId = req.header('x-tenant-id');
  const role = req.header('x-user-role') || 'HIRING_MANAGER';

  if (!userId || !tenantId) {
    return res.status(401).json({ message: 'Missing x-user-id or x-tenant-id header' });
  }

  req.devUser = { id: userId, role, tenantId };
  next();
};

const tempRoles = (...roles: string[]) => {
  return (req: DevAuthRequest, res: Response, next: NextFunction) => {
    if (!req.devUser) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!roles.includes(req.devUser.role)) {
      return res.status(403).json({ message: 'Forbidden for this role' });
    }
    next();
  };
};

router.use(tempDevAuth);

router.post(
  '/',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER'),
  controller.create
);

router.get(
  '/',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.list
);

router.patch(
  '/:id/status',
  tempRoles('COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.updateStatus
);

export default router;
