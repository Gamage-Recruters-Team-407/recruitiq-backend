// DEV-11 | jobs | routes
import { NextFunction, Response, Router } from 'express';
import { DevAuthRequest, JobsController } from './jobs.controller';

const router = Router();
const controller = new JobsController();

// Dedicated public router for /api/public/jobs alias (duplicate logic නැතුව)
export const publicJobsRouter = Router();
publicJobsRouter.get('/', controller.listPublic);
publicJobsRouter.get('/:id', controller.getPublicById);

// Public discovery endpoints under /api/jobs/public (no auth required)
router.get('/public', controller.listPublic);
router.get('/public/:id', controller.getPublicById);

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
  '/templates',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER'),
  controller.createTemplate
);

router.get(
  '/templates',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.listTemplates
);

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

router.get(
  '/:id/versions',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.listVersions
);

router.patch(
  '/:id',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER'),
  controller.update
);

router.post(
  '/:id/hiring-team',
  tempRoles('HIRING_MANAGER', 'COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER'),
  controller.assignHiringTeam
);

router.post(
  '/:id/approve',
  tempRoles('COMPANY_ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'),
  controller.approve
);

router.post(
  '/:id/publish',
  tempRoles('COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.publish
);

router.post(
  '/:id/close',
  tempRoles('COMPANY_ADMIN', 'HR_MANAGER', 'RECRUITER', 'SUPER_ADMIN'),
  controller.close
);

export default router;