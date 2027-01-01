import { beforeEach, describe, expect, test } from 'vitest';
import { messagingRepository } from '../../src/modules/messaging/messaging.repository';
import { messagingService } from '../../src/modules/messaging/messaging.service';
import { notificationsRepository } from '../../src/modules/notifications/notifications.repository';
import { notificationsService } from '../../src/modules/notifications/notifications.service';
import { renderTextWithPlaceholders } from '../../src/modules/notifications/notifications.templates';
import { DEV_SEED_IDS, type AuthenticatedUser } from '../../src/types/auth';

const recruiter: AuthenticatedUser = {
  id: DEV_SEED_IDS.recruiter1,
  name: 'Amaya Perera',
  email: 'amaya.perera@gamagerecruiters.lk',
  role: 'HR_RECRUITER',
  companyId: DEV_SEED_IDS.companyA,
  accountStatus: 'ACTIVE',
};

const candidate: AuthenticatedUser = {
  id: DEV_SEED_IDS.candidate1,
  name: 'Dinithi Jayawardena',
  email: 'dinithi.j@example.com',
  role: 'CANDIDATE',
  companyId: null,
  accountStatus: 'ACTIVE',
};

beforeEach(() => {
  messagingRepository.resetSeedData();
  notificationsRepository.resetSeedData();
});

describe('DEV-22 Notifications Service', () => {
  test('renders placeholders and rejects unresolved tokens in strict mode', () => {
    const ok = renderTextWithPlaceholders(
      'Hi {{candidate_name}}, interview on {{interview_date}}',
      { candidate_name: 'Dinithi', interview_date: '2026-12-30' },
      true,
    );
    expect(ok).toBe('Hi Dinithi, interview on 2026-12-30');

    expect(() =>
      renderTextWithPlaceholders('Hi {{candidate_name}}', {}, true),
    ).toThrow(/Unresolved template placeholder/);
  });

  test('deduplicates notifications sharing the same idempotencyKey', async () => {
    const first = await notificationsService.dispatchNotification({
      eventType: 'APPLICATION_SUBMITTED',
      recipientId: candidate.id,
      companyId: DEV_SEED_IDS.companyA,
      channels: ['IN_APP'],
      idempotencyKey: 'app-submit-dedup-test',
      templateVariables: {
        candidate_name: 'Dinithi',
        job_title: 'Backend Engineer',
        company_name: 'Gamage Recruiters',
      },
    });

    const second = await notificationsService.dispatchNotification({
      eventType: 'APPLICATION_SUBMITTED',
      recipientId: candidate.id,
      companyId: DEV_SEED_IDS.companyA,
      channels: ['IN_APP'],
      idempotencyKey: 'app-submit-dedup-test',
      templateVariables: {
        candidate_name: 'Dinithi',
        job_title: 'Backend Engineer',
        company_name: 'Gamage Recruiters',
      },
    });

    expect(first[0]?.id).toBe(second[0]?.id);
  });

  test('retries transient failures up to maxRetries and succeeds when resolved', async () => {
    const result = await notificationsService.dispatchNotification({
      eventType: 'INTERVIEW_SCHEDULED',
      recipientId: candidate.id,
      companyId: DEV_SEED_IDS.companyA,
      channels: ['EMAIL'],
      simulateTransientFailures: 2,
      templateVariables: {
        candidate_name: 'Dinithi',
        job_title: 'Senior Full-Stack Engineer',
        company_name: 'Gamage Recruiters',
        interview_date: '2026-12-30 10:30 AM',
      },
    });

    expect(result[0]?.deliveryStatus).toBe('SENT');
    expect(result[0]?.retryCount).toBe(2);
  });

  test('marks notification FAILED after exhausting retries', async () => {
    const result = await notificationsService.dispatchNotification({
      eventType: 'INTERVIEW_SCHEDULED',
      recipientId: candidate.id,
      companyId: DEV_SEED_IDS.companyA,
      channels: ['EMAIL'],
      simulateTransientFailures: 5,
    });

    expect(result[0]?.deliveryStatus).toBe('FAILED');
    expect(result[0]?.retryCount).toBe(3);
  });
});

describe('DEV-22 Messaging Service', () => {
  test('masks candidate identity when blindScreeningMask is enabled', () => {
    const threads = messagingService.listThreads(recruiter, {});
    const blindThread = threads.find((t) => t.id === DEV_SEED_IDS.thread2);
    expect(blindThread?.candidateName).toMatch(/^Candidate #/);
  });

  test('blocks candidate from reading or creating internal HR notes', async () => {
    expect(() => messagingService.listInternalNotes(candidate, DEV_SEED_IDS.app1)).toThrow(
      /invisible to candidates/i,
    );
    await expect(
      messagingService.createInternalNote(candidate, DEV_SEED_IDS.app1, {
        noteText: 'Unauthorized note',
        mentionedUserIds: [],
      }),
    ).rejects.toThrow(/invisible to candidates/i);
  });
});
