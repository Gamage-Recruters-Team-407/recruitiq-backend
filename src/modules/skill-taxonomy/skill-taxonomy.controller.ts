// DEV-10 | skill-taxonomy | controller
// Reads the request, calls the service, and sends the response.
import { NextFunction, Request, Response } from 'express';
import { SkillTaxonomyService } from './skill-taxonomy.service';
import {
  listSkillsSchema,
  normalizeSkillsSchema,
  searchSkillsSchema,
} from './skill-taxonomy.validation';

export class SkillTaxonomyController {
  constructor(private readonly service = new SkillTaxonomyService()) {}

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