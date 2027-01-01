// DEV-10 | skill-taxonomy | validation
// Checks the data sent by the client before it reaches the service.
import { z } from 'zod';
import {
  PROPOSAL_SOURCES,
  PROPOSAL_STATUSES,
  SKILL_CATEGORIES,
  SKILL_RELATION_TYPES,
  SKILL_STATUSES,
} from './skill-taxonomy.types';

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



// Text for each proficiency level. Every level is optional.
const proficiencyCriteriaSchema = z.object({
  beginner: z.string().trim().max(500).optional(),
  intermediate: z.string().trim().max(500).optional(),
  advanced: z.string().trim().max(500).optional(),
  expert: z.string().trim().max(500).optional(),
});

// POST /api/skills
export const createSkillSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.enum(SKILL_CATEGORIES),
  domain: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).optional(),
  proficiencyCriteria: proficiencyCriteriaSchema.optional(),
  learningTopicTags: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
});


// PATCH /api/skills/:id
// partial() makes every field of createSkillSchema optional.
export const updateSkillSchema = createSkillSchema
  .partial()
  .extend({
    // Written again without default([]), so existing tags are not cleared by mistake
    learningTopicTags: z.array(z.string().trim().min(1).max(100)).max(50).optional(),
    status: z.enum(SKILL_STATUSES).optional(), // ARCHIVED = hide the skill
  })
  .refine((data) => Object.keys(data).length > 0, 'Send at least one field to update');

  
// POST /api/skills/:id/aliases
// Body example: { "aliasText": "K8s" }
export const createAliasSchema = z.object({
  aliasText: z.string().trim().min(1).max(100),
});


// POST /api/skills/:id/relations
export const createRelationSchema = z.object({
  targetSkillId: z.string().trim().min(1).max(100),
  relationType: z.enum(SKILL_RELATION_TYPES),
  proximityWeight: z.number().min(0).max(1), // 0.00 to 1.00 (SRS 19.6)
});


// POST /api/skill-proposals
// Body example: { "proposedName": "GraphQL" }
export const createProposalSchema = z.object({
  proposedName: z.string().trim().min(1).max(100),
});

// GET /api/skill-proposals
export const listProposalsSchema = z.object({
  status: z.enum(PROPOSAL_STATUSES).default('PENDING'), // waiting for review
  source: z.enum(PROPOSAL_SOURCES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});


// PATCH /api/skill-proposals/:id/status
// discriminatedUnion: looks at "status" first, then checks the fields for that status.
export const reviewProposalSchema = z.discriminatedUnion('status', [
  // Same fields as a new skill, but the name comes from the proposal
  createSkillSchema.omit({ name: true }).extend({ status: z.literal('APPROVED') }),
  // skillId = the existing skill that gets this name as an alias
  z.object({ status: z.literal('MERGED'), skillId: z.string().trim().min(1).max(100) }),
  z.object({ status: z.literal('REJECTED') }),
]);