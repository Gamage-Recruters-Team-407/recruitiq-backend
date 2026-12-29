import { z } from 'zod';
import { USER_ROLES } from './users.types';

export const updateRoleSchema = z.object({
  role: z.enum(USER_ROLES),
});
