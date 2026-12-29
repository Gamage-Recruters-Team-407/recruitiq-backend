import { Router } from 'express';
import jobsRoutes, { publicJobsRouter } from '../modules/jobs/jobs.routes';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/public/jobs', publicJobsRouter);
router.use('/jobs', jobsRoutes);
router.use('/recruitment-requests', recruitmentRequestsRoutes);

export default router;