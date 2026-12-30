import { randomUUID } from 'node:crypto';
import { publishNotificationEvent } from '../../events/notificationEvents';
import { AppError, type AuthenticatedUser } from '../../types/auth';
import { messagingRepository } from './messaging.repository';
import type {
  InternalHRNote,
  MessageAttachment,
  MessageThread,
  ThreadMessage,
  ThreadStatus,
} from './messaging.types';

function applyBlindScreening(thread: MessageThread, viewer: AuthenticatedUser): MessageThread {
  const unreadCount = messagingRepository.countUnreadForThread(thread.id, viewer.id);
  if (thread.blindScreeningMask && viewer.role !== 'CANDIDATE') {
    const shortTag = thread.candidateId.slice(-4).toUpperCase();
    return {
      ...thread,
      candidateName: `Candidate #${shortTag}`,
      unreadCount,
    };
  }
  return { ...thread, unreadCount };
}

function assertThreadAccess(thread: MessageThread, user: AuthenticatedUser): void {
  if (user.role === 'CANDIDATE') {
    if (thread.candidateId !== user.id) {
      throw new AppError(403, 'You can only access your own conversation threads.', 'FORBIDDEN');
    }
    return;
  }

  if (user.role === 'HR_RECRUITER' || user.role === 'COMPANY_ADMIN') {
    if (!user.companyId || thread.companyId !== user.companyId) {
      throw new AppError(403, 'Cross-tenant message thread access denied.', 'FORBIDDEN');
    }
    return;
  }

  if (user.role === 'SUPER_ADMIN') {
    // Super Admin has audit-only access to messaging metadata in SRS 17.6.
    return;
  }

  // Hiring Managers and Interviewers do not participate in direct Candidate-Recruiter threads (SRS 17.6).
  throw new AppError(403, 'Your role cannot access candidate-recruiter messaging threads.', 'FORBIDDEN');
}

export class MessagingService {
  listThreads(
    user: AuthenticatedUser,
    filters: { status?: ThreadStatus; search?: string },
  ): MessageThread[] {
    if (user.role === 'HIRING_MANAGER' || user.role === 'INTERVIEWER') {
      throw new AppError(403, 'Your role cannot access candidate-recruiter messaging threads.', 'FORBIDDEN');
    }

    const search = filters.search?.trim().toLowerCase();
    return messagingRepository
      .listThreads()
      .filter((t) => {
        if (user.role === 'CANDIDATE') return t.candidateId === user.id;
        if (user.role === 'SUPER_ADMIN') return true;
        return Boolean(user.companyId && t.companyId === user.companyId);
      })
      .filter((t) => (filters.status ? t.status === filters.status : true))
      .map((t) => applyBlindScreening(t, user))
      .filter((t) => {
        if (!search) return true;
        return (
          t.jobTitle.toLowerCase().includes(search) ||
          t.candidateName.toLowerCase().includes(search) ||
          t.recruiterName.toLowerCase().includes(search)
        );
      })
      .sort((a, b) => (b.lastMessageAt || b.createdAt).localeCompare(a.lastMessageAt || a.createdAt));
  }

  async createThread(
    user: AuthenticatedUser,
    input: {
      applicationId: string;
      jobId: string;
      candidateId: string;
      recruiterId?: string;
      jobTitle: string;
      candidateName: string;
      companyName: string;
      applicationStage: string;
      blindScreeningMask?: boolean;
      initialMessage?: string;
    },
  ): Promise<MessageThread> {
    if (user.role !== 'HR_RECRUITER' && user.role !== 'COMPANY_ADMIN') {
      throw new AppError(403, 'Only Recruiters or Company Admins can initiate application threads.', 'FORBIDDEN');
    }
    if (!user.companyId) {
      throw new AppError(400, 'Company tenant context is required.', 'MISSING_TENANT');
    }

    const existing = messagingRepository.findThreadByApplicationId(input.applicationId);
    if (existing) {
      assertThreadAccess(existing, user);
      return applyBlindScreening(existing, user);
    }

    const now = new Date().toISOString();
    const thread: MessageThread = {
      id: randomUUID(),
      applicationId: input.applicationId,
      jobId: input.jobId,
      companyId: user.companyId,
      candidateId: input.candidateId,
      recruiterId: input.recruiterId || user.id,
      jobTitle: input.jobTitle,
      candidateName: input.candidateName,
      recruiterName: user.name,
      companyName: input.companyName,
      applicationStage: input.applicationStage,
      blindScreeningMask: input.blindScreeningMask ?? false,
      status: 'ACTIVE',
      readOnlyAfter: null,
      lastMessageAt: input.initialMessage ? now : null,
      lastMessagePreview: input.initialMessage ? input.initialMessage.slice(0, 120) : null,
      unreadCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    messagingRepository.createThread(thread);

    if (input.initialMessage) {
      await this.sendMessage(user, thread.id, input.initialMessage, []);
    }

    return applyBlindScreening(thread, user);
  }

  getThreadMessages(
    user: AuthenticatedUser,
    threadId: string,
  ): { thread: MessageThread; messages: ThreadMessage[] } {
    const thread = messagingRepository.findThreadById(threadId);
    if (!thread) {
      throw new AppError(404, 'Message thread not found.', 'NOT_FOUND');
    }
    assertThreadAccess(thread, user);
    const messages = messagingRepository.listMessagesByThread(threadId);
    return {
      thread: applyBlindScreening(thread, user),
      messages,
    };
  }

  async sendMessage(
    user: AuthenticatedUser,
    threadId: string,
    bodyText: string,
    attachmentKeys: MessageAttachment[] = [],
  ): Promise<ThreadMessage> {
    if (user.role === 'SUPER_ADMIN') {
      throw new AppError(403, 'Super Admin has audit-only access to application messages.', 'FORBIDDEN');
    }
    const thread = messagingRepository.findThreadById(threadId);
    if (!thread) {
      throw new AppError(404, 'Message thread not found.', 'NOT_FOUND');
    }
    assertThreadAccess(thread, user);

    if (thread.status !== 'ACTIVE') {
      throw new AppError(
        409,
        `Cannot send messages to a ${thread.status} conversation thread.`,
        'THREAD_NOT_ACTIVE',
      );
    }

    const now = new Date().toISOString();
    const message: ThreadMessage = {
      id: randomUUID(),
      threadId,
      senderId: user.id,
      senderName:
        thread.blindScreeningMask && user.role === 'CANDIDATE'
          ? `Candidate #${thread.candidateId.slice(-4).toUpperCase()}`
          : user.name,
      senderRole: user.role,
      bodyText,
      attachmentKeys,
      readAt: null,
      sentAt: now,
    };

    messagingRepository.createMessage(message);
    messagingRepository.updateThread(threadId, {
      lastMessageAt: now,
      lastMessagePreview: bodyText.slice(0, 120),
    });

    const recipientId = user.role === 'CANDIDATE' ? thread.recruiterId : thread.candidateId;
    await publishNotificationEvent({
      eventType: 'NEW_IN_PLATFORM_MESSAGE',
      recipientId,
      companyId: thread.companyId,
      relatedEntityType: 'MESSAGE_THREAD',
      relatedEntityId: threadId,
      deepLink: `/messages?threadId=${threadId}`,
      templateVariables: {
        sender_name: message.senderName,
        job_title: thread.jobTitle,
      },
      idempotencyKey: `msg:${message.id}:${recipientId}`,
    });

    return message;
  }

  markThreadRead(user: AuthenticatedUser, threadId: string): { updatedCount: number } {
    const thread = messagingRepository.findThreadById(threadId);
    if (!thread) {
      throw new AppError(404, 'Message thread not found.', 'NOT_FOUND');
    }
    assertThreadAccess(thread, user);
    const updatedCount = messagingRepository.markThreadMessagesRead(threadId, user.id);
    return { updatedCount };
  }

  updateThreadStatus(
    user: AuthenticatedUser,
    threadId: string,
    status: ThreadStatus,
  ): MessageThread {
    if (user.role !== 'HR_RECRUITER' && user.role !== 'COMPANY_ADMIN') {
      throw new AppError(403, 'Only Recruiters or Company Admins can update thread status.', 'FORBIDDEN');
    }
    const thread = messagingRepository.findThreadById(threadId);
    if (!thread) {
      throw new AppError(404, 'Message thread not found.', 'NOT_FOUND');
    }
    assertThreadAccess(thread, user);
    const updated = messagingRepository.updateThread(threadId, {
      status,
      readOnlyAfter: status === 'READ_ONLY' ? new Date().toISOString() : thread.readOnlyAfter,
    });
    return applyBlindScreening(updated || thread, user);
  }

  // ===== Physically segregated Internal HR Notes (FR-COM-002 / AC-012) =====
  listInternalNotes(user: AuthenticatedUser, applicationId: string): InternalHRNote[] {
    if (user.role === 'CANDIDATE') {
      throw new AppError(403, 'Internal HR notes are strictly invisible to candidates.', 'FORBIDDEN');
    }
    const companyScope = user.role === 'SUPER_ADMIN' ? null : user.companyId;
    if (!companyScope && user.role !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Tenant scope required.', 'FORBIDDEN');
    }
    return messagingRepository.listInternalNotesByApplication(applicationId, companyScope);
  }

  async createInternalNote(
    user: AuthenticatedUser,
    applicationId: string,
    input: { noteText: string; mentionedUserIds: string[]; jobTitle?: string },
  ): Promise<InternalHRNote> {
    if (user.role === 'CANDIDATE') {
      throw new AppError(403, 'Internal HR notes are strictly invisible to candidates.', 'FORBIDDEN');
    }
    if (user.role === 'SUPER_ADMIN') {
      throw new AppError(403, 'Super Admin has audit-only access to internal HR notes.', 'FORBIDDEN');
    }
    if (!user.companyId) {
      throw new AppError(400, 'Company tenant context is required.', 'MISSING_TENANT');
    }

    const now = new Date().toISOString();
    const note: InternalHRNote = {
      id: randomUUID(),
      applicationId,
      companyId: user.companyId,
      authorId: user.id,
      authorName: user.name,
      authorRole: user.role,
      mentionedUserIds: Array.from(new Set(input.mentionedUserIds)),
      noteText: input.noteText,
      createdAt: now,
      updatedAt: now,
    };

    messagingRepository.createInternalNote(note);

    for (const mentionedUserId of note.mentionedUserIds) {
      if (mentionedUserId === user.id) continue;
      await publishNotificationEvent({
        eventType: 'INTERNAL_MENTION',
        recipientId: mentionedUserId,
        companyId: user.companyId,
        relatedEntityType: 'APPLICATION',
        relatedEntityId: applicationId,
        deepLink: `/messages?applicationId=${applicationId}&tab=notes`,
        templateVariables: {
          sender_name: user.name,
          job_title: input.jobTitle || 'Candidate Application',
        },
        idempotencyKey: `mention:${note.id}:${mentionedUserId}`,
      });
    }

    return note;
  }
}

export const messagingService = new MessagingService();
