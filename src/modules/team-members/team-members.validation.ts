// DEV-06 | team-members | validation
import { z } from 'zod';

const teamMemberRoleEnum = z.enum([
  'ADMIN',
  'HR_MANAGER',
  'HIRING_MANAGER',
  'INTERVIEWER',
  'RECRUITER',
]);

const teamMemberStatusEnum = z.enum(['INVITED', 'ACTIVE', 'INACTIVE']);

export const createTeamMemberSchema = z.object({
  companyId: z.string().trim().min(1, 'Company ID is required'),
  departmentId: z.string().trim().min(1).optional(),
  userId: z.string().trim().min(1).optional(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  role: teamMemberRoleEnum,
  status: teamMemberStatusEnum.optional(),
});

export const updateTeamMemberSchema = z
  .object({
    departmentId: z.string().trim().min(1).optional(),
    name: z.string().trim().min(2).max(100).optional(),
    role: teamMemberRoleEnum.optional(),
    status: teamMemberStatusEnum.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
