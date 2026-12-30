import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { AppError, type AuthenticatedUser } from '../../types/auth';
import { resolveAllowedChannels } from './notifications.preferences';
import { notificationsRepository } from './notifications.repository';
import { resolveAndRenderNotificationTemplate } from './notifications.templates';
import {
  NOTIFICATION_EVENT_CATALOGUE,
  type DeliveryMonitoringSummary,
  type NotificationChannel,
  type NotificationDeliveryStatus,
  type NotificationEventPayload,
  type NotificationEventType,
  type NotificationRecord,
} from './notifications.types';

const DEFAULT_MAX_RETRIES = 3;

export class NotificationsService {
  private readonly transporter = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
          : undefined,
      })
    : null;

  /**
   * Event-driven notification dispatch with idempotency deduplication,
   * preference enforcement (mandatory events override opt-outs), and bounded retries.
   * Never throws into caller transaction on transient delivery failures (FR-NOT-002).
   */
  async dispatchNotification(payload: NotificationEventPayload): Promise<NotificationRecord[]> {
    const meta = NOTIFICATION_EVENT_CATALOGUE[payload.eventType];
    const allowedChannels = await resolveAllowedChannels(
      payload.recipientId,
      payload.eventType,
      payload.channels,
    );
    const rendered = resolveAndRenderNotificationTemplate(
      payload.eventType,
      payload.templateVariables || {},
      payload.companyId,
      false,
    );

    const results: NotificationRecord[] = [];
    for (const channel of allowedChannels) {
      const idempotencyKey = payload.idempotencyKey
        ? `${payload.idempotencyKey}:${channel}`
        : `${payload.eventType}:${payload.recipientId}:${payload.relatedEntityId || 'global'}:${channel}:${randomUUID()}`;

      const existing = notificationsRepository.findByIdempotencyKey(idempotencyKey);
      if (existing) {
        results.push(existing);
        continue;
      }

      const timestamp = new Date().toISOString();
      const record: NotificationRecord = {
        id: randomUUID(),
        idempotencyKey,
        recipientId: payload.recipientId,
        recipientEmail: payload.recipientEmail ?? null,
        companyId: payload.companyId ?? null,
        eventType: payload.eventType,
        category: meta.category,
        channel,
        title: rendered.title,
        body: rendered.body,
        deepLink: payload.deepLink ?? null,
        relatedEntityType: payload.relatedEntityType ?? null,
        relatedEntityId: payload.relatedEntityId ?? null,
        isMandatory: meta.mandatory,
        deliveryStatus: 'QUEUED',
        retryCount: 0,
        maxRetries: DEFAULT_MAX_RETRIES,
        providerRef: null,
        lastError: null,
        readAt: null,
        sentAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      notificationsRepository.create(record);
      const delivered = await this.deliverWithRetry(record, payload.simulateTransientFailures || 0);
      results.push(delivered);
    }

    return results;
  }

  private async deliverWithRetry(
    record: NotificationRecord,
    remainingSimulatedFailures = 0,
  ): Promise<NotificationRecord> {
    let attempts = record.retryCount;
    let simulatedLeft = remainingSimulatedFailures;

    while (attempts < record.maxRetries) {
      try {
        if (simulatedLeft > 0) {
          simulatedLeft -= 1;
          throw new Error('Simulated transient provider timeout');
        }

        const providerRef = await this.deliverViaChannel(record);
        const now = new Date().toISOString();
        return (
          notificationsRepository.update(record.id, {
            deliveryStatus: record.channel === 'IN_APP' ? 'DELIVERED' : 'SENT',
            providerRef,
            retryCount: attempts,
            lastError: null,
            sentAt: now,
          }) || record
        );
      } catch (err) {
        attempts += 1;
        const message = err instanceof Error ? err.message : 'Delivery error';
        if (attempts >= record.maxRetries) {
          return (
            notificationsRepository.update(record.id, {
              deliveryStatus: 'FAILED',
              retryCount: attempts,
              lastError: message,
            }) || record
          );
        }
      }
    }

    return (
      notificationsRepository.update(record.id, {
        deliveryStatus: 'FAILED',
        retryCount: attempts,
        lastError: 'Max retry attempts reached',
      }) || record
    );
  }

  private async deliverViaChannel(record: NotificationRecord): Promise<string> {
    if (record.channel === 'IN_APP') {
      return `in-app-${record.id}`;
    }

    if (record.channel === 'EMAIL') {
      if (this.transporter && record.recipientEmail) {
        const info = await this.transporter.sendMail({
          from: process.env.SMTP_FROM || 'no-reply@recruitiq.lk',
          to: record.recipientEmail,
          subject: record.title,
          // Never include raw CVs or sensitive PII inside email bodies (FR-NOT-001).
          text: record.deepLink
            ? `${record.body}\n\nOpen in RecruitIQ: ${record.deepLink}`
            : record.body,
        });
        return info.messageId || `smtp-${record.id}`;
      }
      // Safe preview delivery when SMTP is not configured in local dev.
      return `smtp-preview-${record.id}`;
    }

    // Optional SMS gateway placeholder (SRS Section 17.7 / INT-SMS-001).
    return `sms-preview-${record.id}`;
  }

  listMyNotifications(
    user: AuthenticatedUser,
    filters: { unreadOnly?: boolean; category?: string; channel?: NotificationChannel; limit: number },
  ): { items: NotificationRecord[]; unreadCount: number } {
    return {
      items: notificationsRepository.listForUser(user.id, filters),
      unreadCount: notificationsRepository.countUnreadForUser(user.id),
    };
  }

  markRead(user: AuthenticatedUser, notificationId: string): NotificationRecord {
    const existing = notificationsRepository.findById(notificationId);
    if (!existing) {
      throw new AppError(404, 'Notification not found.', 'NOT_FOUND');
    }
    if (existing.recipientId !== user.id) {
      throw new AppError(403, 'You can only update your own notifications.', 'FORBIDDEN');
    }
    const now = new Date().toISOString();
    return (
      notificationsRepository.update(notificationId, {
        readAt: existing.readAt || now,
        deliveryStatus: 'READ',
      }) || existing
    );
  }

  markAllRead(user: AuthenticatedUser): { updatedCount: number; unreadCount: number } {
    const updatedCount = notificationsRepository.markAllReadForUser(user.id);
    return { updatedCount, unreadCount: 0 };
  }

  getAdminDeliveryMonitoring(
    user: AuthenticatedUser,
    filters: {
      status?: NotificationDeliveryStatus;
      channel?: NotificationChannel;
      eventType?: NotificationEventType;
      limit: number;
    },
  ): { items: NotificationRecord[]; summary: DeliveryMonitoringSummary } {
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'COMPANY_ADMIN') {
      throw new AppError(403, 'Admin access required to monitor notification delivery.', 'FORBIDDEN');
    }
    const companyScope = user.role === 'SUPER_ADMIN' ? null : user.companyId;
    return notificationsRepository.listForAdmin(companyScope, filters);
  }

  async resendNotification(user: AuthenticatedUser, notificationId: string): Promise<NotificationRecord> {
    if (user.role !== 'SUPER_ADMIN' && user.role !== 'COMPANY_ADMIN') {
      throw new AppError(403, 'Admin access required to resend notifications.', 'FORBIDDEN');
    }
    const existing = notificationsRepository.findById(notificationId);
    if (!existing) {
      throw new AppError(404, 'Notification record not found.', 'NOT_FOUND');
    }
    if (user.role === 'COMPANY_ADMIN' && existing.companyId !== user.companyId) {
      throw new AppError(403, 'Cannot resend notifications belonging to another company.', 'FORBIDDEN');
    }

    const reset = notificationsRepository.update(notificationId, {
      deliveryStatus: 'QUEUED',
      retryCount: 0,
      lastError: null,
    });
    return this.deliverWithRetry(reset || existing, 0);
  }
}

export const notificationsService = new NotificationsService();
