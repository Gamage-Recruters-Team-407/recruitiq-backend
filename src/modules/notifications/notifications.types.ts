export type NotificationChannel = 'IN_APP' | 'EMAIL' | 'SMS';

export type NotificationDeliveryStatus =
  | 'QUEUED'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'BOUNCED'
  | 'FAILED';

export type NotificationEventType =
  | 'ACCOUNT_VERIFICATION'
  | 'PASSWORD_RESET'
  | 'MFA_CODE'
  | 'WORKSPACE_INVITATION'
  | 'CV_PARSING_COMPLETED'
  | 'CV_PARSING_FAILED'
  | 'BULK_INGESTION_COMPLETE'
  | 'NEW_JOB_APPLICATION'
  | 'APPLICATION_SUBMITTED'
  | 'PIPELINE_STAGE_CHANGED'
  | 'SKILL_GAP_REPORT_RELEASED'
  | 'INTERVIEW_SCHEDULED'
  | 'INTERVIEW_RESCHEDULED'
  | 'INTERVIEW_CANCELLED'
  | 'INTERVIEW_REMINDER_24H'
  | 'INTERVIEW_REMINDER_1H'
  | 'OVERDUE_SCORECARD_NUDGE'
  | 'NEW_IN_PLATFORM_MESSAGE'
  | 'INTERNAL_MENTION'
  | 'PIPELINE_SLA_AGING'
  | 'AI_SERVICE_FALLBACK'
  | 'CONSENT_RETENTION_EXPIRING'
  | 'JOB_PUBLISHED';

export interface NotificationEventMetadata {
  mandatory: boolean;
  defaultChannels: NotificationChannel[];
  category: 'SECURITY' | 'APPLICATIONS' | 'PIPELINE' | 'INTERVIEWS' | 'MESSAGES' | 'SYSTEM';
  description: string;
}

/**
 * SRS Section 17.4 — Official Notification Event Catalogue.
 * Mandatory events cannot be disabled by user preferences (FR-NOT-003).
 */
export const NOTIFICATION_EVENT_CATALOGUE: Record<NotificationEventType, NotificationEventMetadata> = {
  ACCOUNT_VERIFICATION: {
    mandatory: true,
    defaultChannels: ['EMAIL'],
    category: 'SECURITY',
    description: 'Account verification link or OTP',
  },
  PASSWORD_RESET: {
    mandatory: true,
    defaultChannels: ['EMAIL'],
    category: 'SECURITY',
    description: 'Password reset link and confirmation',
  },
  MFA_CODE: {
    mandatory: true,
    defaultChannels: ['EMAIL'],
    category: 'SECURITY',
    description: 'Multi-factor authentication one-time code',
  },
  WORKSPACE_INVITATION: {
    mandatory: true,
    defaultChannels: ['EMAIL'],
    category: 'SECURITY',
    description: 'Corporate HR workspace invitation',
  },
  CV_PARSING_COMPLETED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'AI CV parsing completed successfully',
  },
  CV_PARSING_FAILED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'AI CV parsing failed and needs manual review',
  },
  BULK_INGESTION_COMPLETE: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'Bulk CV ingestion and AI matching complete',
  },
  NEW_JOB_APPLICATION: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'New candidate application received',
  },
  APPLICATION_SUBMITTED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'Candidate application submitted confirmation',
  },
  PIPELINE_STAGE_CHANGED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'PIPELINE',
    description: 'Application moved to a new pipeline stage',
  },
  SKILL_GAP_REPORT_RELEASED: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'APPLICATIONS',
    description: 'Personalized Skill Gap Analysis report released',
  },
  INTERVIEW_SCHEDULED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: 'Interview scheduled with calendar invite',
  },
  INTERVIEW_RESCHEDULED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: 'Interview time updated',
  },
  INTERVIEW_CANCELLED: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: 'Interview cancelled',
  },
  INTERVIEW_REMINDER_24H: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: '24-hour pre-interview reminder',
  },
  INTERVIEW_REMINDER_1H: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: '1-hour pre-interview reminder',
  },
  OVERDUE_SCORECARD_NUDGE: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'INTERVIEWS',
    description: 'Reminder for overdue interview scorecard submission',
  },
  NEW_IN_PLATFORM_MESSAGE: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'MESSAGES',
    description: 'New application-linked chat message received',
  },
  INTERNAL_MENTION: {
    mandatory: false,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'MESSAGES',
    description: 'Tagged via @mention inside an internal HR note',
  },
  PIPELINE_SLA_AGING: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'SYSTEM',
    description: 'Pipeline SLA aging alert for stalled candidates',
  },
  AI_SERVICE_FALLBACK: {
    mandatory: true,
    defaultChannels: ['IN_APP', 'EMAIL'],
    category: 'SYSTEM',
    description: 'AI service degraded to deterministic rule fallback',
  },
  CONSENT_RETENTION_EXPIRING: {
    mandatory: true,
    defaultChannels: ['EMAIL'],
    category: 'SECURITY',
    description: 'Candidate data retention consent expiry notice',
  },
     JOB_PUBLISHED: {
    mandatory: false,
    defaultChannels: ['IN_APP'],
    category: 'APPLICATIONS',
    description: 'A job has been published and is available for applications',
  },
};

export interface NotificationRecord {
  id: string;
  idempotencyKey: string;
  recipientId: string;
  recipientEmail: string | null;
  companyId: string | null;
  eventType: NotificationEventType;
  category: NotificationEventMetadata['category'];
  channel: NotificationChannel;
  title: string;
  body: string;
  deepLink: string | null;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  isMandatory: boolean;
  deliveryStatus: NotificationDeliveryStatus;
  retryCount: number;
  maxRetries: number;
  providerRef: string | null;
  lastError: string | null;
  readAt: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationEventPayload {
  eventType: NotificationEventType;
  recipientId: string;
  recipientEmail?: string;
  companyId?: string | null;
  channels?: NotificationChannel[];
  templateVariables?: Record<string, string | number>;
  relatedEntityType?: string;
  relatedEntityId?: string;
  deepLink?: string;
  idempotencyKey?: string;
  /** Optional simulation flag used exclusively in dev/test to verify retry logic. */
  simulateTransientFailures?: number;
}

export interface DeliveryMonitoringSummary {
  total: number;
  queued: number;
  sent: number;
  delivered: number;
  read: number;
  bounced: number;
  failed: number;
  deliveryRatePct: number;
}
