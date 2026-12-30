import { Router } from 'express';
import { authenticate, requireAuth, requireRoles } from '../../middlewares/dev22Auth';
import {
  getAdminDeliveryController,
  getNotificationCatalogueController,
  listNotificationsController,
  markAllNotificationsReadController,
  markNotificationReadController,
  resendNotificationController,
  triggerTestEventController,
} from './notifications.controller';

const router = Router();

router.use(authenticate, requireAuth);

// User in-app notification centre endpoints
router.get('/notifications', listNotificationsController);
router.get('/notifications/catalogue', getNotificationCatalogueController);
router.patch('/notifications/:id/read', markNotificationReadController);
router.post('/notifications/read-all', markAllNotificationsReadController);

// Admin delivery monitoring endpoints
router.get(
  '/admin/notifications/delivery',
  requireRoles('COMPANY_ADMIN', 'SUPER_ADMIN'),
  getAdminDeliveryController,
);
router.post(
  '/admin/notifications/:id/resend',
  requireRoles('COMPANY_ADMIN', 'SUPER_ADMIN'),
  resendNotificationController,
);
router.post(
  '/admin/notifications/test-event',
  requireRoles('COMPANY_ADMIN', 'SUPER_ADMIN'),
  triggerTestEventController,
);

export default router;
