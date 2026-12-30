// DEV-10 | skill-taxonomy | service
// Business logic of this module. More functions will be added here for the APIs.
import { AppError } from '../../utils/errors';
import { MasterSkillDocument, SkillTaxonomyRepository } from './skill-taxonomy.repository';
import {
  CreateRelationInput,
  CreateSkillInput,
  ListSkillsFilter,
  NormalizedSkill,
  SearchSkillsFilter,
  SkillRelationResponse,
  SkillResponse,
  UpdateSkillInput,
} from './skill-taxonomy.types';

// Converts a skill name into one common format, so names can be compared.
// "  K8s " -> "k8s"      "Power   BI" -> "power bi"
// Symbols are kept on purpose: "C", "C++" and "C#" are different skills.
export function normalizeSkillText(text: string): string {
  return text
    .normalize('NFKC') // make different unicode forms of a letter the same
    .trim() // remove spaces at the start and end
    .replace(/\s+/g, ' ') // turn many spaces into one space
    .toLowerCase();
}

// MongoDB returns error code 11000 when a unique value is saved twice
function isDuplicateError(err: unknown): boolean {
  return (err as { code?: number } | null)?.code === 11000;
}

export class SkillTaxonomyService {
  constructor(private readonly repo = new SkillTaxonomyRepository()) {}

  // POST /api/skills
  async createSkill(input: CreateSkillInput): Promise<SkillResponse> {
    const normalizedName = normalizeSkillText(input.name);

    // 1. The name must not be an alias of another skill.
    //    Example: "K8s" cannot be a new skill, because it already means Kubernetes.
    const aliases = await this.repo.findAliasesByExactText([normalizedName]);
    if (aliases.length > 0) {
      throw new AppError('This name is already an alias of another skill', 409, 'ALIAS_EXISTS');
    }

    // 2. Save the skill. The unique index stops two skills with the same name.
    try {
      const skill = await this.repo.createSkill(input, normalizedName);
      const [response] = await this.addAliases([skill]);
      return response;
    } catch (err) {
      if (isDuplicateError(err)) {
        throw new AppError('A skill with this name already exists', 409, 'SKILL_EXISTS');
      }
      throw err; // any other error goes to the central error handler
    }
  }

  // PATCH /api/skills/:id
  async updateSkill(skillId: string, input: UpdateSkillInput): Promise<SkillResponse> {
    // 1. The skill must exist
    const current = await this.repo.findSkillById(skillId);
    if (!current) {
      throw new AppError('Skill not found', 404, 'SKILL_NOT_FOUND');
    }

    // 2. If the name changes, check it and update normalizedName too
    const changes: Record<string, unknown> = { ...input };
    if (input.name) {
      const normalizedName = normalizeSkillText(input.name);
      const aliases = await this.repo.findAliasesByExactText([normalizedName]);
      if (aliases.some((alias) => alias.skillId !== skillId)) {
        throw new AppError('This name is already an alias of another skill', 409, 'ALIAS_EXISTS');
      }
      changes.normalizedName = normalizedName;
    }

    // 3. Save the changes
    try {
      const updated = await this.repo.updateSkill(current, changes);
      if (!updated) {
        throw new AppError('Skill was changed by someone else. Try again.', 409, 'SKILL_CHANGED');
      }
      const [response] = await this.addAliases([updated]);
      return response;
    } catch (err) {
      if (isDuplicateError(err)) {
        throw new AppError('A skill with this name already exists', 409, 'SKILL_EXISTS');
      }
      throw err;
    }
  }

  // POST /api/skills/:id/aliases
  async addAlias(skillId: string, aliasText: string): Promise<SkillResponse> {
    // 1. The skill must exist
    const skill = await this.repo.findSkillById(skillId);
    if (!skill) {
      throw new AppError('Skill not found', 404, 'SKILL_NOT_FOUND');
    }

    // 2. The alias must not be the official name of a skill.
    //    Example: "React" cannot be an alias of Angular.
    const normalizedAlias = normalizeSkillText(aliasText);
    if (await this.repo.findSkillByName(normalizedAlias)) {
      throw new AppError('A skill with this name already exists', 409, 'SKILL_EXISTS');
    }

    // 3. Save the alias. The unique index stops the same alias being used twice.
    try {
      await this.repo.createAlias(skillId, aliasText, normalizedAlias);
    } catch (err) {
      if (isDuplicateError(err)) {
        throw new AppError('This alias is already used', 409, 'ALIAS_EXISTS');
      }
      throw err;
    }

    // 4. Return the skill with its full alias list
    const [response] = await this.addAliases([skill]);
    return response;
  }

  // POST /api/skills/:id/relations
  async addRelation(
    sourceSkillId: string,
    input: CreateRelationInput
  ): Promise<SkillRelationResponse> {
    // 1. A skill cannot be linked to itself
    if (sourceSkillId === input.targetSkillId) {
      throw new AppError('A skill cannot be related to itself', 400, 'SAME_SKILL');
    }

    // 2. Both skills must exist
    const [source, target] = await Promise.all([
      this.repo.findSkillById(sourceSkillId),
      this.repo.findSkillById(input.targetSkillId),
    ]);
    if (!source || !target) {
      throw new AppError('Skill not found', 404, 'SKILL_NOT_FOUND');
    }

    // 3. Two skills can have only one link: A -> B and B -> A are the same pair
    if (await this.repo.findRelationBetween(sourceSkillId, input.targetSkillId)) {
      throw new AppError('These skills are already related', 409, 'RELATION_EXISTS');
    }

    // 4. Save the link
    try {
      const relation = await this.repo.createRelation(sourceSkillId, input);
      return {
        relationId: String(relation._id),
        sourceSkillId: relation.sourceSkillId,
        targetSkillId: relation.targetSkillId,
        relationType: relation.relationType,
        proximityWeight: relation.proximityWeight,
      };
    } catch (err) {
      if (isDuplicateError(err)) {
        throw new AppError('These skills are already related', 409, 'RELATION_EXISTS');
      }
      throw err;
    }
  }

  // POST /api/skills/normalize
  async normalizeSkills(inputs: string[]): Promise<NormalizedSkill[]> {
    // 1. Convert every name to the common format: "K8s" -> "k8s"
    const texts = inputs.map((input) => normalizeSkillText(input));

    // 2. Get all matching aliases and skills with only two database queries
    const aliases = await this.repo.findAliasesByExactText(texts);
    const skills = await this.repo.findActiveSkillsByExactText(
      texts,
      aliases.map((alias) => alias.skillId)
    );

    // 3. Find the official skill for each name, in the same order as the request
    return inputs.map((input, index) => {
      const text = texts[index];
      const alias = aliases.find((item) => item.normalizedAlias === text);

      // Check the official name first, then the alias
      const skill =
        skills.find((item) => item.normalizedName === text) ??
        skills.find((item) => item.skillId === alias?.skillId);

      // "??" means: if there is no skill, use null
      return {
        input,
        matched: skill !== undefined,
        skillId: skill?.skillId ?? null,
        name: skill?.name ?? null,
        category: skill?.category ?? null,
        version: skill?.version ?? null,
      };
    });
  }

  // GET /api/skills/search
  async searchSkills(filter: SearchSkillsFilter) {
    const text = normalizeSkillText(filter.q); // " K8S " -> "k8s"

    // 1. Search the aliases first, then the skills
    const matchedAliases = await this.repo.findAliasesByText(text);
    const skills = await this.repo.findActiveSkillsByText(
      text,
      matchedAliases.map((alias) => alias.skillId)
    );

    // 2. Give each skill a score, using its name and its matched aliases
    const scored = skills.map((skill) => {
      const names = [
        skill.normalizedName,
        ...matchedAliases
          .filter((alias) => alias.skillId === skill.skillId)
          .map((alias) => alias.normalizedAlias),
      ];
      return { skill, score: Math.min(...names.map((name) => this.matchScore(name, text))) };
    });

    // 3. Best match first. If the scores are equal, sort A to Z
    scored.sort(
      (a, b) =>
        a.score - b.score || a.skill.normalizedName.localeCompare(b.skill.normalizedName)
    );

    // 4. Keep only the first few results
    return this.addAliases(scored.slice(0, filter.limit).map((item) => item.skill));
  }

  // Lower score = better match
  private matchScore(name: string, text: string): number {
    if (name === text) return 0; // exactly the same
    if (name.startsWith(text)) return 1; // starts with the text
    if (name.includes(text)) return 2; // text is somewhere inside
    return 3; // found through another name
  }

  // GET /api/skills
  async listSkills(filter: ListSkillsFilter) {
    const { items, total } = await this.repo.findSkills(filter);

    return {
      items: await this.addAliases(items),
      pagination: {
        page: filter.page,
        limit: filter.limit,
        total,
        totalPages: Math.ceil(total / filter.limit) || 1,
      },
    };
  }

  // Adds the aliases to each skill and keeps only the fields the client needs
  private async addAliases(skills: MasterSkillDocument[]): Promise<SkillResponse[]> {
    const aliases = await this.repo.findAliasesBySkillIds(skills.map((skill) => skill.skillId));

    return skills.map((skill) => ({
      skillId: skill.skillId,
      name: skill.name,
      category: skill.category,
      domain: skill.domain,
      description: skill.description,
      proficiencyCriteria: skill.proficiencyCriteria,
      learningTopicTags: skill.learningTopicTags,
      aliases: aliases
        .filter((alias) => alias.skillId === skill.skillId)
        .map((alias) => alias.aliasText),
      status: skill.status,
      version: skill.version,
    }));
  }
}