// DEV-10 | skill-taxonomy | validation
// Checks the data sent by the client before it reaches the service.
import { z } from 'zod';
import { SKILL_CATEGORIES, SKILL_STATUSES } from './skill-taxonomy.types';

// GET /api/skills
// URL values always arrive as text, so z.coerce turns "2" into the number 2.
export const listSkillsSchema = z.object({
  category: z.enum(SKILL_CATEGORIES).optional(),
  status: z.enum(SKILL_STATUSES).default('ACTIVE'), // archived skills are hidden by default
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});


// GET /api/skills/search
export const searchSkillsSchema = z.object({
  q: z.string().trim().min(1).max(100), // search text is required
  limit: z.coerce.number().int().min(1).max(50).default(10),
});


// POST /api/skills/normalize
// Body example: { "skills": ["K8s", "ReactJS"] }
export const normalizeSkillsSchema = z.object({
  skills: z.array(z.string().trim().min(1).max(100)).min(1).max(200),
});