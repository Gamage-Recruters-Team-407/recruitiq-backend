import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes';
import jobsRoutes, { publicJobsRouter } from '../modules/jobs/jobs.routes';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';
import skillTaxonomyRoutes from '../modules/skill-taxonomy/skill-taxonomy.routes';//dev 10
import usersRoutes from '../modules/users/users.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/public/jobs', publicJobsRouter);
router.use('/jobs', jobsRoutes);
router.use('/recruitment-requests', recruitmentRequestsRoutes);
router.use('/skills', skillTaxonomyRoutes);//dev 10

export default router;
