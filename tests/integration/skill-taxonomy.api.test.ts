// DEV-10 | skill-taxonomy | integration tests
// Sends real HTTP requests to the app: route -> auth -> validation -> controller -> service.
// Only the database functions are fake, so the team database is never touched.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import app from '../../src/app';
import { SkillTaxonomyRepository } from '../../src/modules/skill-taxonomy/skill-taxonomy.repository';

const TEST_SECRET = 'dev10-test-secret';
const repo = SkillTaxonomyRepository.prototype;

const kubernetes = {
  skillId: 'id-k8s',
  name: 'Kubernetes',
  normalizedName: 'kubernetes',
  category: 'TOOLS_FRAMEWORKS',
  domain: 'DevOps',
  learningTopicTags: [],
  status: 'ACTIVE',
  version: 1,
};
const k8sAlias = { skillId: 'id-k8s', aliasText: 'K8s', normalizedAlias: 'k8s' };

// Makes a login header for the given role
const loginAs = (role: string) => ({
  Authorization: `Bearer ${jwt.sign({ sub: 'user-1', email: 'user@test.local', role }, TEST_SECRET)}`,
});

beforeAll(() => {
  process.env.JWT_SECRET = TEST_SECRET;
});

// Removes the fake database functions after every test
afterEach(() => {
  vi.restoreAllMocks();
});

describe('login and roles', () => {
  it('returns 401 without a token', async () => {
    const res = await request(app).get('/api/skills');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  // it.each runs the same test for every row
  it.each([
    ['post', '/api/skills'],
    ['patch', '/api/skills/id-k8s'],
    ['post', '/api/skills/id-k8s/aliases'],
    ['post', '/api/skills/id-k8s/relations'],
    ['get', '/api/skill-proposals'],
    ['patch', '/api/skill-proposals/abc/status'],
  ] as const)('%s %s is only for SUPER_ADMIN', async (method, url) => {
    const res = await request(app)[method](url).set(loginAs('HR_MANAGER')).send({});
    expect(res.status).toBe(403);
  });

  it('does not let a job seeker propose a skill', async () => {
    const res = await request(app)
      .post('/api/skill-proposals')
      .set(loginAs('JOB_SEEKER'))
      .send({ proposedName: 'GraphQL' });
    expect(res.status).toBe(403);
  });
});

describe('skills', () => {
  it('GET /api/skills returns skills with aliases and pagination', async () => {
    vi.spyOn(repo, 'findSkills').mockResolvedValue({ items: [kubernetes], total: 1 } as never);
    vi.spyOn(repo, 'findAliasesBySkillIds').mockResolvedValue([k8sAlias] as never);

    const res = await request(app).get('/api/skills?limit=5').set(loginAs('JOB_SEEKER'));

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ name: 'Kubernetes', aliases: ['K8s'] });
    expect(res.body.data[0]).not.toHaveProperty('normalizedName'); // internal field
    expect(res.body.pagination).toEqual({ page: 1, limit: 5, total: 1, totalPages: 1 });
  });

  it('GET /api/skills/search returns 400 without search text', async () => {
    const res = await request(app).get('/api/skills/search').set(loginAs('JOB_SEEKER'));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
  });

  it('POST /api/skills/normalize converts K8s to Kubernetes', async () => {
    vi.spyOn(repo, 'findAliasesByExactText').mockResolvedValue([k8sAlias] as never);
    vi.spyOn(repo, 'findActiveSkillsByExactText').mockResolvedValue([kubernetes] as never);

    const res = await request(app)
      .post('/api/skills/normalize')
      .set(loginAs('HR_MANAGER'))
      .send({ skills: ['K8s', 'Unknown'] });

    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ matched: true, name: 'Kubernetes' });
    expect(res.body.data[1]).toMatchObject({ matched: false, skillId: null });
  });

  it('POST /api/skills returns 201 for a Super Admin', async () => {
    vi.spyOn(repo, 'findAliasesByExactText').mockResolvedValue([]);
    vi.spyOn(repo, 'findAliasesBySkillIds').mockResolvedValue([]);
    vi.spyOn(repo, 'createSkill').mockResolvedValue(kubernetes as never);

    const res = await request(app)
      .post('/api/skills')
      .set(loginAs('SUPER_ADMIN'))
      .send({ name: 'Kubernetes', category: 'TOOLS_FRAMEWORKS', domain: 'DevOps' });

    expect(res.status).toBe(201);
    expect(res.body.data.skillId).toBe('id-k8s');
  });

  it('GET /api/skills/:id/relations returns 404 for an unknown skill', async () => {
    vi.spyOn(repo, 'findSkillById').mockResolvedValue(null);
    const res = await request(app).get('/api/skills/wrong/relations').set(loginAs('JOB_SEEKER'));
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('SKILL_NOT_FOUND');
  });
});

describe('skill proposals', () => {
  it('saves the logged-in user as the proposer', async () => {
    vi.spyOn(repo, 'findSkillByName').mockResolvedValue(null);
    vi.spyOn(repo, 'findAliasesByExactText').mockResolvedValue([]);
    vi.spyOn(repo, 'findPendingProposal').mockResolvedValue(null);
    const create = vi
      .spyOn(repo, 'createProposal')
      .mockResolvedValue({ _id: 'p1', proposedName: 'GraphQL', status: 'PENDING' } as never);

    const res = await request(app)
      .post('/api/skill-proposals')
      .set(loginAs('HR_MANAGER'))
      .send({ proposedName: 'GraphQL' });

    expect(res.status).toBe(201);
    expect(create.mock.calls[0][0]).toEqual({
      proposedName: 'GraphQL',
      source: 'USER_PROPOSED',
      proposedBy: 'user-1',
    });
  });

  it('returns 404 when the proposal ID has a wrong format', async () => {
    const res = await request(app)
      .patch('/api/skill-proposals/wrong-id/status')
      .set(loginAs('SUPER_ADMIN'))
      .send({ status: 'REJECTED' });
    expect(res.status).toBe(404);
  });
});

describe('documentation', () => {
  it('shows the Swagger page and lists all 11 APIs without login', async () => {
    const page = await request(app).get('/api/skills/docs/');
    expect(page.status).toBe(200);

    const spec = await request(app).get('/api/skills/docs.json');
    const apis = Object.values(spec.body.paths).flatMap((path) => Object.keys(path as object));
    expect(apis).toHaveLength(11);
  });
});