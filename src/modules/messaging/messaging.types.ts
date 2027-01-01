import type { UserRole } from '../../types/auth';

export type ThreadStatus = 'ACTIVE' | 'READ_ONLY' | 'ARCHIVED';

export interface MessageAttachment {
  key: string;
  fileName: string;
  mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  sizeBytes: number;
}

export interface MessageThread {
  id: string;
  applicationId: string;
  jobId: string;
  companyId: string;
  candidateId: string;
  recruiterId: string;
  jobTitle: string;
  candidateName: string;
  recruiterName: string;
  companyName: string;
  applicationStage: string;
  blindScreeningMask: boolean;
  status: ThreadStatus;
  readOnlyAfter: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  bodyText: string;
  attachmentKeys: MessageAttachment[];
  readAt: string | null;
  sentAt: string;
}

/** Physically segregated from Candidate-Recruiter messages (FR-COM-002). */
export interface InternalHRNote {
  id: string;
  applicationId: string;
  companyId: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  mentionedUserIds: string[];
  noteText: string;
  createdAt: string;
  updatedAt: string;
}
