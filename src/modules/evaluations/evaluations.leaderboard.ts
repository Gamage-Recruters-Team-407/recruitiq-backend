// DEV-16 | evaluations | Redis Sorted-Set Leaderboard Cache & Server-Side Query Engine (NFR-PERF-003)
import Redis from 'ioredis';
import type {
  JobRankingsQuery,
  LeaderboardAppliedFilters,
  LeaderboardPagination,
  RankedCandidate,
  SortOrder,
} from './evaluations.types';
import { RankedCandidateSchema } from './evaluations.validation';

const DEFAULT_LEADERBOARD_TTL_SECONDS = 3600;

export function buildLeaderboardZsetKey(
  tenantId: string,
  jobId: string,
  scoringPolicyVersion: string,
): string {
  return `leaderboard:${tenantId}:${jobId}:${scoringPolicyVersion}`;
}

export function buildLeaderboardMetaKey(
  tenantId: string,
  jobId: string,
  scoringPolicyVersion: string,
): string {
  return `leaderboard:meta:${tenantId}:${jobId}:${scoringPolicyVersion}`;
}

export function buildLeaderboardPoliciesKey(tenantId: string, jobId: string): string {
  return `leaderboard:policies:${tenantId}:${jobId}`;
}

export interface RedisLeaderboardClient {
  zadd(key: string, ...args: (string | number)[]): Promise<number>;
  zrevrange(key: string, start: number, stop: number): Promise<string[]>;
  hset(key: string, fieldValues: Record<string, string>): Promise<number>;
  hgetall(key: string): Promise<Record<string, string>>;
  sadd(key: string, ...members: string[]): Promise<number>;
  smembers(key: string): Promise<string[]>;
  del(...keys: string[]): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
}

/**
 * Fast Map-based Redis sorted-set client for unit/integration tests and offline dev fallback.
 */
export class InMemoryRedisLeaderboardClient implements RedisLeaderboardClient {
  private readonly zsets = new Map<string, Map<string, number>>();
  private readonly hashes = new Map<string, Map<string, string>>();
  private readonly sets = new Map<string, Set<string>>();
  private readonly expirations = new Map<string, number>();

  private purgeIfExpired(key: string): void {
    const expiresAt = this.expirations.get(key);
    if (expiresAt !== undefined && Date.now() >= expiresAt) {
      this.expirations.delete(key);
      this.zsets.delete(key);
      this.hashes.delete(key);
      this.sets.delete(key);
    }
  }

  public async zadd(key: string, ...args: (string | number)[]): Promise<number> {
    this.purgeIfExpired(key);
    if (args.length % 2 !== 0) {
      throw new Error('zadd requires alternating score and member arguments');
    }
    let zset = this.zsets.get(key);
    if (!zset) {
      zset = new Map<string, number>();
      this.zsets.set(key, zset);
    }
    let added = 0;
    for (let i = 0; i < args.length; i += 2) {
      const score = Number(args[i]);
      const member = String(args[i + 1]);
      if (!zset.has(member)) added += 1;
      zset.set(member, score);
    }
    return added;
  }

  public async zrevrange(key: string, start: number, stop: number): Promise<string[]> {
    this.purgeIfExpired(key);
    const zset = this.zsets.get(key);
    if (!zset || zset.size === 0) return [];

    const sorted = [...zset.entries()].sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0]);
    });

    const len = sorted.length;
    const normStart = start < 0 ? Math.max(len + start, 0) : start;
    const normStop = stop < 0 ? len + stop : Math.min(stop, len - 1);
    if (normStart > normStop || normStart >= len) return [];

    return sorted.slice(normStart, normStop + 1).map(([member]) => member);
  }

  public async hset(key: string, fieldValues: Record<string, string>): Promise<number> {
    this.purgeIfExpired(key);
    let hash = this.hashes.get(key);
    if (!hash) {
      hash = new Map<string, string>();
      this.hashes.set(key, hash);
    }
    let added = 0;
    for (const [field, value] of Object.entries(fieldValues)) {
      if (!hash.has(field)) added += 1;
      hash.set(field, value);
    }
    return added;
  }

  public async hgetall(key: string): Promise<Record<string, string>> {
    this.purgeIfExpired(key);
    const hash = this.hashes.get(key);
    if (!hash) return {};
    const out: Record<string, string> = {};
    for (const [field, value] of hash.entries()) {
      out[field] = value;
    }
    return out;
  }

  public async sadd(key: string, ...members: string[]): Promise<number> {
    this.purgeIfExpired(key);
    let set = this.sets.get(key);
    if (!set) {
      set = new Set<string>();
      this.sets.set(key, set);
    }
    let added = 0;
    for (const member of members) {
      if (!set.has(member)) {
        set.add(member);
        added += 1;
      }
    }
    return added;
  }

  public async smembers(key: string): Promise<string[]> {
    this.purgeIfExpired(key);
    const set = this.sets.get(key);
    return set ? [...set.values()] : [];
  }

  public async del(...keys: string[]): Promise<number> {
    let removed = 0;
    for (const key of keys) {
      const existed =
        this.zsets.delete(key) ||
        this.hashes.delete(key) ||
        this.sets.delete(key);
      this.expirations.delete(key);
      if (existed) removed += 1;
    }
    return removed;
  }

  public async expire(key: string, seconds: number): Promise<number> {
    const exists = this.zsets.has(key) || this.hashes.has(key) || this.sets.has(key);
    if (!exists) return 0;
    this.expirations.set(key, Date.now() + Math.max(0, seconds) * 1000);
    return 1;
  }

  public clear(): void {
    this.zsets.clear();
    this.hashes.clear();
    this.sets.clear();
    this.expirations.clear();
  }
}

class IoredisLeaderboardAdapter implements RedisLeaderboardClient {
  private readonly client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
  }

  public async zadd(key: string, ...args: (string | number)[]): Promise<number> {
    const result = await this.client.zadd(key, ...args);
    return Number(result);
  }

  public async zrevrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.client.zrevrange(key, start, stop);
  }

  public async hset(key: string, fieldValues: Record<string, string>): Promise<number> {
    return this.client.hset(key, fieldValues);
  }

  public async hgetall(key: string): Promise<Record<string, string>> {
    return this.client.hgetall(key);
  }

  public async sadd(key: string, ...members: string[]): Promise<number> {
    return this.client.sadd(key, ...members);
  }

  public async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key);
  }

  public async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0;
    return this.client.del(...keys);
  }

  public async expire(key: string, seconds: number): Promise<number> {
    return this.client.expire(key, seconds);
  }
}

/**
 * Creates a real `ioredis` leaderboard client ONLY when `REDIS_URL` is configured
 * outside `NODE_ENV=test`; otherwise returns `InMemoryRedisLeaderboardClient`.
 */
export function createRedisLeaderboardClient(): RedisLeaderboardClient {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (redisUrl && redisUrl.length > 0 && process.env.NODE_ENV !== 'test') {
    return new IoredisLeaderboardAdapter(redisUrl);
  }
  return new InMemoryRedisLeaderboardClient();
}

/**
 * Encodes composite compatibility score + deterministic tie-breakers
 * (`mandatory_met_count`, `readiness_index_score`, `rerank_score`) into a single
 * IEEE-754 safe integer sorted-set score (`<= 1e13 < Number.MAX_SAFE_INTEGER`).
 */
export function computeLeaderboardZsetScore(candidate: RankedCandidate): number {
  const compositeInt = Math.round(
    Math.min(100, Math.max(0, candidate.composite_compatibility_score)) * 100,
  );
  const mandatoryInt = Math.min(99, Math.max(0, candidate.mandatory_met_count));
  const readinessInt = Math.round(
    Math.min(100, Math.max(0, candidate.readiness_index_score)) * 100,
  );
  const rerankRaw = candidate.rank_components_json?.rerank_score ?? 0;
  const rerankInt = Math.round(Math.min(1, Math.max(0, rerankRaw)) * 999);

  return (
    compositeInt * 1_000_000_000 +
    mandatoryInt * 10_000_000 +
    readinessInt * 1_000 +
    rerankInt
  );
}

export interface LeaderboardQueryResult {
  items: RankedCandidate[];
  pagination: LeaderboardPagination;
  applied_filters: LeaderboardAppliedFilters;
}

function compareRankPositionsAsc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
}

function compareCandidates(
  a: RankedCandidate,
  b: RankedCandidate,
  sort: JobRankingsQuery['sort'],
  order: SortOrder,
): number {
  const dir = order === 'asc' ? 1 : -1;
  let primaryDiff = 0;

  switch (sort) {
    case 'rank': {
      // Null rank_position always sorts last regardless of asc/desc.
      if (a.rank_position === null && b.rank_position === null) {
        primaryDiff = 0;
      } else if (a.rank_position === null) {
        return 1;
      } else if (b.rank_position === null) {
        return -1;
      } else {
        primaryDiff = (a.rank_position - b.rank_position) * dir;
      }
      break;
    }
    case 'score':
      primaryDiff = (a.composite_compatibility_score - b.composite_compatibility_score) * dir;
      break;
    case 'confidence':
      primaryDiff = (a.evaluation_confidence - b.evaluation_confidence) * dir;
      break;
    case 'readiness':
      primaryDiff = (a.readiness_index_score - b.readiness_index_score) * dir;
      break;
  }

  if (primaryDiff !== 0) return primaryDiff;

  const rankTie = compareRankPositionsAsc(a.rank_position, b.rank_position);
  if (rankTie !== 0) return rankTie;

  return a.application_id.localeCompare(b.application_id);
}

/**
 * Pure server-side filter, deterministic sort, and pagination over candidate rows.
 * Optimized to run well below 1.0 s P95 for 2,000+ applicants (NFR-PERF-003).
 */
export function queryLeaderboardCandidates(
  candidates: readonly RankedCandidate[],
  query: JobRankingsQuery,
): LeaderboardQueryResult {
  const sort = query.sort;
  const order: SortOrder = query.order ?? (sort === 'rank' ? 'asc' : 'desc');
  const stageFilter = query.stage?.trim().toLowerCase();

  const filtered: RankedCandidate[] = [];
  for (const candidate of candidates) {
    if (query.tier !== undefined && candidate.match_tier !== query.tier) continue;
    if (
      query.minScore !== undefined &&
      candidate.composite_compatibility_score < query.minScore
    ) {
      continue;
    }
    if (
      query.maxCriticalGaps !== undefined &&
      candidate.critical_cnt > query.maxCriticalGaps
    ) {
      continue;
    }
    if (query.confidence !== undefined && candidate.confidence_band !== query.confidence) {
      continue;
    }
    if (stageFilter !== undefined) {
      const candidateStage = candidate.current_stage?.trim().toLowerCase();
      if (candidateStage !== stageFilter) continue;
    }
    if (query.lowConfidenceOnly === true && !candidate.low_confidence_alert_flag) {
      continue;
    }
    filtered.push(candidate);
  }

  filtered.sort((a, b) => compareCandidates(a, b, sort, order));

  const totalItems = filtered.length;
  const page = query.page;
  const pageSize = query.pageSize;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize);
  const startIdx = (page - 1) * pageSize;
  const items = filtered.slice(startIdx, startIdx + pageSize);

  const appliedFilters: LeaderboardAppliedFilters = {
    sort,
    order,
    ...(query.tier !== undefined ? { tier: query.tier } : {}),
    ...(query.minScore !== undefined ? { min_score: query.minScore } : {}),
    ...(query.maxCriticalGaps !== undefined
      ? { max_critical_gaps: query.maxCriticalGaps }
      : {}),
    ...(query.confidence !== undefined ? { confidence: query.confidence } : {}),
    ...(query.stage !== undefined ? { stage: query.stage } : {}),
    ...(query.lowConfidenceOnly !== undefined
      ? { low_confidence_only: query.lowConfidenceOnly }
      : {}),
  };

  return {
    items,
    pagination: {
      page,
      page_size: pageSize,
      total_items: totalItems,
      total_pages: totalPages,
    },
    applied_filters: appliedFilters,
  };
}

export class EvaluationsLeaderboardCache {
  private readonly redis: RedisLeaderboardClient;

  constructor(redisClient?: RedisLeaderboardClient) {
    this.redis = redisClient ?? createRedisLeaderboardClient();
  }

  public async upsertCandidates(
    tenantId: string,
    jobId: string,
    scoringPolicyVersion: string,
    candidates: readonly RankedCandidate[],
    ttlSeconds: number = DEFAULT_LEADERBOARD_TTL_SECONDS,
  ): Promise<void> {
    if (candidates.length === 0) return;

    const zsetKey = buildLeaderboardZsetKey(tenantId, jobId, scoringPolicyVersion);
    const metaKey = buildLeaderboardMetaKey(tenantId, jobId, scoringPolicyVersion);
    const policiesKey = buildLeaderboardPoliciesKey(tenantId, jobId);

    const zaddArgs: (string | number)[] = [];
    const metaPayload: Record<string, string> = {};

    for (const candidate of candidates) {
      zaddArgs.push(computeLeaderboardZsetScore(candidate), candidate.application_id);
      metaPayload[candidate.application_id] = JSON.stringify(candidate);
    }

    await this.redis.zadd(zsetKey, ...zaddArgs);
    await this.redis.hset(metaKey, metaPayload);
    await this.redis.sadd(policiesKey, scoringPolicyVersion);

    if (ttlSeconds > 0) {
      await this.redis.expire(zsetKey, ttlSeconds);
      await this.redis.expire(metaKey, ttlSeconds);
      await this.redis.expire(policiesKey, ttlSeconds);
    }
  }

  public async upsertCandidate(
    tenantId: string,
    jobId: string,
    scoringPolicyVersion: string,
    candidate: RankedCandidate,
    ttlSeconds: number = DEFAULT_LEADERBOARD_TTL_SECONDS,
  ): Promise<void> {
    await this.upsertCandidates(tenantId, jobId, scoringPolicyVersion, [candidate], ttlSeconds);
  }

  public async getCachedCandidates(
    tenantId: string,
    jobId: string,
    scoringPolicyVersion: string,
  ): Promise<RankedCandidate[] | null> {
    const zsetKey = buildLeaderboardZsetKey(tenantId, jobId, scoringPolicyVersion);
    const metaKey = buildLeaderboardMetaKey(tenantId, jobId, scoringPolicyVersion);

    const orderedIds = await this.redis.zrevrange(zsetKey, 0, -1);
    if (orderedIds.length === 0) return null;

    const metaMap = await this.redis.hgetall(metaKey);
    const results: RankedCandidate[] = [];

    for (const appId of orderedIds) {
      const raw = metaMap[appId];
      if (!raw) continue;
      const parsedJson: unknown = JSON.parse(raw);
      results.push(RankedCandidateSchema.parse(parsedJson));
    }

    return results.length > 0 ? results : null;
  }

  public async invalidateJob(
    tenantId: string,
    jobId: string,
    scoringPolicyVersion?: string,
  ): Promise<void> {
    const policiesKey = buildLeaderboardPoliciesKey(tenantId, jobId);

    if (scoringPolicyVersion !== undefined) {
      await this.redis.del(
        buildLeaderboardZsetKey(tenantId, jobId, scoringPolicyVersion),
        buildLeaderboardMetaKey(tenantId, jobId, scoringPolicyVersion),
      );
      return;
    }

    const trackedPolicies = await this.redis.smembers(policiesKey);
    const keysToDelete: string[] = [policiesKey];
    for (const policyVer of trackedPolicies) {
      keysToDelete.push(
        buildLeaderboardZsetKey(tenantId, jobId, policyVer),
        buildLeaderboardMetaKey(tenantId, jobId, policyVer),
      );
    }
    await this.redis.del(...keysToDelete);
  }

  public async queryCachedLeaderboard(
    tenantId: string,
    jobId: string,
    scoringPolicyVersion: string,
    query: JobRankingsQuery,
  ): Promise<LeaderboardQueryResult | null> {
    const cached = await this.getCachedCandidates(tenantId, jobId, scoringPolicyVersion);
    if (cached === null) return null;
    return queryLeaderboardCandidates(cached, query);
  }
}
