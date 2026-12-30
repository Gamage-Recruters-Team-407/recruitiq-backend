// DEV-06 | departments | routes
import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.middleware';
import { DepartmentsController } from './departments.controller';

const router = Router();
const controller = new DepartmentsController();

router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', controller.getById);
router.post('/', authorize('ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'), controller.create);
router.patch('/:id', authorize('ADMIN', 'HR_MANAGER', 'SUPER_ADMIN'), controller.update);
router.delete('/:id', authorize('ADMIN', 'SUPER_ADMIN'), controller.remove);

export default router;
