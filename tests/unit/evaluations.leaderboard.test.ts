import { describe, expect, it } from 'vitest';
import {
  buildLeaderboardMetaKey,
  buildLeaderboardPoliciesKey,
  buildLeaderboardZsetKey,
  computeLeaderboardZsetScore,
  EvaluationsLeaderboardCache,
  InMemoryRedisLeaderboardClient,
  queryLeaderboardCandidates,
} from '../../src/modules/evaluations/evaluations.leaderboard';
import type {
  ConfidenceBand,
  MatchTier,
  RankedCandidate,
  ReadinessTier,
} from '../../src/modules/evaluations/evaluations.types';

function makeCandidate(
  idx: number,
  overrides: Partial<RankedCandidate> = {},
): RankedCandidate {
  const score = Number((95 - (idx % 60) * 0.9).toFixed(2));
  const tier: MatchTier =
    score >= 80
      ? 'STRONG_FIT'
      : score >= 65
        ? 'GOOD_FIT'
        : score >= 45
          ? 'PARTIAL_FIT'
          : 'LOW_FIT';
  const conf = Number((0.95 - (idx % 5) * 0.09).toFixed(3));
  const confBand: ConfidenceBand = conf >= 0.85 ? 'HIGH' : conf >= 0.7 ? 'MEDIUM' : 'LOW';
  const readiness = Number((92 - (idx % 50)).toFixed(2));
  const readinessTier: ReadinessTier =
    readiness >= 85
      ? 'ROLE_READY'
      : readiness >= 70
        ? 'NEAR_READY_TRAINABLE'
        : readiness >= 50
          ? 'DEVELOPING_FIT'
          : 'SIGNIFICANT_GAP';
  const stages = ['SCREENING', 'AI_REVIEW', 'SHORTLISTED', 'INTERVIEW'];

  return {
    rank_position: idx + 1,
    evaluation_id: `eval-${idx + 1}`,
    application_id: `app-${String(idx + 1).padStart(4, '0')}`,
    candidate_label: `Candidate #A-${1000 + idx}`,
    status: 'COMPLETED',
    composite_compatibility_score: score,
    match_tier: tier,
    mandatory_met_count: 4 - (idx % 4),
    mandatory_total_count: 4,
    critical_cnt: idx % 3,
    moderate_cnt: 1,
    minor_cnt: 1,
    readiness_index_score: readiness,
    readiness_tier: readinessTier,
    current_stage: stages[idx % stages.length],
    evaluation_confidence: conf,
    confidence_band: confBand,
    low_confidence_alert_flag: conf < 0.7,
    human_override_flag: false,
    outdated_benchmark: false,
    blind_mode_applied: false,
    rank_components_json: {
      semantic_composite_score: score,
      mandatory_coverage_ratio: Number(((4 - (idx % 4)) / 4).toFixed(4)),
      readiness_index_score: readiness,
      rerank_score: Number((0.9 - (idx % 10) * 0.03).toFixed(4)),
      rerank_alpha: 0.15,
      penalty_cap_applied: false,
      penalty_cap_value: null,
      tiebreak_version: '1.0.0',
      tiebreak_keys: [score, 4 - (idx % 4), readiness, 0.85, `app-${String(idx + 1).padStart(4, '0')}`],
    },
    ...overrides,
  };
}

describe('DEV-16 Redis Leaderboard Cache & Server-Side Query Engine (NFR-PERF-003)', () => {
  it('builds exact canonical Redis keys and monotonic tie-break ZSET scores', () => {
    expect(buildLeaderboardZsetKey('tenant-acme-001', 'job-bi-001', '1.0.0')).toBe(
      'leaderboard:tenant-acme-001:job-bi-001:1.0.0',
    );
    expect(buildLeaderboardMetaKey('tenant-acme-001', 'job-bi-001', '1.0.0')).toBe(
      'leaderboard:meta:tenant-acme-001:job-bi-001:1.0.0',
    );
    expect(buildLeaderboardPoliciesKey('tenant-acme-001', 'job-bi-001')).toBe(
      'leaderboard:policies:tenant-acme-001:job-bi-001',
    );

    const a = makeCandidate(0, {
      composite_compatibility_score: 84.6,
      mandatory_met_count: 4,
      readiness_index_score: 78,
    });
    const b = makeCandidate(1, {
      composite_compatibility_score: 84.6,
      mandatory_met_count: 3,
      readiness_index_score: 90,
    });
    expect(computeLeaderboardZsetScore(a)).toBeGreaterThan(computeLeaderboardZsetScore(b));
    expect(computeLeaderboardZsetScore(a)).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  it('supports multi-facet filtering, sorting, deterministic tie-breaks, and pagination', () => {
    const candidates: RankedCandidate[] = [
      makeCandidate(0, {
        application_id: 'app-0001',
        rank_position: 1,
        composite_compatibility_score: 90,
        match_tier: 'STRONG_FIT',
        critical_cnt: 0,
        evaluation_confidence: 0.92,
        confidence_band: 'HIGH',
        low_confidence_alert_flag: false,
        readiness_index_score: 88,
        current_stage: 'SHORTLISTED',
      }),
      makeCandidate(1, {
        application_id: 'app-0002',
        rank_position: 2,
        composite_compatibility_score: 84.6,
        match_tier: 'STRONG_FIT',
        critical_cnt: 0,
        evaluation_confidence: 0.62,
        confidence_band: 'LOW',
        low_confidence_alert_flag: true,
        readiness_index_score: 78,
        current_stage: 'shortlisted',
      }),
      makeCandidate(2, {
        application_id: 'app-0003',
        rank_position: 3,
        composite_compatibility_score: 72,
        match_tier: 'GOOD_FIT',
        critical_cnt: 2,
        evaluation_confidence: 0.88,
        confidence_band: 'HIGH',
        low_confidence_alert_flag: false,
        readiness_index_score: 95,
        current_stage: 'SCREENING',
      }),
      makeCandidate(3, {
        application_id: 'app-0004',
        rank_position: null,
        composite_compatibility_score: 72,
        match_tier: 'GOOD_FIT',
        critical_cnt: 1,
        evaluation_confidence: 0.75,
        confidence_band: 'MEDIUM',
        low_confidence_alert_flag: false,
        readiness_index_score: 70,
        current_stage: 'INTERVIEW',
      }),
    ];

    // Multi-facet filter: STRONG_FIT + maxCriticalGaps=0 + stage='SHORTLISTED' (case-insensitive) + lowConfidenceOnly=true
    const filtered = queryLeaderboardCandidates(candidates, {
      page: 1,
      pageSize: 10,
      sort: 'rank',
      tier: 'STRONG_FIT',
      minScore: 80,
      maxCriticalGaps: 0,
      confidence: 'LOW',
      stage: 'SHORTLISTED',
      lowConfidenceOnly: true,
    });
    expect(filtered.items.map((i) => i.application_id)).toEqual(['app-0002']);
    expect(filtered.pagination).toEqual({
      page: 1,
      page_size: 10,
      total_items: 1,
      total_pages: 1,
    });

    // Sort by readiness desc -> app-0003 (95) first
    const byReadiness = queryLeaderboardCandidates(candidates, {
      page: 1,
      pageSize: 2,
      sort: 'readiness',
      order: 'desc',
    });
    expect(byReadiness.items.map((i) => i.application_id)).toEqual(['app-0003', 'app-0001']);
    expect(byReadiness.pagination.total_pages).toBe(2);

    // Sort by score asc + deterministic tiebreak (rank_position 3 before null)
    const byScoreAsc = queryLeaderboardCandidates(candidates, {
      page: 1,
      pageSize: 10,
      sort: 'score',
      order: 'asc',
    });
    expect(byScoreAsc.items.map((i) => i.application_id)).toEqual([
      'app-0003',
      'app-0004',
      'app-0002',
      'app-0001',
    ]);

    // Sort by confidence desc
    const byConfDesc = queryLeaderboardCandidates(candidates, {
      page: 1,
      pageSize: 10,
      sort: 'confidence',
    });
    expect(byConfDesc.items.map((i) => i.application_id)).toEqual([
      'app-0001',
      'app-0003',
      'app-0004',
      'app-0002',
    ]);
  });

  it('supports cache hit, cache miss, single upsert, and single-policy / all-policy invalidation', async () => {
    const redis = new InMemoryRedisLeaderboardClient();
    const cache = new EvaluationsLeaderboardCache(redis);

    // Miss returns null
    expect(await cache.getCachedCandidates('tenant-acme-001', 'job-bi-001', '1.0.0')).toBeNull();
    expect(
      await cache.queryCachedLeaderboard('tenant-acme-001', 'job-bi-001', '1.0.0', {
        page: 1,
        pageSize: 25,
        sort: 'rank',
      }),
    ).toBeNull();

    // Upsert across two policy versions
    await cache.upsertCandidate('tenant-acme-001', 'job-bi-001', '1.0.0', makeCandidate(0));
    await cache.upsertCandidate('tenant-acme-001', 'job-bi-001', '2.0.0', makeCandidate(1));

    const hitV1 = await cache.getCachedCandidates('tenant-acme-001', 'job-bi-001', '1.0.0');
    expect(hitV1).toHaveLength(1);

    // Single-policy invalidation keeps v2 intact
    await cache.invalidateJob('tenant-acme-001', 'job-bi-001', '1.0.0');
    expect(await cache.getCachedCandidates('tenant-acme-001', 'job-bi-001', '1.0.0')).toBeNull();
    expect(await cache.getCachedCandidates('tenant-acme-001', 'job-bi-001', '2.0.0')).toHaveLength(1);

    // All-policy invalidation clears remaining policy keys
    await cache.invalidateJob('tenant-acme-001', 'job-bi-001');
    expect(await cache.getCachedCandidates('tenant-acme-001', 'job-bi-001', '2.0.0')).toBeNull();
  });

  it('satisfies NFR-PERF-003: 2,000 candidates upserted + filtered + sorted + paginated in < 1,000 ms', async () => {
    const redis = new InMemoryRedisLeaderboardClient();
    const cache = new EvaluationsLeaderboardCache(redis);
    const candidates2000 = Array.from({ length: 2000 }, (_, i) => makeCandidate(i));

    const start = performance.now();
    await cache.upsertCandidates('tenant-acme-001', 'job-perf-2000', '1.0.0', candidates2000);
    const result = await cache.queryCachedLeaderboard('tenant-acme-001', 'job-perf-2000', '1.0.0', {
      page: 2,
      pageSize: 25,
      sort: 'score',
      order: 'desc',
      tier: 'STRONG_FIT',
      maxCriticalGaps: 1,
    });
    const elapsedMs = performance.now() - start;

    expect(result).not.toBeNull();
    expect(result!.items).toHaveLength(25);
    expect(result!.pagination.total_items).toBeGreaterThan(25);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
