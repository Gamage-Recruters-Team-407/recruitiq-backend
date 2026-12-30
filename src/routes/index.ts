import { Router } from 'express';
import authRoutes from '../modules/auth/auth.routes';
import jobsRoutes, { publicJobsRouter } from '../modules/jobs/jobs.routes';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';
import usersRoutes from '../modules/users/users.routes';
import messagingRoutes from '../modules/messaging/messaging.routes';
import notificationsRoutes from '../modules/notifications/notifications.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/auth', authRoutes);
router.use('/users', usersRoutes);
router.use('/public/jobs', publicJobsRouter);
router.use('/jobs', jobsRoutes);
router.use('/recruitment-requests', recruitmentRequestsRoutes);

// DEV-22: Messaging & Notification Delivery
router.use(messagingRoutes);
router.use(notificationsRoutes);

export default router;
