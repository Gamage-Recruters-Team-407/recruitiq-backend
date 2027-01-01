import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { UsersController } from './users.controller';

const router = Router();
const controller = new UsersController();

router.get('/roles', controller.getRoles);
router.get('/me', authenticate, controller.me);

export default router;
