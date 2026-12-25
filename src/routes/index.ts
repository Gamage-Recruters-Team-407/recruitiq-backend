import { Router } from 'express';

const router = Router();
router.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'recruitiq-backend' });
});
export default router;
