// DEV-10 | skill-taxonomy | controller
// Reads the request, calls the service, and sends the response.
import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { SkillTaxonomyService } from './skill-taxonomy.service';
import {
  createAliasSchema,
  createProposalSchema,
  createRelationSchema,
  createSkillSchema,
  listProposalsSchema,
  listSkillsSchema,
  normalizeSkillsSchema,
  reviewProposalSchema,
  searchSkillsSchema,
  updateSkillSchema,
} from './skill-taxonomy.validation';

export class SkillTaxonomyController {
  constructor(private readonly service = new SkillTaxonomyService()) {}

  // POST /api/skills
  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createSkillSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const skill = await this.service.createSkill(parsed.data);
      return res.status(201).json({ data: skill }); // 201 = created
    } catch (err) {
      next(err);
    }
  };

  // PATCH /api/skills/:id
  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateSkillSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      // req.params.id is the skillId written in the URL
      const skill = await this.service.updateSkill(String(req.params.id), parsed.data);
      return res.json({ data: skill });
    } catch (err) {
      next(err);
    }
  };

 
  // POST /api/skills/:id/aliases
  addAlias = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createAliasSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const skill = await this.service.addAlias(String(req.params.id), parsed.data.aliasText);
      return res.status(201).json({ data: skill });
    } catch (err) {
      next(err);
    }
  };

  // POST /api/skills/:id/relations
  addRelation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createRelationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const relation = await this.service.addRelation(String(req.params.id), parsed.data);
      return res.status(201).json({ data: relation });
    } catch (err) {
      next(err);
    }
  };

  // POST /api/skill-proposals
  createProposal = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createProposalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const proposal = await this.service.createProposal({
        proposedName: parsed.data.proposedName,
        source: 'USER_PROPOSED', // a person sent it, not the AI
        proposedBy: (req as AuthenticatedRequest).user?.id, // from the login token
      });
      return res.status(201).json({ data: proposal });
    } catch (err) {
      next(err);
    }
  };

  // GET /api/skill-proposals
  listProposals = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = listProposalsSchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const result = await this.service.listProposals(parsed.data);
      return res.json({ data: result.items, pagination: result.pagination });
    } catch (err) {
      next(err);
    }
  };

  // PATCH /api/skill-proposals/:id/status
  reviewProposal = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = reviewProposalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const proposal = await this.service.reviewProposal(
        String(req.params.id),
        parsed.data,
        (req as AuthenticatedRequest).user?.id // the Super Admin who decided
      );
      return res.json({ data: proposal });
    } catch (err) {
      next(err);
    }
  };

    // GET /api/skills/:id/relations
  listRelations = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const related = await this.service.getRelatedSkills(String(req.params.id));
      return res.json({ data: related });
    } catch (err) {
      next(err);
    }
  };

  // POST /api/skills/normalize
  normalize = async (req: Request, res: Response, next: NextFunction) => {
    try {
      // POST data comes in req.body, not in the URL
      const parsed = normalizeSkillsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const results = await this.service.normalizeSkills(parsed.data.skills);
      return res.json({ data: results });
    } catch (err) {
      next(err);
    }
  };

  // GET /api/skills/search
  search = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = searchSkillsSchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const skills = await this.service.searchSkills(parsed.data);
      return res.json({ data: skills });
    } catch (err) {
      next(err);
    }
  };

  // GET /api/skills
  list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      // 1. Check the URL values
      const parsed = listSkillsSchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      // 2. Get the skills
      const result = await this.service.listSkills(parsed.data);

      // 3. Send the response
      return res.json({ data: result.items, pagination: result.pagination });
    } catch (err) {
      next(err); // pass unexpected errors to the central error handler
    }
  };
}