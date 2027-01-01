import type { Request, Response } from 'express';
import { AppError } from '../../utils/errors';
import { notificationsService } from './notifications.service';
import { getDefaultTemplatesCatalog } from './notifications.templates';
import { NOTIFICATION_EVENT_CATALOGUE } from './notifications.types';
import {
  adminDeliveryQuerySchema,
  listNotificationsQuerySchema,
  testEventSchema,
} from './notifications.validation';

function getAuthenticatedUser(req: Request) {
  if (!req.dev22User) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  return req.dev22User;
}

export async function listNotificationsController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const query = listNotificationsQuerySchema.parse(req.query);
  const result = notificationsService.listMyNotifications(user, query);
  res.json(result);
}

export async function markNotificationReadController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const id = String(req.params.id);
  const updated = notificationsService.markRead(user, id);
  res.json({ notification: updated });
}

export async function markAllNotificationsReadController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const result = notificationsService.markAllRead(user);
  res.json(result);
}

export async function getAdminDeliveryController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const query = adminDeliveryQuerySchema.parse(req.query);
  const result = notificationsService.getAdminDeliveryMonitoring(user, query);
  res.json(result);
}

export async function resendNotificationController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const id = String(req.params.id);
  const updated = await notificationsService.resendNotification(user, id);
  res.json({ notification: updated });
}

export async function triggerTestEventController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);

  if (user.role !== 'SUPER_ADMIN' && user.role !== 'COMPANY_ADMIN') {
    throw new AppError('Admin access required to trigger test notification events.', 403, 'FORBIDDEN');
  }

  const input = testEventSchema.parse(req.body);
  const records = await notificationsService.dispatchNotification({
    eventType: input.eventType,
    recipientId: input.recipientId || user.id,
    recipientEmail: input.recipientEmail || user.email,
    companyId: user.companyId,
    channels: input.channels,
    templateVariables: input.templateVariables || {
      candidate_name: 'Dinithi Jayawardena',
      job_title: 'Senior Full-Stack Engineer',
      company_name: 'Gamage Recruiters (Pvt) Ltd',
      sender_name: user.name,
      stage_name: 'Shortlisted',
      interview_date: '2026-12-30 10:30 AM IST',
      count: 3,
      service_name: 'Semantic CV Matching',
    },
    deepLink: input.deepLink || '/notifications',
    relatedEntityType: 'TEST_EVENT',
    relatedEntityId: 'manual-test',
    simulateTransientFailures: input.simulateTransientFailures || 0,
  });

  res.status(201).json({ dispatched: records });
}

export async function getNotificationCatalogueController(_req: Request, res: Response): Promise<void> {
  res.json({
    events: NOTIFICATION_EVENT_CATALOGUE,
    defaultTemplates: getDefaultTemplatesCatalog(),
  });
}
