import { notificationsService } from '../modules/notifications/notifications.service';
import type {
  NotificationEventPayload,
  NotificationRecord,
} from '../modules/notifications/notifications.types';

/**
 * Shared Notification Event Publishing Interface (DEV-22 Contract).
 * Other modules (DEV-04 auth, DEV-05 company, DEV-06 invites, DEV-11 jobs,
 * DEV-13 applications, DEV-14 pipeline, DEV-20 interviews, DEV-22 messaging)
 * call `publishNotificationEvent(...)` without coupling to queue/SMTP internals.
 */
export async function publishNotificationEvent(
  event: NotificationEventPayload,
): Promise<NotificationRecord[]> {
  return notificationsService.dispatchNotification(event);
}
