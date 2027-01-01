import { DEV_SEED_IDS } from '../../types/auth';
import type { InternalHRNote, MessageThread, ThreadMessage } from './messaging.types';

const now = Date.now();
const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

function createSeedThreads(): MessageThread[] {
  return [
    {
      id: DEV_SEED_IDS.thread1,
      applicationId: DEV_SEED_IDS.app1,
      jobId: DEV_SEED_IDS.job1,
      companyId: DEV_SEED_IDS.companyA,
      candidateId: DEV_SEED_IDS.candidate1,
      recruiterId: DEV_SEED_IDS.recruiter1,
      jobTitle: 'Senior Full-Stack Engineer',
      candidateName: 'Dinithi Jayawardena',
      recruiterName: 'Amaya Perera',
      companyName: 'Gamage Recruiters (Pvt) Ltd',
      applicationStage: 'Interview Scheduled',
      blindScreeningMask: false,
      status: 'ACTIVE',
      readOnlyAfter: null,
      lastMessageAt: minsAgo(14),
      lastMessagePreview: 'Confirmed! I have added the Monday 10:30 AM slot to my calendar.',
      unreadCount: 1,
      createdAt: minsAgo(720),
      updatedAt: minsAgo(14),
    },
    {
      id: DEV_SEED_IDS.thread2,
      applicationId: DEV_SEED_IDS.app2,
      jobId: DEV_SEED_IDS.job2,
      companyId: DEV_SEED_IDS.companyA,
      candidateId: DEV_SEED_IDS.candidate2,
      recruiterId: DEV_SEED_IDS.recruiter1,
      jobTitle: 'Data Analyst',
      candidateName: 'Sahan Wijesinghe',
      recruiterName: 'Amaya Perera',
      companyName: 'Gamage Recruiters (Pvt) Ltd',
      applicationStage: 'Shortlisted',
      blindScreeningMask: true,
      status: 'ACTIVE',
      readOnlyAfter: null,
      lastMessageAt: minsAgo(180),
      lastMessagePreview: 'Hi, we have shortlisted your application. Would you like to share your portfolio?',
      unreadCount: 0,
      createdAt: minsAgo(1440),
      updatedAt: minsAgo(180),
    },
    {
      id: DEV_SEED_IDS.thread3,
      applicationId: DEV_SEED_IDS.app3,
      jobId: DEV_SEED_IDS.job2,
      companyId: DEV_SEED_IDS.companyA,
      candidateId: DEV_SEED_IDS.candidate3,
      recruiterId: DEV_SEED_IDS.recruiter1,
      jobTitle: 'Data Analyst',
      candidateName: 'Kavindi Rathnayake',
      recruiterName: 'Amaya Perera',
      companyName: 'Gamage Recruiters (Pvt) Ltd',
      applicationStage: 'Rejected',
      blindScreeningMask: false,
      status: 'READ_ONLY',
      readOnlyAfter: minsAgo(60),
      lastMessageAt: minsAgo(4320),
      lastMessagePreview: 'Thank you for interviewing with us. Your Skill Gap Growth Report is now available.',
      unreadCount: 0,
      createdAt: minsAgo(10080),
      updatedAt: minsAgo(60),
    },
  ];
}

function createSeedMessages(): ThreadMessage[] {
  return [
    {
      id: '10000000-0000-4000-8000-000000000001',
      threadId: DEV_SEED_IDS.thread1,
      senderId: DEV_SEED_IDS.recruiter1,
      senderName: 'Amaya Perera',
      senderRole: 'HR_RECRUITER',
      bodyText:
        'Hi Dinithi, thank you for applying to the Senior Full-Stack Engineer role. Our hiring panel would love to schedule Round 1 (Technical Screening) on Monday at 10:30 AM IST.',
      attachmentKeys: [],
      readAt: minsAgo(60),
      sentAt: minsAgo(120),
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      threadId: DEV_SEED_IDS.thread1,
      senderId: DEV_SEED_IDS.candidate1,
      senderName: 'Dinithi Jayawardena',
      senderRole: 'CANDIDATE',
      bodyText: 'Confirmed! I have added the Monday 10:30 AM slot to my calendar. I also attached my updated system architecture portfolio.',
      attachmentKeys: [
        {
          key: 'attachments/dinithi-portfolio-2026.pdf',
          fileName: 'dinithi-portfolio-2026.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1_240_000,
        },
      ],
      readAt: null,
      sentAt: minsAgo(14),
    },
    {
      id: '10000000-0000-4000-8000-000000000003',
      threadId: DEV_SEED_IDS.thread2,
      senderId: DEV_SEED_IDS.recruiter1,
      senderName: 'Amaya Perera',
      senderRole: 'HR_RECRUITER',
      bodyText: 'Hi, we have shortlisted your application. Would you like to share your portfolio?',
      attachmentKeys: [],
      readAt: minsAgo(150),
      sentAt: minsAgo(180),
    },
    {
      id: '10000000-0000-4000-8000-000000000004',
      threadId: DEV_SEED_IDS.thread3,
      senderId: DEV_SEED_IDS.recruiter1,
      senderName: 'Amaya Perera',
      senderRole: 'HR_RECRUITER',
      bodyText: 'Thank you for interviewing with us. Your Skill Gap Growth Report is now available.',
      attachmentKeys: [],
      readAt: minsAgo(4200),
      sentAt: minsAgo(4320),
    },
  ];
}

function createSeedInternalNotes(): InternalHRNote[] {
  return [
    {
      id: '20000000-0000-4000-8000-000000000001',
      applicationId: DEV_SEED_IDS.app1,
      companyId: DEV_SEED_IDS.companyA,
      authorId: DEV_SEED_IDS.hiringManager1,
      authorName: 'Kasun Silva',
      authorRole: 'HIRING_MANAGER',
      mentionedUserIds: [DEV_SEED_IDS.recruiter1],
      noteText:
        '@Amaya strong distributed systems experience evidenced in the CV. Let us probe PostgreSQL query optimization and Redis queue retries during Round 1.',
      createdAt: minsAgo(48),
      updatedAt: minsAgo(48),
    },
    {
      id: '20000000-0000-4000-8000-000000000002',
      applicationId: DEV_SEED_IDS.app1,
      companyId: DEV_SEED_IDS.companyA,
      authorId: DEV_SEED_IDS.recruiter1,
      authorName: 'Amaya Perera',
      authorRole: 'HR_RECRUITER',
      mentionedUserIds: [DEV_SEED_IDS.hiringManager1],
      noteText: '@Kasun noted — added both topics to the Interviewer Briefing Kit for Monday.',
      createdAt: minsAgo(30),
      updatedAt: minsAgo(30),
    },
  ];
}

export class MessagingRepository {
  private threads: MessageThread[] = createSeedThreads();
  private messages: ThreadMessage[] = createSeedMessages();
  // Separate private store representing the physically segregated `internal_hr_notes` table.
  private internalNotes: InternalHRNote[] = createSeedInternalNotes();

  listThreads(): MessageThread[] {
    return [...this.threads];
  }

  findThreadById(id: string): MessageThread | undefined {
    return this.threads.find((t) => t.id === id);
  }

  findThreadByApplicationId(applicationId: string): MessageThread | undefined {
    return this.threads.find((t) => t.applicationId === applicationId);
  }

  createThread(thread: MessageThread): MessageThread {
    this.threads.unshift(thread);
    return thread;
  }

  updateThread(id: string, patch: Partial<MessageThread>): MessageThread | undefined {
    const idx = this.threads.findIndex((t) => t.id === id);
    if (idx === -1) return undefined;
    const updated: MessageThread = {
      ...this.threads[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.threads[idx] = updated;
    return updated;
  }

  listMessagesByThread(threadId: string): ThreadMessage[] {
    return this.messages
      .filter((m) => m.threadId === threadId)
      .sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  }

  countUnreadForThread(threadId: string, viewerId: string): number {
    return this.messages.filter(
      (m) => m.threadId === threadId && m.senderId !== viewerId && m.readAt === null,
    ).length;
  }

  createMessage(message: ThreadMessage): ThreadMessage {
    this.messages.push(message);
    return message;
  }

  markThreadMessagesRead(threadId: string, viewerId: string): number {
    const nowIso = new Date().toISOString();
    let count = 0;
    this.messages = this.messages.map((m) => {
      if (m.threadId === threadId && m.senderId !== viewerId && m.readAt === null) {
        count += 1;
        return { ...m, readAt: nowIso };
      }
      return m;
    });
    return count;
  }

  // Strictly separated Internal HR Note methods — never called from Candidate message queries.
  listInternalNotesByApplication(applicationId: string, companyId: string | null): InternalHRNote[] {
    return this.internalNotes
      .filter((n) => n.applicationId === applicationId)
      .filter((n) => (companyId ? n.companyId === companyId : true))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  createInternalNote(note: InternalHRNote): InternalHRNote {
    this.internalNotes.push(note);
    return note;
  }

  resetSeedData(): void {
    this.threads = createSeedThreads();
    this.messages = createSeedMessages();
    this.internalNotes = createSeedInternalNotes();
  }
}

export const messagingRepository = new MessagingRepository();
