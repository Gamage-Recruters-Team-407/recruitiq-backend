import type { Request, Response } from 'express';
import { AppError } from '../../utils/errors';
import { messagingService } from './messaging.service';
import {
  createInternalNoteSchema,
  createThreadSchema,
  listThreadsQuerySchema,
  sendMessageSchema,
  updateThreadStatusSchema,
} from './messaging.validation';

function getAuthenticatedUser(req: Request) {
  if (!req.dev22User) {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }
  return req.dev22User;
}

export async function listThreadsController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const query = listThreadsQuerySchema.parse(req.query);
  const threads = messagingService.listThreads(user, query);
  res.json({ threads });
}

export async function createThreadController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const input = createThreadSchema.parse(req.body);
  const thread = await messagingService.createThread(user, input);
  res.status(201).json({ thread });
}

export async function getThreadMessagesController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const threadId = String(req.params.id);
  const result = messagingService.getThreadMessages(user, threadId);
  res.json(result);
}

export async function sendMessageController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const threadId = String(req.params.id);
  const input = sendMessageSchema.parse(req.body);
  const message = await messagingService.sendMessage(
    user,
    threadId,
    input.bodyText,
    input.attachmentKeys,
  );
  res.status(201).json({ message });
}

export async function markThreadReadController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const threadId = String(req.params.id);
  const result = messagingService.markThreadRead(user, threadId);
  res.json(result);
}

export async function updateThreadStatusController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const threadId = String(req.params.id);
  const input = updateThreadStatusSchema.parse(req.body);
  const thread = messagingService.updateThreadStatus(user, threadId, input.status);
  res.json({ thread });
}

export async function listInternalNotesController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const applicationId = String(req.params.id);
  const notes = messagingService.listInternalNotes(user, applicationId);
  res.json({ notes });
}

export async function createInternalNoteController(req: Request, res: Response): Promise<void> {
  const user = getAuthenticatedUser(req);
  const applicationId = String(req.params.id);
  const input = createInternalNoteSchema.parse(req.body);
  const note = await messagingService.createInternalNote(user, applicationId, input);
  res.status(201).json({ note });
}
