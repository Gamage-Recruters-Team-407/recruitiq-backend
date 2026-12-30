// DEV-06 | ai-governance | validation
import { z } from 'zod';

export const aiFeatureKeyEnum = z.enum([
  'CV_PARSING',
  'JD_ANALYSIS',
  'SEMANTIC_MATCHING',
  'CANDIDATE_RANKING',
  'SKILL_GAP',
  'RECOMMENDATIONS',
  'INTERVIEW_QUESTIONS',
]);

export const upsertAIModelConfigSchema = z.object({
  provider: z.string().trim().min(1, 'Provider is required').max(60),
  modelId: z.string().trim().min(1, 'Model ID is required').max(120),
  promptVersionHash: z.string().trim().min(1, 'Prompt version hash is required').max(120),
  confidenceThreshold: z.number().min(0).max(1).optional(),
  killSwitchFlag: z.boolean().optional(),
  isActive: z.boolean().optional(),
});

export const toggleKillSwitchSchema = z.object({
  killSwitchFlag: z.boolean(),
});

export const createAIGovernanceTicketSchema = z.object({
  companyId: z.string().trim().min(1).optional(),
  affectedEntityType: z.string().trim().min(1, 'Affected entity type is required').max(60),
  affectedEntityId: z.string().trim().min(1, 'Affected entity ID is required').max(120),
  featureKey: aiFeatureKeyEnum.optional(),
  modelVersion: z.string().trim().max(120).optional(),
  issueType: z.enum(['BIAS', 'HALLUCINATION', 'INACCURATE_OUTPUT', 'LOW_CONFIDENCE', 'OTHER']),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(2000),
  anonymizedPayload: z.record(z.string(), z.unknown()).optional(),
});

export const updateAIGovernanceTicketSchema = z
  .object({
    resolutionStatus: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED']).optional(),
    investigationNotes: z.string().trim().max(2000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
