// DEV-06 | policies | validation
import { z } from 'zod';

const policyCategoryEnum = z.enum([
  'RECRUITMENT',
  'PRIVACY',
  'AI_USAGE',
  'DATA_RETENTION',
  'COMPLIANCE',
]);

export const createPolicySchema = z.object({
  companyId: z.string().trim().min(1, 'Company ID is required'),
  title: z.string().trim().min(3, 'Policy title must be at least 3 characters').max(150),
  category: policyCategoryEnum,
  content: z.string().trim().min(10, 'Policy content must be at least 10 characters'),
  version: z.string().trim().min(1).max(20).optional(),
  isActive: z.boolean().optional(),
});

export const updatePolicySchema = z
  .object({
    title: z.string().trim().min(3).max(150).optional(),
    category: policyCategoryEnum.optional(),
    content: z.string().trim().min(10).optional(),
    version: z.string().trim().min(1).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export const upsertTenantPolicyConfigSchema = z.object({
  blindScreeningEnabled: z.boolean().optional(),
  blindUnmaskStage: z.string().trim().min(1).max(60).optional(),
  candidateSkillGapVisibility: z
    .enum(['DISABLED', 'AFTER_SCREENING', 'UPON_REJECTION', 'ALWAYS_VISIBLE'])
    .optional(),
  retentionWindowMonths: z.number().int().min(1).max(120).optional(),
  defaultEvaluationWeights: z
    .object({
      skills: z.number().min(0).max(100),
      experience: z.number().min(0).max(100),
      education: z.number().min(0).max(100),
      domainFit: z.number().min(0).max(100),
    })
    .refine((w) => w.skills + w.experience + w.education + w.domainFit === 100, {
      message: 'Default evaluation weights must sum to 100',
    })
    .optional(),
});
