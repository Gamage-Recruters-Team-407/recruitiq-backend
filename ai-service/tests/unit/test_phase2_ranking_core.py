"""DEV-16 Backend Phase 2 — Deterministic Ranking Core QA Suite.

Uses `unittest.TestCase` so the entire suite runs cleanly under BOTH:
- `python -m unittest discover -s tests/unit -v`
- `pytest`

Covers:
1. 50-run shuffled determinism invariance (byte-for-byte identical outputs).
2. Candidate #C-1042 reference assertions (un-capped STRONG_FIT, exact 84.60 baseline).
3. Configurable mandatory-gap penalty cap (enabled, disabled, custom cap, rerank ceiling).
4. Missing-evidence / low-confidence safeguard (sparse_cv, ocr_noise, never penalized).
5. Tiers & confidence band boundary checks + custom config overrides.
6. Stage 1 top-K Cross-Encoder reranker (exact top-K slice, lazy import, fallback, custom scorer).
7. Versioned 5-level tie-breaking precedence + fixture tie_pair_a < tie_pair_b.
8. Counterfactual name/gender twin fairness invariance (0.00 score & 0.0000 rerank delta).
9. Strict tenant/job isolation, BR-004 weight validation, empty candidate list.
10. DEV-19 comparative delta attributes (percentiles, median/top deltas).
11. Live FastAPI `POST /internal/v1/jobs/{job_id}/rank` + `RankingService.rank_job_from_adapters`.
12. NFR-PERF-003 sanity benchmark (2,000 candidates ranked well under 1.0 s).
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import random
import sys
import time
from typing import Any, Sequence
import unittest

_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(_AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_AI_SERVICE_ROOT))

from app.main import app  # noqa: E402
from app.modules.candidate_ranking.adapters.mock import MockAdapterBundle  # noqa: E402
from app.modules.candidate_ranking.auth import (  # noqa: E402
    EXPECTED_AI_SERVICE_AUDIENCE,
    mint_service_jwt,
)
from app.modules.candidate_ranking.core import (  # noqa: E402
    CrossEncoderScorer,
    DeterministicCrossEncoderScorer,
    InvalidWeightsError,
    LazyCrossEncoderScorer,
    MissingSkillGapError,
    RankingIsolationError,
    RerankCandidateInput,
    TiebreakMetrics,
    apply_topk_rerank,
    assign_unique_candidate_labels,
    build_tiebreak_keys,
    classify_confidence_band,
    classify_match_tier,
    compute_median_decimal,
    derive_blind_candidate_label,
    rank_candidates,
    sort_by_tiebreak,
    validate_applied_weights,
)
from app.modules.candidate_ranking.engine import CandidateRankingEngine  # noqa: E402
from app.modules.candidate_ranking.schemas import (  # noqa: E402
    AppliedWeights,
    ConfidenceBand,
    EvaluationGenerateRequest,
    MatchTier,
    RankJobRequest,
    RankJobResponse,
    SemanticMatchResult,
    SkillGapReport,
)
from app.modules.candidate_ranking.service import (  # noqa: E402
    RankingService,
    RankingValidationError,
)
from app.modules.candidate_ranking.utils import (  # noqa: E402
    MandatoryGapPenaltyConfig,
    RerankerConfig,
    ScoringPolicyConfig,
    TierThreshold,
    TiersConfig,
    load_confidence_config,
    load_scoring_policy,
    load_tiers_config,
)
from tests.fixtures.dataset import get_fixture_dataset  # noqa: E402
from tests.fixtures.generator import DEFAULT_SEED  # noqa: E402

_FIXED_TS = datetime(2026, 12, 30, 8, 30, 0, tzinfo=timezone.utc)


def _invoke_fastapi(
    method: str,
    path: str,
    json_body: dict[str, Any] | None = None,
    extra_headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, Any]]:
    """Invoke FastAPI via `TestClient` when `httpx` is available, or ASGI fallback."""
    try:
        import httpx  # noqa: F401
        from fastapi.testclient import TestClient

        with TestClient(app) as client:
            response = client.request(
                method, path, json=json_body, headers=extra_headers or {}
            )
            return response.status_code, response.json()
    except (ImportError, RuntimeError):
        body_bytes = (
            json.dumps(json_body).encode("utf-8") if json_body is not None else b""
        )
        headers: list[tuple[bytes, bytes]] = [(b"host", b"testserver")]
        if json_body is not None:
            headers.append((b"content-type", b"application/json"))
            headers.append((b"content-length", str(len(body_bytes)).encode("ascii")))
        if extra_headers:
            for key, value in extra_headers.items():
                headers.append((key.lower().encode("ascii"), value.encode("ascii")))

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method.upper(),
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": b"",
            "headers": headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }

        sent = False
        status_code = 500
        chunks: list[bytes] = []

        async def receive() -> dict[str, Any]:
            nonlocal sent
            if not sent:
                sent = True
                return {
                    "type": "http.request",
                    "body": body_bytes,
                    "more_body": False,
                }
            return {"type": "http.disconnect"}

        async def send(message: dict[str, Any]) -> None:
            nonlocal status_code
            if message["type"] == "http.response.start":
                status_code = int(message["status"])
            elif message["type"] == "http.response.body":
                chunks.append(message.get("body", b""))

        asyncio.run(app(scope, receive, send))
        return status_code, json.loads(b"".join(chunks).decode("utf-8"))


class _ConstantFakeScorer:
    """Custom CrossEncoderScorer test double returning a fixed score for every candidate."""

    def __init__(self, score: Decimal, version: str = "fake-const-reranker-v1") -> None:
        self._score = score
        self._version = version
        self.called_ids: list[str] = []

    @property
    def model_version(self) -> str:
        return self._version

    def score_candidates(
        self,
        candidates: Sequence[RerankCandidateInput],
    ) -> dict[str, Decimal]:
        self.called_ids = [c.application_id for c in candidates]
        return {c.application_id: self._score for c in candidates}


class TestPhase2TiersAndTiebreak(unittest.TestCase):
    """Exact boundary tests for `core/tiers.py` and 5-level `core/tiebreak.py`."""

    def test_match_tier_boundaries_and_custom_config(self) -> None:
        boundary_cases = [
            (Decimal("100.00"), MatchTier.STRONG_FIT),
            (Decimal("80.00"), MatchTier.STRONG_FIT),
            (Decimal("79.99"), MatchTier.GOOD_FIT),
            (Decimal("65.00"), MatchTier.GOOD_FIT),
            (Decimal("64.99"), MatchTier.PARTIAL_FIT),
            (Decimal("45.00"), MatchTier.PARTIAL_FIT),
            (Decimal("44.99"), MatchTier.LOW_FIT),
            (Decimal("0.00"), MatchTier.LOW_FIT),
        ]
        for score, expected in boundary_cases:
            self.assertEqual(
                classify_match_tier(score), expected, f"Tier mismatch at {score}"
            )

        for invalid in (Decimal("-0.01"), Decimal("100.01")):
            with self.assertRaises(ValueError):
                classify_match_tier(invalid)

        # Custom TiersConfig override proves zero hardcoded cut-offs
        custom_tiers = TiersConfig(
            version="custom-1",
            tiers=(
                TierThreshold(MatchTier.STRONG_FIT, "Top", Decimal("90.00"), Decimal("100.00"), ""),
                TierThreshold(MatchTier.GOOD_FIT, "Good", Decimal("70.00"), Decimal("89.99"), ""),
                TierThreshold(MatchTier.PARTIAL_FIT, "Part", Decimal("50.00"), Decimal("69.99"), ""),
                TierThreshold(MatchTier.LOW_FIT, "Low", Decimal("0.00"), Decimal("49.99"), ""),
            ),
        )
        self.assertEqual(classify_match_tier(Decimal("85.00"), custom_tiers), MatchTier.GOOD_FIT)
        self.assertEqual(classify_match_tier(Decimal("90.00"), custom_tiers), MatchTier.STRONG_FIT)

    def test_confidence_band_boundaries(self) -> None:
        boundary_cases = [
            (Decimal("1.000"), ConfidenceBand.HIGH),
            (Decimal("0.850"), ConfidenceBand.HIGH),
            (Decimal("0.849"), ConfidenceBand.MEDIUM),
            (Decimal("0.700"), ConfidenceBand.MEDIUM),
            (Decimal("0.699"), ConfidenceBand.LOW),
            (Decimal("0.000"), ConfidenceBand.LOW),
        ]
        for conf, expected in boundary_cases:
            self.assertEqual(
                classify_confidence_band(conf), expected, f"Band mismatch at {conf}"
            )

        for invalid in (Decimal("-0.001"), Decimal("1.001")):
            with self.assertRaises(ValueError):
                classify_confidence_band(invalid)

    def test_versioned_tiebreak_all_5_precedence_levels(self) -> None:
        # Level 1: composite_compatibility_score desc
        c_score_hi = TiebreakMetrics("app-b", Decimal("80.00"), 1, Decimal("50.00"), Decimal("0.5000"))
        c_score_lo = TiebreakMetrics("app-a", Decimal("79.99"), 4, Decimal("99.00"), Decimal("0.9999"))
        ordered = sort_by_tiebreak([c_score_lo, c_score_hi], lambda x: x)
        self.assertEqual([x.application_id for x in ordered], ["app-b", "app-a"])

        # Level 2: mandatory_met_count desc (tied composite)
        c_mand_hi = TiebreakMetrics("app-b", Decimal("77.50"), 4, Decimal("60.00"), Decimal("0.5000"))
        c_mand_lo = TiebreakMetrics("app-a", Decimal("77.50"), 3, Decimal("95.00"), Decimal("0.9900"))
        ordered = sort_by_tiebreak([c_mand_lo, c_mand_hi], lambda x: x)
        self.assertEqual([x.application_id for x in ordered], ["app-b", "app-a"])

        # Level 3: readiness_index_score desc (tied composite & mandatory)
        c_ready_hi = TiebreakMetrics("app-b", Decimal("77.50"), 3, Decimal("84.00"), Decimal("0.5000"))
        c_ready_lo = TiebreakMetrics("app-a", Decimal("77.50"), 3, Decimal("76.00"), Decimal("0.9900"))
        ordered = sort_by_tiebreak([c_ready_lo, c_ready_hi], lambda x: x)
        self.assertEqual([x.application_id for x in ordered], ["app-b", "app-a"])

        # Level 4: rerank_score desc (tied composite, mandatory, readiness)
        c_rr_hi = TiebreakMetrics("app-b", Decimal("77.50"), 3, Decimal("80.00"), Decimal("0.8800"))
        c_rr_lo = TiebreakMetrics("app-a", Decimal("77.50"), 3, Decimal("80.00"), Decimal("0.8200"))
        c_rr_none = TiebreakMetrics("app-0", Decimal("77.50"), 3, Decimal("80.00"), None)
        ordered = sort_by_tiebreak([c_rr_none, c_rr_lo, c_rr_hi], lambda x: x)
        self.assertEqual([x.application_id for x in ordered], ["app-b", "app-a", "app-0"])

        # Level 5: application_id asc (all numeric fields identical)
        c_id_a = TiebreakMetrics("app-001", Decimal("77.50"), 3, Decimal("80.00"), Decimal("0.8500"))
        c_id_b = TiebreakMetrics("app-002", Decimal("77.50"), 3, Decimal("80.00"), Decimal("0.8500"))
        ordered = sort_by_tiebreak([c_id_b, c_id_a], lambda x: x)
        self.assertEqual([x.application_id for x in ordered], ["app-001", "app-002"])

        keys = build_tiebreak_keys(c_id_a)
        self.assertEqual(
            keys, [Decimal("77.50"), 3, Decimal("80.00"), Decimal("0.8500"), "app-001"]
        )


class TestPhase2DeterministicRankingCore(unittest.TestCase):
    """End-to-end tests for `core/ranker.py`, `core/reranker.py`, and `engine.py`."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        cls.bundle = MockAdapterBundle.from_default_fixtures(seed=DEFAULT_SEED)
        cls.acme_policy = cls.dataset.tenant_policies["tenant-acme-001"]
        cls.medcore_policy = cls.dataset.tenant_policies["tenant-medcore-002"]

        cls.bi_matches = [r.semantic_match for r in cls.dataset.by_job_id["job-bi-001"]]
        cls.bi_gaps = [r.skill_gap for r in cls.dataset.by_job_id["job-bi-001"]]

        cls.be_matches = [r.semantic_match for r in cls.dataset.by_job_id["job-be-002"]]
        cls.be_gaps = [r.skill_gap for r in cls.dataset.by_job_id["job-be-002"]]

        cls.hc_matches = [r.semantic_match for r in cls.dataset.by_job_id["job-hc-003"]]
        cls.hc_gaps = [r.skill_gap for r in cls.dataset.by_job_id["job-hc-003"]]

    def test_50_run_shuffled_determinism_byte_for_byte_identical(self) -> None:
        baseline_lb, baseline_rr = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        self.assertTrue(baseline_rr)
        baseline_json = baseline_lb.model_dump_json()

        for seed in range(50):
            rng = random.Random(10_000 + seed)
            shuffled_matches = list(self.bi_matches)
            shuffled_gaps = list(self.bi_gaps)
            rng.shuffle(shuffled_matches)
            rng.shuffle(shuffled_gaps)

            lb, rr = rank_candidates(
                tenant_id="tenant-acme-001",
                job_id="job-bi-001",
                requirement_version=1,
                match_results=shuffled_matches,
                skill_gap_reports=shuffled_gaps,
                tenant_policy=self.acme_policy,
                computed_at=_FIXED_TS,
            )
            self.assertEqual(rr, baseline_rr)
            self.assertEqual(
                lb.model_dump_json(),
                baseline_json,
                f"Non-deterministic output detected on shuffle seed {seed}",
            )

    def test_candidate_c1042_reference_uncapped_and_zero_alpha_exact_84_60(self) -> None:
        lb, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
            candidate_labels={"app-c-1042": "Candidate #C-1042"},
        )
        c1042 = next(c for c in lb.ranked_candidates if c.application_id == "app-c-1042")
        # Upstream (DEV-07 / blind policy) labels take precedence over derived labels.
        self.assertEqual(c1042.candidate_label, "Candidate #C-1042")
        self.assertEqual(c1042.rank_components_json.semantic_composite_score, Decimal("84.60"))
        self.assertEqual(c1042.critical_cnt, 0)
        self.assertFalse(c1042.rank_components_json.penalty_cap_applied)
        self.assertIsNone(c1042.rank_components_json.penalty_cap_value)
        self.assertEqual(c1042.match_tier, MatchTier.STRONG_FIT)
        self.assertFalse(c1042.low_confidence_alert_flag)
        self.assertEqual(c1042.confidence_band, ConfidenceBand.HIGH)

        # With reranker disabled / alpha=0.0, composite_compatibility_score == exact 84.60
        base_policy = load_scoring_policy()
        zero_alpha_policy = ScoringPolicyConfig(
            scoring_policy_version=base_policy.scoring_policy_version,
            schema_version=base_policy.schema_version,
            default_pillar_weights=base_policy.default_pillar_weights,
            mandatory_gap_penalty=base_policy.mandatory_gap_penalty,
            reranker=RerankerConfig(
                enabled=False,
                model_name=base_policy.reranker.model_name,
                fallback_model_name=base_policy.reranker.fallback_model_name,
                top_k=base_policy.reranker.top_k,
                alpha=Decimal("0.00"),
            ),
            tiebreak_version=base_policy.tiebreak_version,
            tiebreak_order=base_policy.tiebreak_order,
            safeguards=base_policy.safeguards,
        )
        lb_no_rr, rr_applied = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            scoring_policy=zero_alpha_policy,
            computed_at=_FIXED_TS,
        )
        self.assertFalse(rr_applied)
        c1042_no_rr = next(
            c for c in lb_no_rr.ranked_candidates if c.application_id == "app-c-1042"
        )
        self.assertEqual(c1042_no_rr.composite_compatibility_score, Decimal("84.60"))
        self.assertIsNone(c1042_no_rr.rank_components_json.rerank_score)

    def test_configurable_mandatory_gap_penalty_cap_and_rerank_ceiling(self) -> None:
        # Default policy: cap enabled at 69.00 -> app-bi-008 capped <= 69.00 GOOD_FIT even with max reranker
        max_scorer = _ConstantFakeScorer(Decimal("1.0000"))
        lb_capped, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            scorer=max_scorer,
            computed_at=_FIXED_TS,
        )
        mmc = next(c for c in lb_capped.ranked_candidates if c.application_id == "app-bi-008")
        self.assertEqual(mmc.rank_components_json.semantic_composite_score, Decimal("84.10"))
        self.assertGreater(mmc.critical_cnt, 0)
        self.assertTrue(mmc.rank_components_json.penalty_cap_applied)
        self.assertEqual(mmc.rank_components_json.penalty_cap_value, Decimal("69.00"))
        self.assertLessEqual(mmc.composite_compatibility_score, Decimal("69.00"))
        self.assertEqual(mmc.match_tier, MatchTier.GOOD_FIT)

        # Disabled cap: app-bi-008 remains STRONG_FIT and un-capped
        uncapped_policy = self.acme_policy.model_copy(
            update={"mandatory_penalty_cap_enabled": False}
        )
        lb_uncapped, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=uncapped_policy,
            computed_at=_FIXED_TS,
        )
        mmc_uncapped = next(
            c for c in lb_uncapped.ranked_candidates if c.application_id == "app-bi-008"
        )
        self.assertFalse(mmc_uncapped.rank_components_json.penalty_cap_applied)
        self.assertIsNone(mmc_uncapped.rank_components_json.penalty_cap_value)
        self.assertEqual(mmc_uncapped.match_tier, MatchTier.STRONG_FIT)

        # Custom cap 62.50 -> PARTIAL_FIT <= 62.50
        custom_cap_policy = self.acme_policy.model_copy(
            update={"mandatory_penalty_cap_score": Decimal("62.50")}
        )
        lb_custom, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=custom_cap_policy,
            scorer=max_scorer,
            computed_at=_FIXED_TS,
        )
        mmc_custom = next(
            c for c in lb_custom.ranked_candidates if c.application_id == "app-bi-008"
        )
        self.assertTrue(mmc_custom.rank_components_json.penalty_cap_applied)
        self.assertEqual(mmc_custom.rank_components_json.penalty_cap_value, Decimal("62.50"))
        self.assertLessEqual(mmc_custom.composite_compatibility_score, Decimal("62.50"))
        self.assertEqual(mmc_custom.match_tier, MatchTier.PARTIAL_FIT)

    def test_missing_evidence_safeguard_protects_sparse_and_ocr_noise_cvs(self) -> None:
        # Even with a zero-score reranker, sparse_cv & ocr_noise NEVER drop below semantic_composite_score
        min_scorer = _ConstantFakeScorer(Decimal("0.0000"))
        lb, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            scorer=min_scorer,
            computed_at=_FIXED_TS,
        )
        sparse_id = self.dataset.scenario_index["sparse_cv"]
        ocr_id = self.dataset.scenario_index["ocr_noise"]

        for app_id in (sparse_id, ocr_id):
            cand = next(c for c in lb.ranked_candidates if c.application_id == app_id)
            self.assertFalse(cand.rank_components_json.penalty_cap_applied)
            self.assertTrue(cand.low_confidence_alert_flag)
            self.assertEqual(cand.confidence_band, ConfidenceBand.LOW)
            self.assertGreaterEqual(
                cand.composite_compatibility_score,
                cand.rank_components_json.semantic_composite_score,
            )

        # Synthetic low-confidence candidate WITH critical_cnt > 0 is ALSO exempt when apply_on_missing_evidence=False
        mmc_rec = self.dataset.get_scenario("mandatory_missing_cap")
        low_conf_match = mmc_rec.semantic_match.model_copy(
            update={"confidence_score": Decimal("0.550")}
        )
        lb_low, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=[low_conf_match],
            skill_gap_reports=[mmc_rec.skill_gap],
            tenant_policy=self.acme_policy,
            scorer=min_scorer,
            computed_at=_FIXED_TS,
        )
        protected = lb_low.ranked_candidates[0]
        self.assertFalse(protected.rank_components_json.penalty_cap_applied)
        self.assertTrue(protected.low_confidence_alert_flag)
        self.assertGreaterEqual(protected.composite_compatibility_score, Decimal("84.10"))

    def test_topk_reranker_slice_lazy_loading_fallback_and_custom_scorer(self) -> None:
        # LazyCrossEncoderScorer must NOT load sentence_transformers at import/init time
        lazy = LazyCrossEncoderScorer()
        self.assertIsInstance(lazy, CrossEncoderScorer)
        self.assertFalse(lazy.is_loaded)
        self.assertEqual(lazy.model_version, DeterministicCrossEncoderScorer.MODEL_VERSION)

        # top_k_override=5 on 30 candidates -> exactly 5 reranked, 25 untouched with rerank_score=None
        custom_scorer = _ConstantFakeScorer(Decimal("0.9000"), version="custom-test-scorer-v2")
        engine = CandidateRankingEngine(scorer=custom_scorer)
        lb, reranker_applied = engine.rank_job(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            top_k_override=5,
            computed_at=_FIXED_TS,
        )
        self.assertTrue(reranker_applied)
        self.assertEqual(lb.reranker_version, "custom-test-scorer-v2")
        self.assertEqual(len(custom_scorer.called_ids), 5)

        reranked = [
            c for c in lb.ranked_candidates if c.rank_components_json.rerank_score is not None
        ]
        untouched = [
            c for c in lb.ranked_candidates if c.rank_components_json.rerank_score is None
        ]
        self.assertEqual(len(reranked), 5)
        self.assertEqual(len(untouched), 25)
        for c in untouched:
            self.assertEqual(
                c.composite_compatibility_score,
                c.rank_components_json.semantic_composite_score
                if not c.rank_components_json.penalty_cap_applied
                else c.rank_components_json.penalty_cap_value,
            )

        # Phase 3 live evaluate_candidate returns grounded COMPLETED evaluation
        c1042 = self.dataset.get_scenario("c_1042")
        ev_live, fb_live, _ = engine.evaluate_candidate(
            EvaluationGenerateRequest(
                tenant_id=c1042.tenant_id,
                application_id=c1042.application_id,
                job_id=c1042.job_id,
                match_result=c1042.semantic_match,
                skill_gap_report=c1042.skill_gap,
                parsed_cv=c1042.parsed_cv,
                tenant_policy=self.acme_policy,
            )
        )
        self.assertFalse(fb_live)
        self.assertEqual(ev_live.composite_compatibility_score, Decimal("84.60"))
        self.assertEqual(len(ev_live.dimension_scores_json), 6)

    def test_fixture_tie_pair_and_counterfactual_twin_fairness_invariance(self) -> None:
        # tie_pair_a ranks strictly ahead of tie_pair_b in job-bi-001
        lb_bi, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        tie_a = next(
            c
            for c in lb_bi.ranked_candidates
            if c.application_id == self.dataset.scenario_index["tie_pair_a"]
        )
        tie_b = next(
            c
            for c in lb_bi.ranked_candidates
            if c.application_id == self.dataset.scenario_index["tie_pair_b"]
        )
        self.assertLess(tie_a.rank_position, tie_b.rank_position)
        for cand in lb_bi.ranked_candidates:
            self.assertEqual(cand.rank_components_json.tiebreak_version, "1.0.0")
            self.assertEqual(len(cand.rank_components_json.tiebreak_keys), 5)

        # Counterfactual twins (twin_a vs twin_b) in job-be-002: exact 0.00 score delta & 0.0000 rerank delta
        lb_be, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-be-002",
            requirement_version=2,
            match_results=self.be_matches,
            skill_gap_reports=self.be_gaps,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        twin_a = next(
            c
            for c in lb_be.ranked_candidates
            if c.application_id == self.dataset.scenario_index["twin_a"]
        )
        twin_b = next(
            c
            for c in lb_be.ranked_candidates
            if c.application_id == self.dataset.scenario_index["twin_b"]
        )
        self.assertEqual(
            abs(twin_a.composite_compatibility_score - twin_b.composite_compatibility_score),
            Decimal("0.00"),
        )
        self.assertIsNotNone(twin_a.rank_components_json.rerank_score)
        self.assertIsNotNone(twin_b.rank_components_json.rerank_score)
        self.assertEqual(
            abs(
                twin_a.rank_components_json.rerank_score
                - twin_b.rank_components_json.rerank_score
            ),
            Decimal("0.0000"),
        )

    def test_strict_isolation_weights_validation_empty_list_and_comparative_deltas(self) -> None:
        # Cross-tenant SemanticMatchResult -> RankingIsolationError
        with self.assertRaises(RankingIsolationError):
            rank_candidates(
                tenant_id="tenant-acme-001",
                job_id="job-bi-001",
                requirement_version=1,
                match_results=[self.hc_matches[0]],
                skill_gap_reports=[],
                tenant_policy=self.acme_policy,
            )

        # Cross-tenant SkillGapReport -> RankingIsolationError
        with self.assertRaises(RankingIsolationError):
            rank_candidates(
                tenant_id="tenant-acme-001",
                job_id="job-bi-001",
                requirement_version=1,
                match_results=[self.bi_matches[0]],
                skill_gap_reports=[self.hc_gaps[0]],
                tenant_policy=self.acme_policy,
            )

        # Wrong job_id record -> RankingIsolationError
        with self.assertRaises(RankingIsolationError):
            rank_candidates(
                tenant_id="tenant-acme-001",
                job_id="job-bi-001",
                requirement_version=1,
                match_results=[self.be_matches[0]],
                skill_gap_reports=[],
                tenant_policy=self.acme_policy,
            )

        # Invalid weights (bypass Pydantic via model_construct) -> InvalidWeightsError
        bad_weights = AppliedWeights.model_construct(
            skills=60, experience=30, domain=20, education=10
        )
        with self.assertRaises(InvalidWeightsError):
            validate_applied_weights(bad_weights)

        neg_weights = AppliedWeights.model_construct(
            skills=-10, experience=60, domain=30, education=20
        )
        with self.assertRaises(InvalidWeightsError):
            validate_applied_weights(neg_weights)

        # Strict skill gap check
        with self.assertRaises(MissingSkillGapError):
            rank_candidates(
                tenant_id="tenant-acme-001",
                job_id="job-bi-001",
                requirement_version=1,
                match_results=[self.bi_matches[0]],
                skill_gap_reports=[],
                tenant_policy=self.acme_policy,
                strict_skill_gap=True,
            )

        # Empty candidate list -> valid empty leaderboard
        empty_lb, empty_rr = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=[],
            skill_gap_reports=[],
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        self.assertEqual(empty_lb.total_candidates, 0)
        self.assertEqual(empty_lb.ranked_candidates, [])
        self.assertFalse(empty_rr)

        # DEV-19 Comparative delta attributes invariants
        lb, _ = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=self.bi_matches,
            skill_gap_reports=self.bi_gaps,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        scores = [c.composite_compatibility_score for c in lb.ranked_candidates]
        expected_median = compute_median_decimal(scores)
        top_score = scores[0]

        self.assertEqual(
            lb.ranked_candidates[0].comparative_delta_attributes.score_vs_top_candidate,
            Decimal("0.00"),
        )
        self.assertEqual(
            lb.ranked_candidates[0].comparative_delta_attributes.rank_percentile,
            Decimal("100.00"),
        )
        for cand in lb.ranked_candidates:
            delta = cand.comparative_delta_attributes
            self.assertIsNotNone(delta.rank_percentile)
            assert delta.rank_percentile is not None
            self.assertGreaterEqual(delta.rank_percentile, Decimal("0.00"))
            self.assertLessEqual(delta.rank_percentile, Decimal("100.00"))
            self.assertLessEqual(delta.score_vs_top_candidate, Decimal("0.00"))
            self.assertEqual(
                delta.score_vs_top_candidate,
                cand.composite_compatibility_score - top_score,
            )
            self.assertEqual(
                delta.score_vs_job_median,
                cand.composite_compatibility_score - expected_median,
            )

    def test_nfr_perf_003_2000_candidates_ranks_under_1_second(self) -> None:
        # Replicate 30 real fixture candidates up to 2,000 unique application IDs
        matches_2000: list[SemanticMatchResult] = []
        gaps_2000: list[SkillGapReport] = []
        for idx in range(2000):
            src_m = self.bi_matches[idx % len(self.bi_matches)]
            src_g = self.bi_gaps[idx % len(self.bi_gaps)]
            app_id = f"app-perf-{idx:04d}"
            matches_2000.append(
                src_m.model_copy(
                    update={"application_id": app_id, "match_id": f"match-perf-{idx:04d}"}
                )
            )
            gaps_2000.append(
                src_g.model_copy(
                    update={"application_id": app_id, "gap_report_id": f"gap-perf-{idx:04d}"}
                )
            )

        started = time.perf_counter()
        lb, rr_applied = rank_candidates(
            tenant_id="tenant-acme-001",
            job_id="job-bi-001",
            requirement_version=1,
            match_results=matches_2000,
            skill_gap_reports=gaps_2000,
            tenant_policy=self.acme_policy,
            computed_at=_FIXED_TS,
        )
        elapsed = time.perf_counter() - started
        self.assertEqual(lb.total_candidates, 2000)
        self.assertEqual(len(lb.ranked_candidates), 2000)
        self.assertTrue(rr_applied)
        self.assertLess(
            elapsed,
            1.0,
            f"NFR-PERF-003 breach: 2,000 candidates took {elapsed:.3f}s (target <= 1.0s)",
        )


class TestPhase2LiveFastAPIAndService(unittest.TestCase):
    """Live FastAPI `POST /internal/v1/jobs/{job_id}/rank` & `RankingService` tests."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        cls.bundle = MockAdapterBundle.from_default_fixtures(seed=DEFAULT_SEED)
        cls.service = RankingService()
        cls.service_jwt = mint_service_jwt(
            sub="recruitiq-express-api",
            iss="recruitiq-backend",
            aud=EXPECTED_AI_SERVICE_AUDIENCE,
        )

    def test_ranking_service_rank_job_from_adapters_all_3_jobs(self) -> None:
        for tenant_id, job_id, expected_blind in (
            ("tenant-acme-001", "job-bi-001", False),
            ("tenant-acme-001", "job-be-002", False),
            ("tenant-medcore-002", "job-hc-003", True),
        ):
            resp = self.service.rank_job_from_adapters(tenant_id, job_id, self.bundle)
            self.assertEqual(resp.leaderboard.tenant_id, tenant_id)
            self.assertEqual(resp.leaderboard.job_id, job_id)
            self.assertEqual(resp.leaderboard.total_candidates, 30)
            self.assertEqual(len(resp.leaderboard.ranked_candidates), 30)
            self.assertEqual(resp.leaderboard.blind_mode_applied, expected_blind)
            self.assertTrue(resp.reranker_applied)
            self.assertGreaterEqual(resp.processing_ms, 0)

        with self.assertRaises(RankingValidationError):
            self.service.rank_job_from_adapters("unknown-tenant", "job-bi-001", self.bundle)

    def test_live_fastapi_rank_endpoint_200_400_401_and_blind_zero_pii(self) -> None:
        acme_policy = self.dataset.tenant_policies["tenant-acme-001"]
        medcore_policy = self.dataset.tenant_policies["tenant-medcore-002"]

        bi_payload = RankJobRequest(
            tenant_id="tenant-acme-001",
            requirement_version=1,
            match_results=[r.semantic_match for r in self.dataset.by_job_id["job-bi-001"]],
            skill_gap_reports=[r.skill_gap for r in self.dataset.by_job_id["job-bi-001"]],
            tenant_policy=acme_policy,
            correlation_id="corr-phase2-bi",
        ).model_dump(mode="json")

        # 1. Unauthenticated -> 401 SRS envelope
        unauth_status, unauth_body = _invoke_fastapi(
            "POST", "/internal/v1/jobs/job-bi-001/rank", json_body=bi_payload
        )
        self.assertEqual(unauth_status, 401)
        self.assertEqual(unauth_body["error"]["code"], "SERVICE_AUTH_MISSING")

        # 2. Human user JWT -> 401 SRS envelope
        human_jwt = mint_service_jwt(
            sub="user-hr-1",
            iss="recruitiq-backend",
            aud=EXPECTED_AI_SERVICE_AUDIENCE,
            token_type="access",
        )
        human_status, human_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-bi-001/rank",
            json_body=bi_payload,
            extra_headers={"Authorization": f"Bearer {human_jwt}"},
        )
        self.assertEqual(human_status, 401)
        self.assertEqual(human_body["error"]["code"], "SERVICE_AUTH_INVALID_TOKEN_TYPE")

        # 3. Valid ServiceJWT -> 200 OK RankJobResponse for job-bi-001
        auth_headers = {"Authorization": f"Bearer {self.service_jwt}"}
        ok_status, ok_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-bi-001/rank",
            json_body=bi_payload,
            extra_headers=auth_headers,
        )
        self.assertEqual(ok_status, 200)
        parsed = RankJobResponse.model_validate(ok_body)
        self.assertEqual(parsed.leaderboard.total_candidates, 30)
        self.assertTrue(parsed.reranker_applied)
        c1042 = next(
            c for c in parsed.leaderboard.ranked_candidates if c.application_id == "app-c-1042"
        )
        self.assertEqual(c1042.match_tier, MatchTier.STRONG_FIT)
        self.assertFalse(c1042.rank_components_json.penalty_cap_applied)

        # 4. Blind job-hc-003 -> 200 OK, blind_mode_applied=True, ZERO candidate name PII in labels
        hc_recs = self.dataset.by_job_id["job-hc-003"]
        hc_payload = RankJobRequest(
            tenant_id="tenant-medcore-002",
            requirement_version=1,
            match_results=[r.semantic_match for r in hc_recs],
            skill_gap_reports=[r.skill_gap for r in hc_recs],
            tenant_policy=medcore_policy,
            correlation_id="corr-phase2-hc",
        ).model_dump(mode="json")
        hc_status, hc_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-hc-003/rank",
            json_body=hc_payload,
            extra_headers=auth_headers,
        )
        self.assertEqual(hc_status, 200)
        hc_parsed = RankJobResponse.model_validate(hc_body)
        self.assertTrue(hc_parsed.leaderboard.blind_mode_applied)
        hc_blob = json.dumps(hc_body).lower()
        for rec in hc_recs:
            if rec.parsed_cv.candidate_name:
                self.assertNotIn(rec.parsed_cv.candidate_name.lower(), hc_blob)

        # 5. Wrong job_id path vs payload -> 400 RANKING_ISOLATION_ERROR
        wrong_job_status, wrong_job_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-be-002/rank",
            json_body=bi_payload,
            extra_headers=auth_headers,
        )
        self.assertEqual(wrong_job_status, 400)
        self.assertEqual(wrong_job_body["error"]["code"], "RANKING_ISOLATION_ERROR")
        self.assertEqual(wrong_job_body["error"]["referenceId"], "corr-phase2-bi")

        # 6. ranking_enabled=False -> 400 RANKING_VALIDATION_ERROR
        disabled_registry = acme_policy.model_registry.model_copy(  # type: ignore[union-attr]
            update={"ranking_enabled": False}
        )
        disabled_policy = acme_policy.model_copy(update={"model_registry": disabled_registry})
        disabled_payload = RankJobRequest(
            tenant_id="tenant-acme-001",
            requirement_version=1,
            match_results=[self.dataset.by_job_id["job-bi-001"][0].semantic_match],
            skill_gap_reports=[self.dataset.by_job_id["job-bi-001"][0].skill_gap],
            tenant_policy=disabled_policy,
            correlation_id="corr-phase2-disabled",
        ).model_dump(mode="json")
        disabled_status, disabled_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-bi-001/rank",
            json_body=disabled_payload,
            extra_headers=auth_headers,
        )
        self.assertEqual(disabled_status, 400)
        self.assertEqual(disabled_body["error"]["code"], "RANKING_VALIDATION_ERROR")
        self.assertEqual(disabled_body["error"]["referenceId"], "corr-phase2-disabled")


class TestPhase2RegressionHardening(unittest.TestCase):
    """Regression tests for defects found in independent Phase 2 review."""

    @classmethod
    def setUpClass(cls) -> None:
        bundle = MockAdapterBundle.from_default_fixtures()
        cls.tenant, cls.job = "tenant-acme-001", "job-bi-001"
        cls.policy = bundle.policy_registry.get_tenant_policy(cls.tenant)
        cls.matches = bundle.semantic_match.list_matches_for_job(cls.tenant, cls.job)
        cls.gaps = bundle.skill_gap.list_gap_reports_for_job(cls.tenant, cls.job)

    def _rank(self, matches: Sequence[Any], gaps: Sequence[Any], **kwargs: Any) -> Any:
        return rank_candidates(
            self.tenant, self.job, 1, matches, gaps, self.policy,
            computed_at=_FIXED_TS, **kwargs,
        )[0]

    def test_blind_labels_unique_at_nfr_scale_and_order_independent(self) -> None:
        ids = [f"app-{i:05d}" for i in range(2000)]
        labels = assign_unique_candidate_labels(ids)
        self.assertEqual(len(set(labels.values())), 2000, "blind labels must never collide")
        self.assertEqual(labels, assign_unique_candidate_labels(list(reversed(ids))))
        for app_id, label in labels.items():
            self.assertTrue(label.startswith("Candidate #A-"))
            self.assertNotIn(app_id, label)

    def test_forced_digest_collision_is_resolved_deterministically(self) -> None:
        ids = ["app-x", "app-y"]
        forced = {"app-x": derive_blind_candidate_label("app-y")}
        labels = assign_unique_candidate_labels(ids, forced)
        self.assertEqual(labels["app-x"], forced["app-x"])
        self.assertNotEqual(labels["app-y"], labels["app-x"])

    def test_duplicate_upstream_labels_rejected(self) -> None:
        with self.assertRaises(RankingIsolationError):
            assign_unique_candidate_labels(["a", "b"], {"a": "Candidate #X", "b": "Candidate #X"})

    def test_leaderboard_labels_unique_without_hardcoded_reference_label(self) -> None:
        lb = self._rank(self.matches, self.gaps)
        labels = [c.candidate_label for c in lb.ranked_candidates]
        self.assertEqual(len(labels), len(set(labels)))
        c1042 = next(c for c in lb.ranked_candidates if c.application_id == "app-c-1042")
        self.assertEqual(c1042.candidate_label, derive_blind_candidate_label("app-c-1042"))

    def test_stale_requirement_version_marked_outdated_benchmark(self) -> None:
        stale_match = self.matches[0].model_copy(update={"requirement_version": 99})
        lb = self._rank([stale_match, *self.matches[1:]], self.gaps)
        stale = next(c for c in lb.ranked_candidates if c.application_id == stale_match.application_id)
        self.assertEqual(stale.status.value, "OUTDATED_BENCHMARK")
        baseline = {c.application_id: c.status for c in self._rank(self.matches, self.gaps).ranked_candidates}
        for cand in lb.ranked_candidates:
            if cand.application_id != stale_match.application_id:
                self.assertEqual(cand.status, baseline[cand.application_id])

    def test_stale_skill_gap_version_marked_outdated_benchmark(self) -> None:
        target = self.gaps[0]
        stale_gap = target.model_copy(update={"requirement_version": 99})
        lb = self._rank(self.matches, [stale_gap, *self.gaps[1:]])
        cand = next(c for c in lb.ranked_candidates if c.application_id == target.application_id)
        self.assertEqual(cand.status.value, "OUTDATED_BENCHMARK")

    def test_duplicate_skill_gap_report_rejected(self) -> None:
        dup = self.gaps[0].model_copy(update={"gap_report_id": "gap-dup-1"})
        with self.assertRaises(RankingIsolationError):
            self._rank(self.matches, [*self.gaps, dup])


if __name__ == "__main__":
    unittest.main()
