import { z } from 'zod';
import { NOTIFICATION_EVENT_CATALOGUE, type NotificationEventType } from './notifications.types';

const eventKeys = Object.keys(NOTIFICATION_EVENT_CATALOGUE) as [NotificationEventType, ...NotificationEventType[]];

export const notificationChannelSchema = z.enum(['IN_APP', 'EMAIL', 'SMS']);
export const notificationStatusSchema = z.enum(['QUEUED', 'SENT', 'DELIVERED', 'READ', 'BOUNCED', 'FAILED']);
export const notificationEventTypeSchema = z.enum(eventKeys);

export const listNotificationsQuerySchema = z.object({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  category: z.enum(['SECURITY', 'APPLICATIONS', 'PIPELINE', 'INTERVIEWS', 'MESSAGES', 'SYSTEM']).optional(),
  channel: notificationChannelSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const adminDeliveryQuerySchema = z.object({
  status: notificationStatusSchema.optional(),
  channel: notificationChannelSchema.optional(),
  eventType: notificationEventTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export const testEventSchema = z.object({
  eventType: notificationEventTypeSchema,
  recipientId: z.string().min(1).optional(),
  recipientEmail: z.string().email().optional(),
  channels: z.array(notificationChannelSchema).min(1).max(3).optional(),
  templateVariables: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  deepLink: z.string().max(500).optional(),
  simulateTransientFailures: z.number().int().min(0).max(5).optional(),
});
