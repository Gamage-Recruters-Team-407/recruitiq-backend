// DEV-10 | skill-taxonomy | types
// This file holds the allowed values and types used across this module.

// The five skill categories (SRS 5.2.5)
// "as const" locks the list, so TypeScript knows the exact values.
export const SKILL_CATEGORIES = [
  'TECHNICAL',
  'TOOLS_FRAMEWORKS',
  'DOMAIN_KNOWLEDGE',
  'CERTIFICATION',
  'SOFT_BEHAVIORAL',
] as const;
// Builds a type from the list above: 'TECHNICAL' | 'TOOLS_FRAMEWORKS' | ...
export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

// Skills are archived, never hard-deleted (SRS 21.3)
export const SKILL_STATUSES = ['ACTIVE', 'ARCHIVED'] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];

// How two skills are linked (SRS 19.6)
// PARENT_CHILD: Deep Learning -> TensorFlow
// SIBLING: PostgreSQL <-> MySQL
export const SKILL_RELATION_TYPES = ['PARENT_CHILD', 'SIBLING'] as const;
export type SkillRelationType = (typeof SKILL_RELATION_TYPES)[number];

// Where an unknown skill came from (FR-ADM-003)
// USER_PROPOSED: submitted by a recruiter / hiring manager / company admin
// AI_DETECTED: found in a CV by the AI parser
export const PROPOSAL_SOURCES = ['USER_PROPOSED', 'AI_DETECTED'] as const;
export type ProposalSource = (typeof PROPOSAL_SOURCES)[number];

// Super Admin decision on a proposal (FR-ADM-003)
export const PROPOSAL_STATUSES = ['PENDING', 'APPROVED', 'MERGED', 'REJECTED'] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

// What each proficiency level means for a skill (FR-ADM-003)
// "?" means the field is optional.
export interface ProficiencyCriteria {
  beginner?: string;
  intermediate?: string;
  advanced?: string;
  expert?: string;
}


// ---------- GET /api/skills ----------

// Filters the client can send in the URL, e.g. ?category=TECHNICAL&page=1
export interface ListSkillsFilter {
  category?: SkillCategory;
  status: SkillStatus;
  page: number;
  limit: number;
}

// The skill format sent to the client (API contract for other modules)
export interface SkillResponse {
  skillId: string;
  name: string;
  category: SkillCategory;
  domain: string;
  description?: string;
  proficiencyCriteria?: ProficiencyCriteria;
  learningTopicTags: string[];
  aliases: string[];
  status: SkillStatus;
  version: number;
}


// ---------- GET /api/skills/search ----------

// q = the text typed by the user, e.g. ?q=k8s
export interface SearchSkillsFilter {
  q: string;
  limit: number;
}


// ---------- POST /api/skills/normalize ----------

// One result for each skill name sent by the client.
// If the skill is unknown: matched = false and the other values are null.
export interface NormalizedSkill {
  input: string; // the name sent by the client
  matched: boolean;
  skillId: string | null;
  name: string | null;
  category: SkillCategory | null;
  version: number | null;
}