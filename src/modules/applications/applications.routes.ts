// DEV-13 | applications | unmounted HTTP router (Phase B5)
import { Router } from 'express';
import { authenticate, authorize } from '../../middlewares/auth.middleware';
import {
  createApplicationController,
  type ApplicationSubmissionPort,
} from './applications.controller';

// Intended mount point: /api/applications, after the app's JSON parser.
// Do not mount this factory in production before all adapters and concurrency
// safeguards are implemented, reviewed and verified.
export function createApplicationsRouter(
  submission: ApplicationSubmissionPort,
  clock?: () => Date,
) {
  const router = Router();
  router.post('/', authenticate, authorize('JOB_SEEKER'), createApplicationController(submission, clock));
  return router;
}
