// DEV-06 | departments | validation
import { z } from 'zod';

export const createDepartmentSchema = z.object({
  companyId: z.string().trim().min(1, 'Company ID is required'),
  name: z.string().trim().min(2, 'Department name must be at least 2 characters').max(100),
  code: z
    .string()
    .trim()
    .min(2, 'Department code must be at least 2 characters')
    .max(20)
    .toUpperCase(),
  description: z.string().trim().max(500).optional(),
  headUserId: z.string().trim().min(1).optional(),
});

export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    code: z.string().trim().min(2).max(20).toUpperCase().optional(),
    description: z.string().trim().max(500).optional(),
    headUserId: z.string().trim().min(1).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
