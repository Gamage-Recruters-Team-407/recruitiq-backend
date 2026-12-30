// DEV-06 | ai-governance | routes
import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.middleware';
import { AIGovernanceController } from './ai-governance.controller';

const router = Router();
const controller = new AIGovernanceController();

router.use(authenticate);

// AI Model Registry & Kill-Switch (FR-AIG-001)
router.get('/models', controller.listModels);
router.get('/models/:featureKey', controller.getModel);
router.put('/models/:featureKey', authorize('SUPER_ADMIN', 'ADMIN'), controller.upsertModel);
router.patch(
  '/models/:featureKey/kill-switch',
  authorize('SUPER_ADMIN'),
  controller.toggleKillSwitch
);

// AI Issue & Bias Reporting / Investigation Queue (FR-AIG-003)
router.post('/tickets', controller.createTicket);
router.get('/tickets', authorize('SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'), controller.listTickets);
router.get('/tickets/:id', authorize('SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'), controller.getTicketById);
router.patch('/tickets/:id', authorize('SUPER_ADMIN', 'ADMIN'), controller.updateTicket);

export default router;
