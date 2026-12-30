// DEV-06 | policies | routes
import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.middleware';
import { PoliciesController } from './policies.controller';

const router = Router();
const controller = new PoliciesController();

router.use(authenticate);

router.get('/', controller.list);
router.get('/tenant/:companyId', controller.getTenantConfig);
router.put('/tenant/:companyId', authorize('ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'), controller.upsertTenantConfig);
router.get('/:id', controller.getById);
router.post('/', authorize('ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'), controller.create);
router.patch('/:id', authorize('ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'), controller.update);
router.delete('/:id', authorize('ADMIN', 'SUPER_ADMIN'), controller.remove);

export default router;
