import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes';
import evaluationsRoutes from '../modules/evaluations/evaluations.routes';
import jobsRoutes, { publicJobsRouter } from '../modules/jobs/jobs.routes';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';
import usersRoutes from '../modules/users/users.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/public/jobs', publicJobsRouter);
// Mount DEV-16 evaluations router before DEV-11 /jobs so /jobs/:id/rankings* uses DEV-04 JWT auth
router.use(evaluationsRoutes);
router.use('/jobs', jobsRoutes);
router.use('/recruitment-requests', recruitmentRequestsRoutes);

export default router;
