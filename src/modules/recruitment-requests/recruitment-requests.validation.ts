// DEV-11 | recruitment-requests | validation
import { z } from 'zod';

export const createRecruitmentRequestSchema = z.object({
  title: z.string().trim().min(2).max(160),
  departmentId: z.string().trim().min(1),
  headcount: z.number().int().min(1).max(500),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP']),
  location: z.string().trim().max(160).optional(),
  justification: z.string().trim().min(5).max(2000),
  jobTemplateId: z.string().trim().optional(),
});

export const updateRequestStatusSchema = z.object({
  status: z.enum([
    'DRAFT',
    'SUBMITTED',
    'NEEDS_CLARIFICATION',
    'APPROVED',
    'REJECTED',
    'CONVERTED',
  ]),
  note: z.string().trim().max(1000).optional(),
});
