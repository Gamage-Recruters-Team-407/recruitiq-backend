import { Router } from 'express';
import recruitmentRequestsRoutes from '../modules/recruitment-requests/recruitment-requests.routes';

const router = Router();

router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});

router.use('/recruitment-requests', recruitmentRequestsRoutes);

export default router;
