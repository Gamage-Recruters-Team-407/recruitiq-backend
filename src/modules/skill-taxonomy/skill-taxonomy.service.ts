// DEV-10 | skill-taxonomy | service
// Business logic of this module. More functions will be added here for the APIs.
import { MasterSkillDocument, SkillTaxonomyRepository } from './skill-taxonomy.repository';
import {
  ListSkillsFilter,
  NormalizedSkill,
  SearchSkillsFilter,
  SkillResponse,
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

export class SkillTaxonomyService {
  constructor(private readonly repo = new SkillTaxonomyRepository()) {}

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