import { AppError } from '../../types/auth';
import type { NotificationEventType } from './notifications.types';

export interface RenderedTemplate {
  title: string;
  body: string;
  templateId: string;
}

export interface TemplateContract {
  id: string;
  title: string;
  body: string;
}

/**
 * Built-in default templates used until DEV-02 (`CommunicationTemplate`) integrates.
 * Follows FR-COM-003: strict {{placeholder}} rendering and unresolved placeholder check.
 */
const DEFAULT_TEMPLATES: Record<NotificationEventType, TemplateContract> = {
  ACCOUNT_VERIFICATION: {
    id: 'tpl-default-account-verify',
    title: 'Verify your RecruitIQ account',
    body: 'Hello {{candidate_name}}, please verify your email address using the secure link inside your RecruitIQ portal.',
  },
  PASSWORD_RESET: {
    id: 'tpl-default-password-reset',
    title: 'Password reset requested',
    body: 'A password reset was requested for your RecruitIQ account. If this was not you, contact security immediately.',
  },
  MFA_CODE: {
    id: 'tpl-default-mfa-code',
    title: 'Your RecruitIQ verification code',
    body: 'Your one-time authentication code has been issued. It expires in 5 minutes. Never share this code.',
  },
  WORKSPACE_INVITATION: {
    id: 'tpl-default-workspace-invite',
    title: 'Invitation to join {{company_name}} on RecruitIQ',
    body: 'You have been invited to join {{company_name}} as {{role_name}}. Sign in via the invitation link to activate your account.',
  },
  CV_PARSING_COMPLETED: {
    id: 'tpl-default-cv-parsed',
    title: 'CV parsing completed',
    body: 'Your CV for {{job_title}} has been parsed. Please review and verify the extracted details in RecruitIQ.',
  },
  CV_PARSING_FAILED: {
    id: 'tpl-default-cv-failed',
    title: 'CV parsing needs attention',
    body: 'We could not automatically extract all details from your CV. Please review your profile manually in RecruitIQ.',
  },
  BULK_INGESTION_COMPLETE: {
    id: 'tpl-default-bulk-complete',
    title: 'Bulk CV ingestion finished',
    body: '{{count}} CVs for {{job_title}} have finished parsing and AI semantic matching. Open the leaderboard to inspect results.',
  },
  NEW_JOB_APPLICATION: {
    id: 'tpl-default-new-app',
    title: 'New application for {{job_title}}',
    body: 'A new candidate submitted an application for {{job_title}}. Sign in to review the AI match breakdown.',
  },
  APPLICATION_SUBMITTED: {
    id: 'tpl-default-app-submitted',
    title: 'Application received: {{job_title}}',
    body: 'Hi {{candidate_name}}, your application for {{job_title}} at {{company_name}} has been received.',
  },
  PIPELINE_STAGE_CHANGED: {
    id: 'tpl-default-stage-change',
    title: 'Application status updated: {{job_title}}',
    body: 'Hi {{candidate_name}}, your application for {{job_title}} at {{company_name}} moved to "{{stage_name}}".',
  },
  SKILL_GAP_REPORT_RELEASED: {
    id: 'tpl-default-skill-gap',
    title: 'Your Skill Gap Analysis report is ready',
    body: 'Hi {{candidate_name}}, your personalized Skill Gap Analysis report for {{job_title}} is now available in your portal.',
  },
  INTERVIEW_SCHEDULED: {
    id: 'tpl-default-interview-scheduled',
    title: 'Interview scheduled for {{job_title}}',
    body: 'Hi {{candidate_name}}, your interview with {{company_name}} for {{job_title}} is scheduled on {{interview_date}}.',
  },
  INTERVIEW_RESCHEDULED: {
    id: 'tpl-default-interview-rescheduled',
    title: 'Interview rescheduled: {{job_title}}',
    body: 'Your interview for {{job_title}} at {{company_name}} has been moved to {{interview_date}}.',
  },
  INTERVIEW_CANCELLED: {
    id: 'tpl-default-interview-cancelled',
    title: 'Interview cancelled: {{job_title}}',
    body: 'Your scheduled interview for {{job_title}} at {{company_name}} has been cancelled. Check RecruitIQ for updates.',
  },
  INTERVIEW_REMINDER_24H: {
    id: 'tpl-default-reminder-24h',
    title: 'Reminder: Interview tomorrow for {{job_title}}',
    body: 'Your interview for {{job_title}} is coming up on {{interview_date}}. Please review details in RecruitIQ.',
  },
  INTERVIEW_REMINDER_1H: {
    id: 'tpl-default-reminder-1h',
    title: 'Reminder: Interview starts in 1 hour',
    body: 'Your interview for {{job_title}} starts at {{interview_date}}. Open RecruitIQ to view meeting instructions.',
  },
  OVERDUE_SCORECARD_NUDGE: {
    id: 'tpl-default-scorecard-nudge',
    title: 'Action needed: Submit interview scorecard',
    body: 'Your structured scorecard for {{job_title}} is overdue. Please submit your independent feedback in RecruitIQ.',
  },
  NEW_IN_PLATFORM_MESSAGE: {
    id: 'tpl-default-new-message',
    title: 'New message from {{sender_name}}',
    body: '{{sender_name}} sent you a new message regarding {{job_title}}. Sign in to view and reply securely.',
  },
  INTERNAL_MENTION: {
    id: 'tpl-default-internal-mention',
    title: '{{sender_name}} mentioned you in an HR note',
    body: '{{sender_name}} tagged you on an internal collaboration note for {{job_title}} (internal only — invisible to candidate).',
  },
  PIPELINE_SLA_AGING: {
    id: 'tpl-default-sla-aging',
    title: 'Pipeline SLA alert: {{job_title}}',
    body: '{{count}} candidate application(s) in {{job_title}} have exceeded the configured stage SLA window.',
  },
  AI_SERVICE_FALLBACK: {
    id: 'tpl-default-ai-fallback',
    title: 'AI Service Fallback Activated',
    body: 'Deterministic rule-based fallback has been activated for {{service_name}}. Core recruitment workflows remain active.',
  },
  CONSENT_RETENTION_EXPIRING: {
    id: 'tpl-default-retention',
    title: 'Action required: Renew your RecruitIQ data consent',
    body: 'Hi {{candidate_name}}, your talent pool retention consent is expiring soon. Sign in to renew or manage your privacy preferences.',
  },
      JOB_PUBLISHED: {
    id: 'tpl-default-job-published',
    title: 'Job Published: {{job_title}}',
    body: 'The job "{{job_title}}" has been published and is now available in RecruitIQ.',
  },
};

export interface TemplateResolver {
  getTemplate(eventType: NotificationEventType, companyId?: string | null): TemplateContract;
}

const defaultTemplateResolver: TemplateContractResolver = {
  getTemplate(eventType: NotificationEventType): TemplateContract {
    return DEFAULT_TEMPLATES[eventType];
  },
};

type TemplateContractResolver = TemplateResolver;
let activeTemplateResolver: TemplateResolver = defaultTemplateResolver;

/** Allows DEV-02 (`communication-templates`) to plug in tenant-specific templates cleanly. */
export function registerTemplateResolver(resolver: TemplateResolver): void {
  activeTemplateResolver = resolver;
}

export function renderTextWithPlaceholders(
  raw: string,
  variables: Record<string, string | number>,
  strict = false,
): string {
  const rendered = raw.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const value = variables[key];
    if (value === undefined || value === null || String(value).trim() === '') {
      return strict ? `{{${key}}}` : key.replace(/_/g, ' ');
    }
    return String(value);
  });

  if (strict) {
    const unresolved = rendered.match(/\{\{\s*[a-zA-Z0-9_]+\s*\}\}/g);
    if (unresolved && unresolved.length > 0) {
      throw new AppError(
        400,
        `Unresolved template placeholder(s): ${Array.from(new Set(unresolved)).join(', ')}`,
        'UNRESOLVED_TEMPLATE_PLACEHOLDERS',
      );
    }
  }

  return rendered;
}

export function resolveAndRenderNotificationTemplate(
  eventType: NotificationEventType,
  variables: Record<string, string | number> = {},
  companyId?: string | null,
  strict = false,
): RenderedTemplate {
  const template = activeTemplateResolver.getTemplate(eventType, companyId);
  return {
    templateId: template.id,
    title: renderTextWithPlaceholders(template.title, variables, strict),
    body: renderTextWithPlaceholders(template.body, variables, strict),
  };
}

export function getDefaultTemplatesCatalog(): Array<{ eventType: NotificationEventType } & TemplateContract> {
  return (Object.keys(DEFAULT_TEMPLATES) as NotificationEventType[]).map((eventType) => ({
    eventType,
    ...DEFAULT_TEMPLATES[eventType],
  }));
}
