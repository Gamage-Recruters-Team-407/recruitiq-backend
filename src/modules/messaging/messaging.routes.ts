import { Router } from 'express';
import { authenticate, requireAuth, requireRoles } from '../../middlewares/dev22Auth';
import {
  createInternalNoteController,
  createThreadController,
  getThreadMessagesController,
  listInternalNotesController,
  listThreadsController,
  markThreadReadController,
  sendMessageController,
  updateThreadStatusController,
} from './messaging.controller';

const router = Router();

router.use(authenticate, requireAuth);

// Candidate-Recruiter Application-linked messaging endpoints
router.get('/message-threads', listThreadsController);
router.post('/message-threads', requireRoles('HR_RECRUITER', 'COMPANY_ADMIN'), createThreadController);
router.get('/message-threads/:id/messages', getThreadMessagesController);
router.post('/message-threads/:id/messages', sendMessageController);
router.patch('/message-threads/:id/read', markThreadReadController);
router.patch(
  '/message-threads/:id/status',
  requireRoles('HR_RECRUITER', 'COMPANY_ADMIN'),
  updateThreadStatusController,
);

// Internal HR Collaboration Notes
router.get(
  '/applications/:id/internal-notes',
  requireRoles('HR_RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'COMPANY_ADMIN', 'SUPER_ADMIN'),
  listInternalNotesController,
);
router.post(
  '/applications/:id/internal-notes',
  requireRoles('HR_RECRUITER', 'HIRING_MANAGER', 'INTERVIEWER', 'COMPANY_ADMIN'),
  createInternalNoteController,
);

export default router;
