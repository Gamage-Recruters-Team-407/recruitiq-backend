// DEV-13 | applications | validation
import { z } from 'zod';

// Internal commands only. A trusted adapter must supply candidateId from authenticated context.
const identifier = z.string().trim().min(1);

export const submitApplicationSchema = z.object({
  candidateId: identifier,
  jobId: identifier,
  processingConsent: z.literal(true),
  coverNote: z.string().trim().optional(),
});

export const withdrawApplicationSchema = z.object({
  candidateId: identifier,
  applicationId: identifier,
  reason: z.string().trim().optional(),
});
