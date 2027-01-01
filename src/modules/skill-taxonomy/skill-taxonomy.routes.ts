// DEV-10 | skill-taxonomy | routes
// Connects each URL to a controller function.
import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.middleware';
import { SkillTaxonomyController } from './skill-taxonomy.controller';
import { skillTaxonomyDocsRouter } from './skill-taxonomy.swagger';

const router = Router();
const controller = new SkillTaxonomyController();

// API documentation page. It is above authenticate, so no login is needed.
router.use(skillTaxonomyDocsRouter);

// Every route below needs a logged-in user (DEV-04 auth middleware)
router.use(authenticate);

router.get('/', controller.list);
router.get('/search', controller.search);
router.post('/normalize', controller.normalize);
router.get('/:id/relations', controller.listRelations);

// Only a Super Admin can create skills (SRS 19.7)
router.post('/', authorize('SUPER_ADMIN'), controller.create);
router.patch('/:id', authorize('SUPER_ADMIN'), controller.update);
router.post('/:id/aliases', authorize('SUPER_ADMIN'), controller.addAlias);
router.post('/:id/relations', authorize('SUPER_ADMIN'), controller.addRelation);

// ---------- /api/skill-proposals ----------
export const skillProposalsRouter = Router();

skillProposalsRouter.use(authenticate);

// Only a Super Admin can see the review queue (FR-ADM-003)
skillProposalsRouter.get('/', authorize('SUPER_ADMIN'), controller.listProposals);

// Only a Super Admin can approve, merge or reject (FR-ADM-003)
skillProposalsRouter.patch('/:id/status', authorize('SUPER_ADMIN'), controller.reviewProposal);

// Company users can propose a new skill (SRS 19.7)
skillProposalsRouter.post(
  '/',
  authorize('SUPER_ADMIN', 'ADMIN', 'HR_MANAGER', 'HIRING_MANAGER'),
  controller.createProposal
);

export default router;