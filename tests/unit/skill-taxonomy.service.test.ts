// DEV-10 | skill-taxonomy | unit tests
// Tests the business rules only. A fake repository is used, so no database is needed.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  normalizeSkillText,
  SkillTaxonomyService,
} from '../../src/modules/skill-taxonomy/skill-taxonomy.service';
import {
  createSkillSchema,
  normalizeSkillsSchema,
  reviewProposalSchema,
  updateSkillSchema,
} from '../../src/modules/skill-taxonomy/skill-taxonomy.validation';

// ---------- Test data ----------
const makeSkill = (skillId: string, name: string) => ({
  skillId,
  name,
  normalizedName: name.toLowerCase(),
  category: 'TOOLS_FRAMEWORKS',
  domain: 'Software',
  learningTopicTags: [],
  status: 'ACTIVE',
  version: 1,
});

const kubernetes = makeSkill('id-k8s', 'Kubernetes');
const react = makeSkill('id-react', 'React');
const angular = makeSkill('id-angular', 'Angular');

const k8sAlias = { skillId: 'id-k8s', aliasText: 'K8s', normalizedAlias: 'k8s' };

const pendingProposal = {
  _id: 'proposal-1',
  proposedName: 'GraphQL',
  source: 'USER_PROPOSED',
  status: 'PENDING',
  createdAt: new Date(),
};

// MongoDB gives this error when a unique value is saved twice
const duplicateError = { code: 11000 };

// ---------- Fake repository ----------
// vi.fn() makes a fake function. Each test decides what it returns.
function makeFakeRepo() {
  return {
    findSkills: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    createSkill: vi.fn(),
    updateSkill: vi.fn(),
    findSkillById: vi.fn().mockResolvedValue(null),
    findSkillByName: vi.fn().mockResolvedValue(null),
    findActiveSkillsByIds: vi.fn().mockResolvedValue([]),
    findActiveSkillsByText: vi.fn().mockResolvedValue([]),
    findActiveSkillsByExactText: vi.fn().mockResolvedValue([]),
    findAliasesBySkillIds: vi.fn().mockResolvedValue([]),
    findAliasesByText: vi.fn().mockResolvedValue([]),
    findAliasesByExactText: vi.fn().mockResolvedValue([]),
    createAlias: vi.fn().mockResolvedValue({}),
    findRelationBetween: vi.fn().mockResolvedValue(null),
    findRelationsOfSkill: vi.fn().mockResolvedValue([]),
    createRelation: vi.fn(),
    findPendingProposal: vi.fn().mockResolvedValue(null),
    findProposalById: vi.fn().mockResolvedValue(null),
    createProposal: vi.fn(),
    saveReview: vi.fn(),
  };
}

let repo: ReturnType<typeof makeFakeRepo>;
let service: SkillTaxonomyService;

// Runs before every test, so the tests do not affect each other
beforeEach(() => {
  repo = makeFakeRepo();
  service = new SkillTaxonomyService(repo as never);
});

// ---------- Tests ----------
describe('normalizeSkillText', () => {
  it('ignores capital letters and extra spaces', () => {
    expect(normalizeSkillText('  K8S ')).toBe('k8s');
    expect(normalizeSkillText('Power   BI')).toBe('power bi');
  });

  it('keeps symbols, so C, C++ and C# stay different', () => {
    expect(normalizeSkillText('C++')).toBe('c++');
    expect(normalizeSkillText('C#')).toBe('c#');
  });
});

describe('normalizeSkills', () => {
  it('finds skills by alias and by name, in the same order as the request', async () => {
    repo.findAliasesByExactText.mockResolvedValue([k8sAlias]);
    repo.findActiveSkillsByExactText.mockResolvedValue([react, kubernetes]);

    const result = await service.normalizeSkills(['K8s', 'Unknown', 'react']);

    expect(result.map((item) => item.name)).toEqual(['Kubernetes', null, 'React']);
    expect(result[0]).toMatchObject({ matched: true, skillId: 'id-k8s' });
    expect(result[1]).toMatchObject({ matched: false, skillId: null });
  });
});

describe('searchSkills', () => {
  it('puts the exact match first', async () => {
    const javaScript = makeSkill('id-js', 'JavaScript');
    const nodeJs = makeSkill('id-node', 'Node.js');
    repo.findAliasesByText.mockResolvedValue([{ skillId: 'id-js', normalizedAlias: 'js' }]);
    repo.findActiveSkillsByText.mockResolvedValue([nodeJs, javaScript]);

    const result = await service.searchSkills({ q: 'JS', limit: 10 });

    expect(result.map((skill) => skill.name)).toEqual(['JavaScript', 'Node.js']);
  });
});

describe('createSkill', () => {
  const input = {
    name: 'K8s',
    category: 'TOOLS_FRAMEWORKS' as const,
    domain: 'DevOps',
    learningTopicTags: [],
  };

  it('rejects a name that is already an alias', async () => {
    repo.findAliasesByExactText.mockResolvedValue([k8sAlias]);

    await expect(service.createSkill(input)).rejects.toMatchObject({ code: 'ALIAS_EXISTS' });
    expect(repo.createSkill).not.toHaveBeenCalled();
  });

  it('rejects a name that already exists', async () => {
    repo.createSkill.mockRejectedValue(duplicateError);

    await expect(service.createSkill(input)).rejects.toMatchObject({
      statusCode: 409,
      code: 'SKILL_EXISTS',
    });
  });
});

describe('updateSkill', () => {
  it('returns 404 when the skill does not exist', async () => {
    await expect(service.updateSkill('wrong-id', { domain: 'Web' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('updates normalizedName when the name changes', async () => {
    repo.findSkillById.mockResolvedValue(react);
    repo.updateSkill.mockResolvedValue({ ...react, name: 'React JS', version: 2 });

    const result = await service.updateSkill('id-react', { name: 'React JS' });

    expect(repo.updateSkill).toHaveBeenCalledWith(react, {
      name: 'React JS',
      normalizedName: 'react js',
    });
    expect(result.version).toBe(2);
  });

  it('stops when someone else changed the skill at the same time', async () => {
    repo.findSkillById.mockResolvedValue(react);
    repo.updateSkill.mockResolvedValue(null);

    await expect(service.updateSkill('id-react', { domain: 'Web' })).rejects.toMatchObject({
      code: 'SKILL_CHANGED',
    });
  });
});

describe('addAlias', () => {
  beforeEach(() => {
    repo.findSkillById.mockResolvedValue(angular);
  });

  it('saves the alias with its normalized text', async () => {
    await service.addAlias('id-angular', 'Angular 2');
    expect(repo.createAlias).toHaveBeenCalledWith('id-angular', 'Angular 2', 'angular 2');
  });

  it('rejects the name of an official skill', async () => {
    repo.findSkillByName.mockResolvedValue(react);
    await expect(service.addAlias('id-angular', 'React')).rejects.toMatchObject({
      code: 'SKILL_EXISTS',
    });
  });

  it('rejects an alias that is already used', async () => {
    repo.createAlias.mockRejectedValue(duplicateError);
    await expect(service.addAlias('id-angular', 'Angular 2')).rejects.toMatchObject({
      code: 'ALIAS_EXISTS',
    });
  });
});

describe('relations', () => {
  const input = {
    targetSkillId: 'id-angular',
    relationType: 'SIBLING' as const,
    proximityWeight: 0.7,
  };

  it('does not link a skill to itself', async () => {
    await expect(service.addRelation('id-angular', input)).rejects.toMatchObject({
      code: 'SAME_SKILL',
    });
  });

  it('does not link the same two skills twice', async () => {
    repo.findSkillById.mockResolvedValue(react);
    repo.findRelationBetween.mockResolvedValue({});
    await expect(service.addRelation('id-react', input)).rejects.toMatchObject({
      code: 'RELATION_EXISTS',
    });
  });

  it('shows PARENT, CHILD and SIBLING correctly and skips archived skills', async () => {
    const link = (sourceSkillId: string, targetSkillId: string, relationType: string) => ({
      _id: `${sourceSkillId}-${targetSkillId}`,
      sourceSkillId,
      targetSkillId,
      relationType,
      proximityWeight: 0.8,
    });
    repo.findSkillById.mockResolvedValue(makeSkill('pg', 'PostgreSQL'));
    repo.findRelationsOfSkill.mockResolvedValue([
      link('sql', 'pg', 'PARENT_CHILD'), // sql is the parent of pg
      link('pg', 'postgis', 'PARENT_CHILD'), // postgis is a child of pg
      link('pg', 'mysql', 'SIBLING'),
      link('pg', 'archived', 'SIBLING'), // not returned by findActiveSkillsByIds
    ]);
    repo.findActiveSkillsByIds.mockResolvedValue([
      makeSkill('sql', 'SQL'),
      makeSkill('postgis', 'PostGIS'),
      makeSkill('mysql', 'MySQL'),
    ]);

    const result = await service.getRelatedSkills('pg');

    expect(result.map((item) => [item.name, item.relatedAs])).toEqual([
      ['SQL', 'PARENT'],
      ['PostGIS', 'CHILD'],
      ['MySQL', 'SIBLING'],
    ]);
  });
});

describe('proposals', () => {
  it('rejects a skill that is already in the dictionary', async () => {
    repo.findSkillByName.mockResolvedValue(react);
    await expect(
      service.createProposal({ proposedName: 'React', source: 'USER_PROPOSED' })
    ).rejects.toMatchObject({ code: 'SKILL_EXISTS' });
  });

  it('rejects a skill that is already waiting for review', async () => {
    repo.findPendingProposal.mockResolvedValue(pendingProposal);
    await expect(
      service.createProposal({ proposedName: 'graphql', source: 'AI_DETECTED' })
    ).rejects.toMatchObject({ code: 'PROPOSAL_EXISTS' });
  });

  it('APPROVED creates a new skill with the proposed name', async () => {
    repo.findProposalById.mockResolvedValue(pendingProposal);
    repo.createSkill.mockResolvedValue(makeSkill('id-new', 'GraphQL'));
    repo.saveReview.mockResolvedValue({ ...pendingProposal, status: 'APPROVED' });

    await service.reviewProposal(
      'proposal-1',
      { status: 'APPROVED', category: 'TECHNICAL', domain: 'Web', learningTopicTags: [] },
      'admin-1'
    );

    expect(repo.createSkill.mock.calls[0][0]).toMatchObject({ name: 'GraphQL' });
    expect(repo.saveReview).toHaveBeenCalledWith('proposal-1', {
      status: 'APPROVED',
      resolvedSkillId: 'id-new',
      reviewedBy: 'admin-1',
    });
  });

  it('MERGED adds the name as an alias of an existing skill', async () => {
    repo.findProposalById.mockResolvedValue(pendingProposal);
    repo.findSkillById.mockResolvedValue(react);
    repo.saveReview.mockResolvedValue({ ...pendingProposal, status: 'MERGED' });

    await service.reviewProposal('proposal-1', { status: 'MERGED', skillId: 'id-react' });

    expect(repo.createAlias).toHaveBeenCalledWith('id-react', 'GraphQL', 'graphql');
    expect(repo.createSkill).not.toHaveBeenCalled();
  });

  it('REJECTED does not change the dictionary', async () => {
    repo.findProposalById.mockResolvedValue(pendingProposal);
    repo.saveReview.mockResolvedValue({ ...pendingProposal, status: 'REJECTED' });

    await service.reviewProposal('proposal-1', { status: 'REJECTED' });

    expect(repo.createSkill).not.toHaveBeenCalled();
    expect(repo.createAlias).not.toHaveBeenCalled();
  });

  it('cannot be reviewed twice', async () => {
    repo.findProposalById.mockResolvedValue({ ...pendingProposal, status: 'APPROVED' });
    await expect(
      service.reviewProposal('proposal-1', { status: 'REJECTED' })
    ).rejects.toMatchObject({ statusCode: 409, code: 'PROPOSAL_REVIEWED' });
  });
});

describe('validation', () => {
  it('rejects an unknown category', () => {
    const result = createSkillSchema.safeParse({ name: 'X', category: 'WRONG', domain: 'Web' });
    expect(result.success).toBe(false);
  });

  it('does not clear learningTopicTags when they are not sent', () => {
    expect(updateSkillSchema.parse({ domain: 'Web' })).toEqual({ domain: 'Web' });
  });

  it('rejects an empty update and an empty normalize list', () => {
    expect(updateSkillSchema.safeParse({}).success).toBe(false);
    expect(normalizeSkillsSchema.safeParse({ skills: [] }).success).toBe(false);
  });

  it('needs a skillId for MERGED', () => {
    expect(reviewProposalSchema.safeParse({ status: 'MERGED' }).success).toBe(false);
    expect(reviewProposalSchema.safeParse({ status: 'REJECTED' }).success).toBe(true);
  });
});