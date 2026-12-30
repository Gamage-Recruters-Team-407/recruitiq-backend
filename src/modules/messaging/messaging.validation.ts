import { z } from 'zod';

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB (SRS 17.7 default)

export const attachmentSchema = z.object({
  key: z.string().min(1).max(300),
  fileName: z.string().min(1).max(200),
  mimeType: z.enum(ALLOWED_ATTACHMENT_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(MAX_ATTACHMENT_BYTES),
});

export const createThreadSchema = z.object({
  applicationId: z.string().min(1),
  jobId: z.string().min(1),
  candidateId: z.string().min(1),
  recruiterId: z.string().min(1).optional(),
  jobTitle: z.string().min(1).max(255).default('Open Role'),
  candidateName: z.string().min(1).max(255).default('Candidate'),
  companyName: z.string().min(1).max(255).default('Gamage Recruiters (Pvt) Ltd'),
  applicationStage: z.string().min(1).max(100).default('Shortlisted'),
  blindScreeningMask: z.boolean().optional().default(false),
  initialMessage: z.string().trim().min(1).max(4000).optional(),
});

export const sendMessageSchema = z.object({
  bodyText: z.string().trim().min(1, 'Message text cannot be empty.').max(4000),
  attachmentKeys: z.array(attachmentSchema).max(5).optional().default([]),
});

export const updateThreadStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'READ_ONLY', 'ARCHIVED']),
});

export const createInternalNoteSchema = z.object({
  noteText: z.string().trim().min(1, 'Internal note text cannot be empty.').max(4000),
  mentionedUserIds: z.array(z.string().min(1)).max(20).optional().default([]),
  jobTitle: z.string().max(255).optional(),
});

export const listThreadsQuerySchema = z.object({
  status: z.enum(['ACTIVE', 'READ_ONLY', 'ARCHIVED']).optional(),
  search: z.string().max(100).optional(),
});
