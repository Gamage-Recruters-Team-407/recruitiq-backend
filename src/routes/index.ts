import { Router } from 'express';
import aiGovernanceRoutes from '../modules/ai-governance/ai-governance.routes';
import authRoutes from '../modules/auth/auth.routes';
import departmentsRoutes from '../modules/departments/departments.routes';
import jobsRoutes, { publicJobsRouter } from '../modules/jobs/jobs.routes';
import policiesRoutes from '../modules/policies/policies.routes';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';
import teamMembersRoutes from '../modules/team-members/team-members.routes';
import usersRoutes from '../modules/users/users.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/auth', authRoutes);
router.use('/departments', departmentsRoutes);
router.use('/team-members', teamMembersRoutes);
router.use('/policies', policiesRoutes);
router.use('/ai-governance', aiGovernanceRoutes);
router.use('/users', usersRoutes);
router.use('/public/jobs', publicJobsRouter);
router.use('/jobs', jobsRoutes);
router.use('/recruitment-requests', recruitmentRequestsRoutes);

export default router;
