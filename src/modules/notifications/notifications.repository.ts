import { randomUUID } from 'node:crypto';
import { DEV_SEED_IDS } from '../../types/auth';
import type {
  DeliveryMonitoringSummary,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationEventType,
  NotificationRecord,
} from './notifications.types';

const now = Date.now();
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

function createSeedNotifications(): NotificationRecord[] {
  return [
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-1',
      recipientId: DEV_SEED_IDS.recruiter1,
      recipientEmail: 'amaya.perera@gamagerecruiters.lk',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'NEW_IN_PLATFORM_MESSAGE',
      category: 'MESSAGES',
      channel: 'IN_APP',
      title: 'New message from Dinithi Jayawardena',
      body: 'Dinithi Jayawardena sent a message regarding Senior Full-Stack Engineer.',
      deepLink: `/messages?threadId=${DEV_SEED_IDS.thread1}`,
      relatedEntityType: 'MESSAGE_THREAD',
      relatedEntityId: DEV_SEED_IDS.thread1,
      isMandatory: false,
      deliveryStatus: 'DELIVERED',
      retryCount: 0,
      maxRetries: 3,
      providerRef: 'in-app-seed-1',
      lastError: null,
      readAt: null,
      sentAt: minsAgo(14),
      createdAt: minsAgo(14),
      updatedAt: minsAgo(14),
    },
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-2',
      recipientId: DEV_SEED_IDS.recruiter1,
      recipientEmail: 'amaya.perera@gamagerecruiters.lk',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'INTERNAL_MENTION',
      category: 'MESSAGES',
      channel: 'IN_APP',
      title: 'Kasun Silva mentioned you in an HR note',
      body: 'Kasun Silva tagged you on an internal collaboration note for Senior Full-Stack Engineer.',
      deepLink: `/messages?threadId=${DEV_SEED_IDS.thread1}&tab=notes`,
      relatedEntityType: 'APPLICATION',
      relatedEntityId: DEV_SEED_IDS.app1,
      isMandatory: false,
      deliveryStatus: 'DELIVERED',
      retryCount: 0,
      maxRetries: 3,
      providerRef: 'in-app-seed-2',
      lastError: null,
      readAt: null,
      sentAt: minsAgo(48),
      createdAt: minsAgo(48),
      updatedAt: minsAgo(48),
    },
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-3',
      recipientId: DEV_SEED_IDS.recruiter1,
      recipientEmail: 'amaya.perera@gamagerecruiters.lk',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'INTERVIEW_SCHEDULED',
      category: 'INTERVIEWS',
      channel: 'EMAIL',
      title: 'Interview scheduled for Senior Full-Stack Engineer',
      body: 'Technical Panel Round 1 is confirmed for 2026-12-30 at 10:30 AM IST.',
      deepLink: '/notifications',
      relatedEntityType: 'APPLICATION',
      relatedEntityId: DEV_SEED_IDS.app1,
      isMandatory: true,
      deliveryStatus: 'READ',
      retryCount: 0,
      maxRetries: 3,
      providerRef: 'smtp-msg-99401',
      lastError: null,
      readAt: minsAgo(90),
      sentAt: minsAgo(180),
      createdAt: minsAgo(180),
      updatedAt: minsAgo(90),
    },
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-4',
      recipientId: DEV_SEED_IDS.candidate1,
      recipientEmail: 'dinithi.j@example.com',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'PIPELINE_STAGE_CHANGED',
      category: 'PIPELINE',
      channel: 'IN_APP',
      title: 'Application status updated: Senior Full-Stack Engineer',
      body: 'Hi Dinithi Jayawardena, your application moved to "Interview Scheduled".',
      deepLink: `/messages?threadId=${DEV_SEED_IDS.thread1}`,
      relatedEntityType: 'APPLICATION',
      relatedEntityId: DEV_SEED_IDS.app1,
      isMandatory: true,
      deliveryStatus: 'DELIVERED',
      retryCount: 0,
      maxRetries: 3,
      providerRef: 'in-app-seed-4',
      lastError: null,
      readAt: null,
      sentAt: minsAgo(120),
      createdAt: minsAgo(120),
      updatedAt: minsAgo(120),
    },
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-5',
      recipientId: DEV_SEED_IDS.candidate2,
      recipientEmail: 'bounced.address@invalid-domain.test',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'INTERVIEW_REMINDER_24H',
      category: 'INTERVIEWS',
      channel: 'EMAIL',
      title: 'Reminder: Interview tomorrow for Data Analyst',
      body: 'Your interview for Data Analyst is scheduled within the next 24 hours.',
      deepLink: '/notifications',
      relatedEntityType: 'APPLICATION',
      relatedEntityId: DEV_SEED_IDS.app2,
      isMandatory: true,
      deliveryStatus: 'FAILED',
      retryCount: 3,
      maxRetries: 3,
      providerRef: null,
      lastError: 'SMTP 550 Mailbox unavailable after 3 retries',
      readAt: null,
      sentAt: null,
      createdAt: minsAgo(240),
      updatedAt: minsAgo(220),
    },
    {
      id: randomUUID(),
      idempotencyKey: 'seed-notif-6',
      recipientId: DEV_SEED_IDS.recruiter1,
      recipientEmail: 'amaya.perera@gamagerecruiters.lk',
      companyId: DEV_SEED_IDS.companyA,
      eventType: 'PIPELINE_SLA_AGING',
      category: 'SYSTEM',
      channel: 'EMAIL',
      title: 'Pipeline SLA alert: Data Analyst',
      body: '3 candidate applications in Data Analyst have exceeded the 5-day stage SLA.',
      deepLink: '/admin/notifications',
      relatedEntityType: 'JOB',
      relatedEntityId: DEV_SEED_IDS.job2,
      isMandatory: true,
      deliveryStatus: 'SENT',
      retryCount: 1,
      maxRetries: 3,
      providerRef: 'smtp-msg-99418',
      lastError: null,
      readAt: null,
      sentAt: minsAgo(60),
      createdAt: minsAgo(65),
      updatedAt: minsAgo(60),
    },
  ];
}

export class NotificationsRepository {
  private records: NotificationRecord[] = createSeedNotifications();

  findByIdempotencyKey(idempotencyKey: string): NotificationRecord | undefined {
    return this.records.find((r) => r.idempotencyKey === idempotencyKey);
  }

  findById(id: string): NotificationRecord | undefined {
    return this.records.find((r) => r.id === id);
  }

  create(record: NotificationRecord): NotificationRecord {
    this.records.unshift(record);
    return record;
  }

  update(id: string, patch: Partial<NotificationRecord>): NotificationRecord | undefined {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx === -1) return undefined;
    const current = this.records[idx];
    const updated: NotificationRecord = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.records[idx] = updated;
    return updated;
  }

  listForUser(
    recipientId: string,
    filters: { unreadOnly?: boolean; category?: string; channel?: NotificationChannel; limit: number },
  ): NotificationRecord[] {
    return this.records
      .filter((r) => r.recipientId === recipientId)
      .filter((r) => (filters.unreadOnly ? r.readAt === null : true))
      .filter((r) => (filters.category ? r.category === filters.category : true))
      .filter((r) => (filters.channel ? r.channel === filters.channel : true))
      .slice(0, filters.limit);
  }

  countUnreadForUser(recipientId: string): number {
    return this.records.filter((r) => r.recipientId === recipientId && r.readAt === null).length;
  }

  markAllReadForUser(recipientId: string): number {
    const timestamp = new Date().toISOString();
    let count = 0;
    this.records = this.records.map((r) => {
      if (r.recipientId === recipientId && r.readAt === null) {
        count += 1;
        return {
          ...r,
          readAt: timestamp,
          deliveryStatus: 'READ',
          updatedAt: timestamp,
        };
      }
      return r;
    });
    return count;
  }

  listForAdmin(
    companyId: string | null,
    filters: {
      status?: NotificationDeliveryStatus;
      channel?: NotificationChannel;
      eventType?: NotificationEventType;
      limit: number;
    },
  ): { items: NotificationRecord[]; summary: DeliveryMonitoringSummary } {
    const scoped = this.records.filter((r) => (companyId ? r.companyId === companyId : true));
    const filtered = scoped
      .filter((r) => (filters.status ? r.deliveryStatus === filters.status : true))
      .filter((r) => (filters.channel ? r.channel === filters.channel : true))
      .filter((r) => (filters.eventType ? r.eventType === filters.eventType : true))
      .slice(0, filters.limit);

    const total = scoped.length;
    const queued = scoped.filter((r) => r.deliveryStatus === 'QUEUED').length;
    const sent = scoped.filter((r) => r.deliveryStatus === 'SENT').length;
    const delivered = scoped.filter((r) => r.deliveryStatus === 'DELIVERED').length;
    const read = scoped.filter((r) => r.deliveryStatus === 'READ').length;
    const bounced = scoped.filter((r) => r.deliveryStatus === 'BOUNCED').length;
    const failed = scoped.filter((r) => r.deliveryStatus === 'FAILED').length;
    const successful = sent + delivered + read;
    const deliveryRatePct = total === 0 ? 100 : Math.round((successful / total) * 1000) / 10;

    return {
      items: filtered,
      summary: { total, queued, sent, delivered, read, bounced, failed, deliveryRatePct },
    };
  }

  resetSeedData(): void {
    this.records = createSeedNotifications();
  }
}

export const notificationsRepository = new NotificationsRepository();
