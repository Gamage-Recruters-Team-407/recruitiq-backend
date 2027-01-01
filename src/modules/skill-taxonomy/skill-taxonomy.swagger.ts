// DEV-10 | skill-taxonomy | swagger
// API documentation. Open http://127.0.0.1:5000/api/skills/docs in a browser.
import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import {
  PROPOSAL_SOURCES,
  PROPOSAL_STATUSES,
  SKILL_CATEGORIES,
  SKILL_RELATION_TYPES,
  SKILL_STATUSES,
} from './skill-taxonomy.types';

// ---------- Small helpers, so the same text is not repeated ----------

// Points to a schema written in "components.schemas" below
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

// A response or body that contains JSON
const json = (schema: object) => ({ 'application/json': { schema } });

// Success response with one item: { "data": {...} }
const one = (description: string, name: string) => ({
  description,
  content: json({ type: 'object', properties: { data: ref(name) } }),
});

// Success response with a list: { "data": [...] }
const many = (description: string, name: string, paged = false) => ({
  description,
  content: json({
    type: 'object',
    properties: {
      data: { type: 'array', items: ref(name) },
      ...(paged ? { pagination: ref('Pagination') } : {}),
    },
  }),
});

// Error response: { "message": "...", "code": "..." }
const error = (description: string) => ({ description, content: json(ref('Error')) });

const body = (name: string) => ({ required: true, content: json(ref(name)) });

// Value written in the URL path, e.g. /api/skills/{id}
const idParam = (description: string) => ({
  name: 'id',
  in: 'path',
  required: true,
  description,
  schema: { type: 'string' },
});

// Value written after "?" in the URL, e.g. ?page=1
const query = (name: string, schema: object, required = false) => ({
  name,
  in: 'query',
  required,
  schema,
});

const pageParams = [
  query('page', { type: 'integer', minimum: 1, default: 1 }),
  query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 20 }),
];

const badRequest = {
  description: 'Validation failed',
  content: json(ref('ValidationError')),
};
const unauthorized = error('Login token is missing or expired');
const forbidden = error('This role cannot do this action');

// Fields used by both "create skill" and "approve proposal"
const skillFields = {
  category: { type: 'string', enum: [...SKILL_CATEGORIES] },
  domain: { type: 'string', maxLength: 100, example: 'Web Development' },
  description: { type: 'string', maxLength: 1000 },
  proficiencyCriteria: ref('ProficiencyCriteria'),
  learningTopicTags: { type: 'array', maxItems: 50, items: { type: 'string' } },
};

// ---------- The documentation ----------
export const skillTaxonomyOpenApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'RecruitIQ API - DEV-10 (Skill Taxonomy & Ontology)',
    version: '1.0.0',
    description:
      'Master skill dictionary, aliases, related skills and skill proposals. ' +
      'Other modules must save the skillId (UUID) of a skill.',
  },
  servers: [{ url: 'http://127.0.0.1:5000', description: 'Local Development Server' }],
  tags: [
    { name: 'Skills', description: 'Read and normalize skills (any logged-in user)' },
    { name: 'Skill Administration', description: 'Manage the dictionary (SUPER_ADMIN)' },
    { name: 'Skill Proposals', description: 'Review queue for unknown skills' },
  ],
  security: [{ BearerAuth: [] }], // every API needs a login token
  paths: {
    '/api/skills': {
      get: {
        tags: ['Skills'],
        summary: 'List skills (A to Z)',
        parameters: [
          query('category', { type: 'string', enum: [...SKILL_CATEGORIES] }),
          query('status', { type: 'string', enum: [...SKILL_STATUSES], default: 'ACTIVE' }),
          ...pageParams,
        ],
        responses: {
          200: many('One page of skills', 'Skill', true),
          400: badRequest,
          401: unauthorized,
        },
      },
      post: {
        tags: ['Skill Administration'],
        summary: 'Create a skill',
        requestBody: body('CreateSkillRequest'),
        responses: {
          201: one('Skill created', 'Skill'),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          409: error('SKILL_EXISTS or ALIAS_EXISTS'),
        },
      },
    },
    '/api/skills/search': {
      get: {
        tags: ['Skills'],
        summary: 'Search active skills by name or alias (best match first)',
        parameters: [
          query('q', { type: 'string', maxLength: 100, example: 'k8s' }, true),
          query('limit', { type: 'integer', minimum: 1, maximum: 50, default: 10 }),
        ],
        responses: {
          200: many('Matching skills', 'Skill'),
          400: badRequest,
          401: unauthorized,
        },
      },
    },
    '/api/skills/normalize': {
      post: {
        tags: ['Skills'],
        summary: 'Convert skill names to official skills',
        description: 'Results are in the same order as the request. Unknown names: matched = false.',
        requestBody: body('NormalizeRequest'),
        responses: {
          200: many('One result for each name', 'NormalizedSkill'),
          400: badRequest,
          401: unauthorized,
        },
      },
    },
    '/api/skills/{id}': {
      patch: {
        tags: ['Skill Administration'],
        summary: 'Update or archive a skill',
        description: 'Send only the fields to change. The version goes up by 1 each time.',
        parameters: [idParam('skillId')],
        requestBody: body('UpdateSkillRequest'),
        responses: {
          200: one('Skill updated', 'Skill'),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          404: error('SKILL_NOT_FOUND'),
          409: error('SKILL_EXISTS, ALIAS_EXISTS or SKILL_CHANGED'),
        },
      },
    },
    '/api/skills/{id}/aliases': {
      post: {
        tags: ['Skill Administration'],
        summary: 'Add an alias to a skill',
        parameters: [idParam('skillId')],
        requestBody: body('CreateAliasRequest'),
        responses: {
          201: one('Alias added', 'Skill'),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          404: error('SKILL_NOT_FOUND'),
          409: error('SKILL_EXISTS or ALIAS_EXISTS'),
        },
      },
    },
    '/api/skills/{id}/relations': {
      get: {
        tags: ['Skills'],
        summary: 'List related skills (strongest first)',
        parameters: [idParam('skillId')],
        responses: {
          200: many('Related active skills', 'RelatedSkill'),
          401: unauthorized,
          404: error('SKILL_NOT_FOUND'),
        },
      },
      post: {
        tags: ['Skill Administration'],
        summary: 'Link two skills',
        description: 'For PARENT_CHILD, the skill in the URL is the parent.',
        parameters: [idParam('skillId of the source skill')],
        requestBody: body('CreateRelationRequest'),
        responses: {
          201: one('Relation created', 'SkillRelation'),
          400: error('Validation failed or SAME_SKILL'),
          401: unauthorized,
          403: forbidden,
          404: error('SKILL_NOT_FOUND'),
          409: error('RELATION_EXISTS'),
        },
      },
    },
    '/api/skill-proposals': {
      get: {
        tags: ['Skill Proposals'],
        summary: 'List proposals, newest first (SUPER_ADMIN)',
        parameters: [
          query('status', { type: 'string', enum: [...PROPOSAL_STATUSES], default: 'PENDING' }),
          query('source', { type: 'string', enum: [...PROPOSAL_SOURCES] }),
          ...pageParams,
        ],
        responses: {
          200: many('One page of proposals', 'SkillProposal', true),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
        },
      },
      post: {
        tags: ['Skill Proposals'],
        summary: 'Propose a new skill (ADMIN, HR_MANAGER, HIRING_MANAGER, SUPER_ADMIN)',
        requestBody: body('CreateProposalRequest'),
        responses: {
          201: one('Proposal created', 'SkillProposal'),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          409: error('SKILL_EXISTS or PROPOSAL_EXISTS'),
        },
      },
    },
    '/api/skill-proposals/{id}/status': {
      patch: {
        tags: ['Skill Proposals'],
        summary: 'Approve, merge or reject a proposal (SUPER_ADMIN)',
        parameters: [idParam('proposalId')],
        requestBody: {
          required: true,
          content: json({
            oneOf: [ref('ApproveProposal'), ref('MergeProposal'), ref('RejectProposal')],
          }),
        },
        responses: {
          200: one('Proposal reviewed', 'SkillProposal'),
          400: badRequest,
          401: unauthorized,
          403: forbidden,
          404: error('PROPOSAL_NOT_FOUND or SKILL_NOT_FOUND'),
          409: error('PROPOSAL_REVIEWED, SKILL_EXISTS or ALIAS_EXISTS'),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      // ----- Requests -----
      CreateSkillRequest: {
        type: 'object',
        required: ['name', 'category', 'domain'],
        properties: { name: { type: 'string', maxLength: 100, example: 'Vue.js' }, ...skillFields },
      },
      UpdateSkillRequest: {
        type: 'object',
        minProperties: 1,
        properties: {
          name: { type: 'string', maxLength: 100 },
          ...skillFields,
          status: { type: 'string', enum: [...SKILL_STATUSES] },
        },
      },
      NormalizeRequest: {
        type: 'object',
        required: ['skills'],
        properties: {
          skills: {
            type: 'array',
            minItems: 1,
            maxItems: 200,
            items: { type: 'string', maxLength: 100 },
            example: ['K8s', 'ReactJS'],
          },
        },
      },
      CreateAliasRequest: {
        type: 'object',
        required: ['aliasText'],
        properties: { aliasText: { type: 'string', maxLength: 100, example: 'K8s' } },
      },
      CreateRelationRequest: {
        type: 'object',
        required: ['targetSkillId', 'relationType', 'proximityWeight'],
        properties: {
          targetSkillId: { type: 'string' },
          relationType: { type: 'string', enum: [...SKILL_RELATION_TYPES] },
          proximityWeight: { type: 'number', minimum: 0, maximum: 1, example: 0.8 },
        },
      },
      CreateProposalRequest: {
        type: 'object',
        required: ['proposedName'],
        properties: { proposedName: { type: 'string', maxLength: 100, example: 'GraphQL' } },
      },
      ApproveProposal: {
        type: 'object',
        description: 'Creates a new skill with the proposed name',
        required: ['status', 'category', 'domain'],
        properties: { status: { type: 'string', enum: ['APPROVED'] }, ...skillFields },
      },
      MergeProposal: {
        type: 'object',
        description: 'Adds the proposed name as an alias of an existing skill',
        required: ['status', 'skillId'],
        properties: {
          status: { type: 'string', enum: ['MERGED'] },
          skillId: { type: 'string' },
        },
      },
      RejectProposal: {
        type: 'object',
        required: ['status'],
        properties: { status: { type: 'string', enum: ['REJECTED'] } },
      },

      // ----- Responses -----
      Skill: {
        type: 'object',
        properties: {
          skillId: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'Kubernetes' },
          ...skillFields,
          aliases: { type: 'array', items: { type: 'string' }, example: ['K8s'] },
          status: { type: 'string', enum: [...SKILL_STATUSES] },
          version: { type: 'integer', example: 1 },
        },
      },
      NormalizedSkill: {
        type: 'object',
        properties: {
          input: { type: 'string', example: 'K8s' },
          matched: { type: 'boolean', example: true },
          skillId: { type: 'string', nullable: true },
          name: { type: 'string', nullable: true, example: 'Kubernetes' },
          category: { type: 'string', nullable: true, example: 'TOOLS_FRAMEWORKS' },
          version: { type: 'integer', nullable: true, example: 1 },
        },
      },
      RelatedSkill: {
        type: 'object',
        properties: {
          relationId: { type: 'string' },
          relatedAs: { type: 'string', enum: ['PARENT', 'CHILD', 'SIBLING'] },
          proximityWeight: { type: 'number', example: 0.8 },
          skillId: { type: 'string', format: 'uuid' },
          name: { type: 'string', example: 'MySQL' },
          category: { type: 'string', enum: [...SKILL_CATEGORIES] },
        },
      },
      SkillRelation: {
        type: 'object',
        properties: {
          relationId: { type: 'string' },
          sourceSkillId: { type: 'string' },
          targetSkillId: { type: 'string' },
          relationType: { type: 'string', enum: [...SKILL_RELATION_TYPES] },
          proximityWeight: { type: 'number', example: 0.8 },
        },
      },
      SkillProposal: {
        type: 'object',
        properties: {
          proposalId: { type: 'string' },
          proposedName: { type: 'string', example: 'GraphQL' },
          source: { type: 'string', enum: [...PROPOSAL_SOURCES] },
          tenantId: { type: 'string' },
          proposedBy: { type: 'string' },
          status: { type: 'string', enum: [...PROPOSAL_STATUSES] },
          resolvedSkillId: { type: 'string', description: 'New or existing skill' },
          reviewedBy: { type: 'string' },
          reviewedAt: { type: 'string', format: 'date-time' },
          createdAt: { type: 'string', format: 'date-time' },
        },
      },
      ProficiencyCriteria: {
        type: 'object',
        properties: {
          beginner: { type: 'string', maxLength: 500 },
          intermediate: { type: 'string', maxLength: 500 },
          advanced: { type: 'string', maxLength: 500 },
          expert: { type: 'string', maxLength: 500 },
        },
      },
      Pagination: {
        type: 'object',
        properties: {
          page: { type: 'integer', example: 1 },
          limit: { type: 'integer', example: 20 },
          total: { type: 'integer', example: 21 },
          totalPages: { type: 'integer', example: 2 },
        },
      },
      Error: {
        type: 'object',
        properties: { message: { type: 'string' }, code: { type: 'string' } },
      },
      ValidationError: {
        type: 'object',
        properties: {
          message: { type: 'string', example: 'Validation failed' },
          errors: { type: 'object' },
        },
      },
    },
  },
};

// ---------- The web page ----------
// swaggerUi.setup() shares one global document between all modules, so it would
// replace the DEV-05 docs page. We use our own small page and serveFiles() instead.
const docsPage = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>RecruitIQ DEV-10 API Docs</title>
    <link rel="stylesheet" href="./swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="./swagger-ui-bundle.js"></script>
    <script src="./swagger-ui-standalone-preset.js"></script>
    <script src="./swagger-ui-init.js"></script>
  </body>
</html>`;

export const skillTaxonomyDocsRouter = Router();

// The raw document, useful for importing into Postman
skillTaxonomyDocsRouter.get('/docs.json', (_req, res) => {
  res.json(skillTaxonomyOpenApiSpec);
});

// CSS and JavaScript files of the page
skillTaxonomyDocsRouter.use('/docs', swaggerUi.serveFiles(skillTaxonomyOpenApiSpec));

// The page itself
skillTaxonomyDocsRouter.get('/docs', (_req, res) => {
  res.type('html').send(docsPage);
});