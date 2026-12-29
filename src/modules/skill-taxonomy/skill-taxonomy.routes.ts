// DEV-10 | skill-taxonomy | routes
// Connects each URL to a controller function.
import { Router } from 'express';
import { authenticate } from '../../middlewares/auth.middleware';
import { SkillTaxonomyController } from './skill-taxonomy.controller';

const router = Router();
const controller = new SkillTaxonomyController();

// Every route below needs a logged-in user (DEV-04 auth middleware)
router.use(authenticate);

router.get('/', controller.list);
router.get('/search', controller.search);
router.post('/normalize', controller.normalize);

export default router;