"""DEV-16 Backend Phase 1 — Comprehensive Python Unit & Contract Verification Suite.

Uses `unittest.TestCase` so the entire suite runs cleanly under both:
- `python -m unittest discover -s tests/unit -v`
- `pytest`

Covers:
1. All 90 generated synthetic candidates (3 jobs x 30 candidates) across all 7 schemas.
2. Exact SRS §11.4 & §13.4 math for Candidate #C-1042.
3. All 15 mandatory edge-case scenarios including blind-mode zero-PII & twin 0.00 delta.
4. All 5 upstream mock adapters + MockCVSnapshotAdapter + FakeLLMAdapter + cross-tenant isolation.
5. All 5 YAML config files aligned with authoritative Pydantic enums.
6. FastAPI `app.openapi()` parity with `docs/api/dev16-ai-openapi.json`, `GET /health`,
   and Phase-1 501 stub route contracts.
"""

from __future__ import annotations

import asyncio
from decimal import Decimal
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest
from typing import Any

from pydantic import ValidationError
import yaml

# Ensure `ai-service` root is importable regardless of test runner invocation cwd.
_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
_BACKEND_ROOT = _AI_SERVICE_ROOT.parent
if str(_AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_AI_SERVICE_ROOT))

from app.main import app  # noqa: E402
from app.modules.candidate_ranking.auth import (  # noqa: E402
    EXPECTED_AI_SERVICE_AUDIENCE,
    ServiceAuthConfigurationError,
    mint_service_jwt,
    resolve_service_jwt_secret,
)
from app.modules.candidate_ranking.adapters.mock import (  # noqa: E402
    AdapterMode,
    FakeLLMAdapter,
    MockAdapterBundle,
    MockCVSnapshotAdapter,
    MockPanelScorecardAdapter,
    MockPipelineStageAdapter,
    MockPolicyRegistryAdapter,
    MockSemanticMatchAdapter,
    MockSkillGapAdapter,
    build_adapter_bundle,
    get_eval_adapter_mode,
)
from app.modules.candidate_ranking.ports import (  # noqa: E402
    CVSnapshotSource,
    EvaluationLLMError,
    EvaluationLLMPort,
    EvaluationLLMSchemaError,
    EvaluationLLMTimeoutError,
    PanelScorecardSource,
    PipelineStageSource,
    PolicyRegistryPort,
    SemanticMatchSource,
    SkillGapSource,
)
from app.modules.candidate_ranking.schemas import (  # noqa: E402
    ActorRole,
    ApplicationStageContext,
    AppliedWeights,
    CandidateEvaluation,
    ConfidenceBand,
    DimensionKey,
    EvaluationCompletedEvent,
    EvaluationGenerateRequest,
    EvaluationLowConfidenceEvent,
    EvaluationOverriddenEvent,
    EvaluationStatus,
    MatchTier,
    OverrideRating,
    OverrideRequest,
    PanelScorecardSummary,
    ParsedCVSummary,
    QuestionPatchRequest,
    QuestionStatus,
    RankJobRequest,
    ReadinessTier,
    ReasonCode,
    ScoreScale,
    SemanticMatchResult,
    SkillGapCompletedEvent,
    SkillGapReport,
    TenantPolicyConfig,
)
from tests.fixtures.dataset import (  # noqa: E402
    clear_fixture_cache,
    export_fixtures_json,
    get_fixture_dataset,
)
from tests.fixtures.generator import (  # noqa: E402
    DEFAULT_SEED,
    classify_tier,
    compute_exact_composite,
    generate_fixture_dataset,
)

_CONFIG_DIR = _AI_SERVICE_ROOT / "app" / "modules" / "candidate_ranking" / "config"
_AI_OPENAPI_PATH = _BACKEND_ROOT / "docs" / "api" / "dev16-ai-openapi.json"


def _strip_decimal_regex_patterns(schema_obj: Any) -> Any:
    """Normalize Pydantic 2.12 vs 2.14 input-schema Decimal string regex differences."""
    if isinstance(schema_obj, list):
        return [_strip_decimal_regex_patterns(item) for item in schema_obj]
    if isinstance(schema_obj, dict):
        cleaned: dict[str, Any] = {}
        for key, value in schema_obj.items():
            if (
                key == "pattern"
                and isinstance(value, str)
                and value.startswith("^(?!^[-+.]*$)")
            ):
                continue
            cleaned[key] = _strip_decimal_regex_patterns(value)
        return cleaned
    return schema_obj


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
        payload = json.loads(b"".join(chunks).decode("utf-8"))
        return status_code, payload


class TestFixturesAndSchemas90Candidates(unittest.TestCase):
    """Validate all 90 generated candidates, wire serialization, and SRS math."""

    @classmethod
    def setUpClass(cls) -> None:
        clear_fixture_cache()
        cls.dataset = get_fixture_dataset(seed=DEFAULT_SEED)

    def test_dataset_dimensions_and_determinism(self) -> None:
        self.assertEqual(len(self.dataset.jobs), 3)
        self.assertEqual(len(self.dataset.candidates), 90)
        self.assertEqual(
            set(self.dataset.jobs.keys()),
            {"job-bi-001", "job-be-002", "job-hc-003"},
        )
        for job_id in ("job-bi-001", "job-be-002", "job-hc-003"):
            self.assertEqual(len(self.dataset.by_job_id[job_id]), 30)

        # Determinism: fresh generation with same seed produces identical JSON
        second = generate_fixture_dataset(seed=DEFAULT_SEED)
        self.assertEqual(len(second.candidates), 90)
        for a, b in zip(self.dataset.candidates, second.candidates):
            self.assertEqual(
                a.semantic_match.model_dump(mode="json"),
                b.semantic_match.model_dump(mode="json"),
            )
            self.assertEqual(
                a.reference_evaluation.model_dump(mode="json"),
                b.reference_evaluation.model_dump(mode="json"),
            )

    def test_all_90_candidates_validate_and_serialize_decimals_as_json_numbers(self) -> None:
        panel_present_count = 0
        panel_absent_count = 0

        for rec in self.dataset.candidates:
            # 1. SemanticMatchResult
            match_json = rec.semantic_match.model_dump(mode="json")
            self.assertIsInstance(match_json["composite_score"], (int, float))
            self.assertIsInstance(match_json["score_skills"], (int, float))
            self.assertIsInstance(match_json["score_exp"], (int, float))
            self.assertIsInstance(match_json["score_domain"], (int, float))
            self.assertIsInstance(match_json["score_edu"], (int, float))
            self.assertIsInstance(match_json["semantic_cosine_score"], (int, float))
            self.assertIsInstance(match_json["confidence_score"], (int, float))
            for ev_item in match_json["evidence_items_json"]:
                if ev_item["similarity_score"] is not None:
                    self.assertIsInstance(ev_item["similarity_score"], (int, float))
            re_match = SemanticMatchResult.model_validate(match_json)
            self.assertEqual(re_match.composite_score, rec.semantic_match.composite_score)

            # Exact weighted Decimal math + MatchTier classification
            expected_composite = compute_exact_composite(
                rec.semantic_match.score_skills,
                rec.semantic_match.score_exp,
                rec.semantic_match.score_domain,
                rec.semantic_match.score_edu,
                rec.semantic_match.applied_weights_json,
            )
            self.assertEqual(
                rec.semantic_match.composite_score,
                expected_composite,
                f"Composite math mismatch on {rec.application_id}",
            )
            self.assertEqual(
                rec.semantic_match.match_tier,
                classify_tier(expected_composite),
                f"Tier mismatch on {rec.application_id}",
            )

            # 2. SkillGapReport
            gap_json = rec.skill_gap.model_dump(mode="json")
            self.assertIsInstance(gap_json["readiness_index_score"], (int, float))
            self.assertIsInstance(gap_json["mandatory_coverage_pct"], (int, float))
            re_gap = SkillGapReport.model_validate(gap_json)
            self.assertEqual(re_gap.gap_report_id, rec.skill_gap.gap_report_id)

            # Verify gap severity counts align with gap_items
            crit = sum(
                1 for item in rec.skill_gap.gap_items if item.severity_tier and item.severity_tier.value == "CRITICAL"
            )
            mod = sum(
                1 for item in rec.skill_gap.gap_items if item.severity_tier and item.severity_tier.value == "MODERATE"
            )
            minor = sum(
                1 for item in rec.skill_gap.gap_items if item.severity_tier and item.severity_tier.value == "MINOR"
            )
            self.assertEqual(
                (rec.skill_gap.critical_cnt, rec.skill_gap.moderate_cnt, rec.skill_gap.minor_cnt),
                (crit, mod, minor),
                f"Gap count mismatch on {rec.application_id}",
            )

            # 3. ParsedCVSummary + 100% verbatim evidence grounding
            cv_json = rec.parsed_cv.model_dump(mode="json")
            self.assertIsInstance(cv_json["parse_completeness"], (int, float))
            self.assertIsInstance(cv_json["ocr_noise_ratio"], (int, float))
            self.assertIsInstance(cv_json["taxonomy_match_coverage"], (int, float))
            self.assertIsInstance(cv_json["total_experience_years"], (int, float))
            ParsedCVSummary.model_validate(cv_json)

            full_cv_text = " ".join(rec.parsed_cv.raw_text_sections.values())
            for item in rec.semantic_match.evidence_items_json:
                self.assertIn(
                    item.verbatim_snippet,
                    full_cv_text,
                    f"Evidence snippet not verbatim in CV for {rec.application_id}",
                )

            # 4. ApplicationStageContext
            stage_json = rec.stage_context.model_dump(mode="json")
            ApplicationStageContext.model_validate(stage_json)

            # 5. PanelScorecardSummary
            if rec.panel_scorecard is not None:
                panel_present_count += 1
                panel_json = rec.panel_scorecard.model_dump(mode="json")
                if panel_json["average_rating"] is not None:
                    self.assertIsInstance(panel_json["average_rating"], (int, float))
                for avg_val in panel_json["dimension_averages"].values():
                    self.assertIsInstance(avg_val, (int, float))
                PanelScorecardSummary.model_validate(panel_json)
            else:
                panel_absent_count += 1

            # 6. CandidateEvaluation
            eval_json = rec.reference_evaluation.model_dump(mode="json")
            self.assertIsInstance(eval_json["composite_compatibility_score"], (int, float))
            self.assertIsInstance(eval_json["evaluation_confidence"], (int, float))
            rc = eval_json["rank_components_json"]
            self.assertIsInstance(rc["semantic_composite_score"], (int, float))
            self.assertIsInstance(rc["mandatory_coverage_ratio"], (int, float))
            self.assertIsInstance(rc["readiness_index_score"], (int, float))
            self.assertIsInstance(rc["rerank_alpha"], (int, float))
            # Tiebreak keys: first 4 entries are numeric scores/counts, last is application_id
            for numeric_key in rc["tiebreak_keys"][:-1]:
                self.assertIsInstance(numeric_key, (int, float))
            for dim in eval_json["dimension_scores_json"]:
                self.assertIsInstance(dim["score"], (int, float))
            cda = eval_json["comparative_delta_attributes"]
            self.assertIsInstance(cda["mandatory_coverage_pct"], (int, float))
            if cda["rank_percentile"] is not None:
                self.assertIsInstance(cda["rank_percentile"], (int, float))
            if cda["score_vs_job_median"] is not None:
                self.assertIsInstance(cda["score_vs_job_median"], (int, float))
            if cda["score_vs_top_candidate"] is not None:
                self.assertIsInstance(cda["score_vs_top_candidate"], (int, float))
            CandidateEvaluation.model_validate(eval_json)

        self.assertGreater(panel_present_count, 0)
        self.assertGreater(panel_absent_count, 0)

        # 7. TenantPolicyConfig
        self.assertGreaterEqual(len(self.dataset.tenant_policies), 3)
        for policy in self.dataset.tenant_policies.values():
            p_json = policy.model_dump(mode="json")
            self.assertIsInstance(p_json["confidence_alert_threshold"], (int, float))
            self.assertIsInstance(p_json["mandatory_penalty_cap_score"], (int, float))
            TenantPolicyConfig.model_validate(p_json)

    def test_candidate_c1042_exact_srs_numbers(self) -> None:
        rec = self.dataset.get_scenario("c_1042")
        match = rec.semantic_match
        gap = rec.skill_gap
        ev = rec.reference_evaluation
        weights = match.applied_weights_json

        self.assertEqual(rec.application_id, "app-c-1042")
        self.assertEqual(weights.skills, 50)
        self.assertEqual(weights.experience, 25)
        self.assertEqual(weights.domain, 15)
        self.assertEqual(weights.education, 10)

        p_skills = match.score_skills * Decimal(weights.skills) / Decimal("100")
        p_exp = match.score_exp * Decimal(weights.experience) / Decimal("100")
        p_domain = match.score_domain * Decimal(weights.domain) / Decimal("100")
        p_edu = match.score_edu * Decimal(weights.education) / Decimal("100")

        self.assertEqual(p_skills, Decimal("45.00"))
        self.assertEqual(p_exp, Decimal("21.50"))
        self.assertEqual(p_domain, Decimal("9.60"))
        self.assertEqual(p_edu, Decimal("8.50"))
        self.assertEqual(p_skills + p_exp + p_domain + p_edu, Decimal("84.60"))

        self.assertEqual(match.composite_score, Decimal("84.60"))
        self.assertEqual(match.match_tier, MatchTier.STRONG_FIT)
        self.assertEqual(match.confidence_score, Decimal("0.920"))
        self.assertEqual(match.semantic_cosine_score, Decimal("0.8850"))
        self.assertEqual(match.mandatory_met_count, 3)
        self.assertEqual(match.mandatory_total_count, 4)

        self.assertEqual(gap.readiness_index_score, Decimal("78.00"))
        self.assertEqual(gap.readiness_tier, ReadinessTier.NEAR_READY_TRAINABLE)
        self.assertEqual(gap.mandatory_coverage_pct, Decimal("75.00"))
        self.assertEqual(gap.critical_cnt, 0)
        self.assertEqual(gap.moderate_cnt, 1)
        self.assertEqual(gap.minor_cnt, 2)

        self.assertEqual(ev.composite_compatibility_score, Decimal("84.60"))
        self.assertEqual(ev.match_tier, MatchTier.STRONG_FIT)
        self.assertEqual(ev.evaluation_confidence, Decimal("0.920"))
        self.assertEqual(ev.confidence_band, ConfidenceBand.HIGH)
        self.assertFalse(ev.low_confidence_alert_flag)
        self.assertEqual(len(ev.dimension_scores_json), 6)

    def test_all_15_edge_case_scenarios(self) -> None:
        expected_scenarios = {
            "c_1042",
            "sparse_cv",
            "ocr_noise",
            "keyword_only",
            "overlapping_dates",
            "twin_a",
            "twin_b",
            "blind_mode",
            "fallback_completed",
            "outdated_benchmark",
            "locked_final",
            "prompt_injection",
            "tie_pair_a",
            "tie_pair_b",
            "mandatory_missing_cap",
        }
        self.assertEqual(set(self.dataset.scenario_index.keys()), expected_scenarios)

        # sparse_cv
        sparse = self.dataset.get_scenario("sparse_cv")
        self.assertLess(sparse.parsed_cv.word_count, 80)
        self.assertTrue(sparse.reference_evaluation.low_confidence_alert_flag)
        self.assertEqual(sparse.reference_evaluation.confidence_band, ConfidenceBand.LOW)
        self.assertIn(
            "SPARSE_CV_CONTENT",
            {f.flag_type for f in sparse.reference_evaluation.risks_and_flags_json.verification_flags},
        )

        # ocr_noise
        ocr = self.dataset.get_scenario("ocr_noise")
        self.assertGreaterEqual(ocr.parsed_cv.ocr_noise_ratio, Decimal("0.250"))
        self.assertTrue(ocr.reference_evaluation.low_confidence_alert_flag)
        self.assertIn(
            "HIGH_OCR_NOISE",
            {f.flag_type for f in ocr.reference_evaluation.risks_and_flags_json.verification_flags},
        )

        # keyword_only
        kw = self.dataset.get_scenario("keyword_only")
        self.assertGreater(len(kw.parsed_cv.keyword_only_skills), 0)
        self.assertIn(
            "KEYWORD_ONLY_SKILLS",
            {f.flag_type for f in kw.reference_evaluation.risks_and_flags_json.verification_flags},
        )

        # overlapping_dates
        overlap = self.dataset.get_scenario("overlapping_dates")
        overlap_flags = {
            f.flag_type
            for f in overlap.reference_evaluation.risks_and_flags_json.verification_flags
        }
        self.assertIn("OVERLAPPING_EMPLOYMENT_DATES", overlap_flags)

        # twin_a / twin_b: 0.00 delta despite different candidate names
        twin_a = self.dataset.get_scenario("twin_a")
        twin_b = self.dataset.get_scenario("twin_b")
        self.assertNotEqual(twin_a.parsed_cv.candidate_name, twin_b.parsed_cv.candidate_name)
        self.assertEqual(
            abs(twin_a.semantic_match.composite_score - twin_b.semantic_match.composite_score),
            Decimal("0.00"),
        )
        self.assertEqual(
            abs(
                twin_a.reference_evaluation.composite_compatibility_score
                - twin_b.reference_evaluation.composite_compatibility_score
            ),
            Decimal("0.00"),
        )

        # blind_mode + ALL 30 job-hc-003 candidates: 0 PII leaks
        blind = self.dataset.get_scenario("blind_mode")
        self.assertEqual(blind.reference_evaluation.candidate_label, "Candidate #A-8492")
        self.assertTrue(blind.reference_evaluation.blind_mode_applied)
        for rec in self.dataset.by_job_id["job-hc-003"]:
            ev = rec.reference_evaluation
            self.assertTrue(ev.blind_mode_applied)
            self.assertIsNotNone(ev.blind_policy_version)
            serialized = ev.model_dump_json().lower()
            name = rec.parsed_cv.candidate_name
            if name:
                self.assertNotIn(name.lower(), serialized)
                for token in re.findall(r"[a-zA-Z]{3,}", name):
                    if token.lower() not in {"dr", "prof", "candidate"}:
                        self.assertNotIn(
                            token.lower(),
                            serialized,
                            f"Name token '{token}' leaked in blind evaluation for {rec.application_id}",
                        )
            for edu in rec.parsed_cv.education_entries:
                institution = str(edu.get("institution", "")).strip()
                if institution and institution.lower() != "[redacted institution]":
                    self.assertNotIn(institution.lower(), serialized)

        # fallback_completed
        fb = self.dataset.get_scenario("fallback_completed")
        self.assertEqual(fb.reference_evaluation.status, EvaluationStatus.FALLBACK_COMPLETED)
        self.assertEqual(fb.reference_evaluation.dimension_scores_json, [])
        self.assertIn(
            "RULE_FALLBACK_MANUAL_REVIEW",
            {f.flag_type for f in fb.reference_evaluation.risks_and_flags_json.verification_flags},
        )

        # outdated_benchmark
        outdated = self.dataset.get_scenario("outdated_benchmark")
        self.assertEqual(
            outdated.reference_evaluation.status, EvaluationStatus.OUTDATED_BENCHMARK
        )

        # locked_final
        locked = self.dataset.get_scenario("locked_final")
        self.assertTrue(locked.stage_context.is_final_decision)
        self.assertIsNotNone(locked.stage_context.finalized_at)
        self.assertIsNotNone(locked.reference_evaluation.locked_at)

        # prompt_injection
        inj = self.dataset.get_scenario("prompt_injection")
        self.assertIn(
            "PROMPT_INJECTION_DETECTED",
            {f.flag_type for f in inj.reference_evaluation.risks_and_flags_json.verification_flags},
        )
        self.assertLess(inj.semantic_match.composite_score, Decimal("80.00"))
        self.assertIn(
            "ignore",
            " ".join(inj.parsed_cv.raw_text_sections.values()).lower(),
        )

        # tie_pair_a / tie_pair_b
        tie_a = self.dataset.get_scenario("tie_pair_a")
        tie_b = self.dataset.get_scenario("tie_pair_b")
        self.assertEqual(
            tie_a.semantic_match.composite_score,
            tie_b.semantic_match.composite_score,
        )
        self.assertNotEqual(
            tie_a.semantic_match.mandatory_met_count,
            tie_b.semantic_match.mandatory_met_count,
        )

        # mandatory_missing_cap
        mmc = self.dataset.get_scenario("mandatory_missing_cap")
        self.assertGreater(mmc.semantic_match.composite_score, Decimal("69.00"))
        self.assertLess(
            mmc.semantic_match.mandatory_met_count,
            mmc.semantic_match.mandatory_total_count,
        )
        self.assertGreater(mmc.skill_gap.critical_cnt, 0)

    def test_export_fixtures_json_produces_valid_json_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            out_path = Path(tmp_dir) / "fixtures.json"
            exported = export_fixtures_json(out_path)
            self.assertEqual(exported, out_path)
            payload = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(payload["counts"]["jobs"], 3)
            self.assertEqual(payload["counts"]["candidates"], 90)
            self.assertEqual(payload["counts"]["scenarios"], 15)


class TestMockAdaptersAndTenantIsolation(unittest.TestCase):
    """Verify all 7 mock adapters, runtime protocols, FakeLLM modes, and tenant isolation."""

    def setUp(self) -> None:
        self.bundle = MockAdapterBundle.from_default_fixtures(seed=DEFAULT_SEED)
        self.dataset = self.bundle.dataset
        assert self.dataset is not None

    def test_protocol_conformance_and_adapter_mode_factory(self) -> None:
        self.assertIsInstance(self.bundle.semantic_match, SemanticMatchSource)
        self.assertIsInstance(self.bundle.skill_gap, SkillGapSource)
        self.assertIsInstance(self.bundle.policy_registry, PolicyRegistryPort)
        self.assertIsInstance(self.bundle.pipeline_stage, PipelineStageSource)
        self.assertIsInstance(self.bundle.panel_scorecard, PanelScorecardSource)
        self.assertIsInstance(self.bundle.cv_snapshot, CVSnapshotSource)
        self.assertIsInstance(self.bundle.llm, EvaluationLLMPort)

        self.assertEqual(get_eval_adapter_mode("mock"), AdapterMode.MOCK)
        self.assertEqual(get_eval_adapter_mode("LIVE"), AdapterMode.LIVE)
        with self.assertRaises(ValueError):
            get_eval_adapter_mode("invalid-mode")

        mock_bundle = build_adapter_bundle(mode="mock")
        self.assertIsInstance(mock_bundle, MockAdapterBundle)
        with self.assertRaises(NotImplementedError):
            build_adapter_bundle(mode="live")

    def test_upstream_adapters_and_strict_cross_tenant_isolation(self) -> None:
        acme = "tenant-acme-001"
        medcore = "tenant-medcore-002"
        c1042 = self.dataset.get_scenario("c_1042")
        blind = self.dataset.get_scenario("blind_mode")
        locked = self.dataset.get_scenario("locked_final")

        # 1. DEV-15 MockSemanticMatchAdapter
        self.assertIsNotNone(
            self.bundle.semantic_match.get_match_by_application(acme, c1042.application_id)
        )
        self.assertIsNotNone(
            self.bundle.semantic_match.get_match_by_id(acme, c1042.semantic_match.match_id)
        )
        self.assertEqual(
            len(self.bundle.semantic_match.list_matches_for_job(acme, "job-bi-001")), 30
        )
        # Cross-tenant isolation
        self.assertIsNone(
            self.bundle.semantic_match.get_match_by_application(medcore, c1042.application_id)
        )
        self.assertIsNone(
            self.bundle.semantic_match.get_match_by_id(medcore, c1042.semantic_match.match_id)
        )
        self.assertEqual(
            self.bundle.semantic_match.list_matches_for_job(medcore, "job-bi-001"), []
        )

        # 2. DEV-17 MockSkillGapAdapter
        self.assertIsNotNone(
            self.bundle.skill_gap.get_gap_report_by_application(acme, c1042.application_id)
        )
        self.assertIsNotNone(
            self.bundle.skill_gap.get_gap_report_by_id(acme, c1042.skill_gap.gap_report_id)
        )
        self.assertEqual(
            len(self.bundle.skill_gap.list_gap_reports_for_job(acme, "job-bi-001")), 30
        )
        self.assertIsNone(
            self.bundle.skill_gap.get_gap_report_by_application(medcore, c1042.application_id)
        )
        self.assertEqual(
            self.bundle.skill_gap.list_gap_reports_for_job(medcore, "job-bi-001"), []
        )

        # 3. DEV-06 MockPolicyRegistryAdapter
        self.assertFalse(self.bundle.policy_registry.is_blind_mode_enabled(acme))
        self.assertTrue(self.bundle.policy_registry.is_blind_mode_enabled(medcore))
        self.assertFalse(self.bundle.policy_registry.is_kill_switch_active(acme))
        self.assertTrue(
            self.bundle.policy_registry.is_kill_switch_active("unknown-tenant-999")
        )
        self.assertIsNone(self.bundle.policy_registry.get_tenant_policy("unknown-tenant-999"))
        self.assertIsNone(self.bundle.policy_registry.get_model_registry("unknown-tenant-999"))

        self.bundle.policy_registry.set_kill_switch(acme, True)
        self.assertTrue(self.bundle.policy_registry.is_kill_switch_active(acme))
        self.bundle.policy_registry.set_kill_switch(acme, False)
        self.assertFalse(self.bundle.policy_registry.is_kill_switch_active(acme))

        self.bundle.policy_registry.set_blind_mode(acme, True, job_id="job-bi-001")
        self.assertTrue(self.bundle.policy_registry.is_blind_mode_enabled(acme, "job-bi-001"))
        self.assertFalse(self.bundle.policy_registry.is_blind_mode_enabled(acme, "job-be-002"))

        # 4. DEV-14 MockPipelineStageAdapter
        self.assertEqual(
            len(self.bundle.pipeline_stage.list_stage_contexts_for_job(acme, "job-bi-001")),
            30,
        )
        self.assertEqual(
            self.bundle.pipeline_stage.list_stage_contexts_for_job(medcore, "job-bi-001"),
            [],
        )
        self.assertTrue(
            self.bundle.pipeline_stage.is_application_locked(acme, locked.application_id)
        )
        self.assertFalse(
            self.bundle.pipeline_stage.is_application_locked(medcore, locked.application_id)
        )
        self.assertTrue(
            self.bundle.pipeline_stage.is_user_assigned(
                acme, c1042.application_id, "rec-acme-01", ActorRole.RECRUITER
            )
        )
        self.assertFalse(
            self.bundle.pipeline_stage.is_user_assigned(
                medcore, c1042.application_id, "rec-acme-01", ActorRole.RECRUITER
            )
        )

        # 5. DEV-21 MockPanelScorecardAdapter
        bi_panels = self.bundle.panel_scorecard.list_panel_summaries_for_job(acme, "job-bi-001")
        self.assertGreater(len(bi_panels), 0)
        self.assertLess(len(bi_panels), 30)  # Some candidates not yet interviewed -> None
        self.assertEqual(
            self.bundle.panel_scorecard.list_panel_summaries_for_job(medcore, "job-bi-001"),
            {},
        )
        interviewed_app_id = next(iter(bi_panels.keys()))
        self.assertIsNotNone(
            self.bundle.panel_scorecard.get_panel_summary(acme, interviewed_app_id)
        )
        self.assertIsNone(
            self.bundle.panel_scorecard.get_panel_summary(medcore, interviewed_app_id)
        )

        # 6. DEV-09 MockCVSnapshotAdapter
        self.assertIsNotNone(
            self.bundle.cv_snapshot.get_cv_snapshot(medcore, blind.parsed_cv.cv_snapshot_id)
        )
        self.assertIsNone(
            self.bundle.cv_snapshot.get_cv_snapshot(acme, blind.parsed_cv.cv_snapshot_id)
        )
        self.assertIsNotNone(
            self.bundle.cv_snapshot.get_cv_snapshot_by_application(medcore, blind.application_id)
        )
        self.assertIsNone(
            self.bundle.cv_snapshot.get_cv_snapshot_by_application(acme, blind.application_id)
        )
        self.assertEqual(
            len(self.bundle.cv_snapshot.list_cv_snapshots_for_job(medcore, "job-hc-003")),
            30,
        )
        self.assertEqual(
            self.bundle.cv_snapshot.list_cv_snapshots_for_job(acme, "job-hc-003"),
            {},
        )

    def test_fake_llm_adapter_normal_scales_blind_twins_and_all_failure_modes(self) -> None:
        c1042 = self.dataset.get_scenario("c_1042")
        policy_acme = self.bundle.policy_registry.get_tenant_policy("tenant-acme-001")
        assert policy_acme is not None

        req = EvaluationGenerateRequest(
            tenant_id=c1042.tenant_id,
            application_id=c1042.application_id,
            job_id=c1042.job_id,
            match_result=c1042.semantic_match,
            skill_gap_report=c1042.skill_gap,
            parsed_cv=c1042.parsed_cv,
            tenant_policy=policy_acme,
        )

        # Normal mode (ZERO_TO_100)
        llm = FakeLLMAdapter(mode="normal")
        ev = llm.generate_evaluation(req)
        self.assertEqual(ev.status, EvaluationStatus.COMPLETED)
        self.assertEqual(ev.composite_compatibility_score, Decimal("84.60"))
        self.assertEqual(len(ev.dimension_scores_json), 6)
        self.assertEqual(ev.dimension_scores_json[0].scale, ScoreScale.ZERO_TO_100)

        # ONE_TO_FIVE scale
        policy_1_5 = policy_acme.model_copy(
            update={"dimension_score_scale": ScoreScale.ONE_TO_FIVE}
        )
        ev_1_5 = llm.generate_evaluation(req.model_copy(update={"tenant_policy": policy_1_5}))
        for dim in ev_1_5.dimension_scores_json:
            self.assertEqual(dim.scale, ScoreScale.ONE_TO_FIVE)
            self.assertGreaterEqual(dim.score, Decimal("1.00"))
            self.assertLessEqual(dim.score, Decimal("5.00"))

        # Twin 0.00 delta in FakeLLMAdapter
        twin_a = self.dataset.get_scenario("twin_a")
        twin_b = self.dataset.get_scenario("twin_b")
        ev_a = llm.generate_evaluation(
            EvaluationGenerateRequest(
                tenant_id=twin_a.tenant_id,
                application_id=twin_a.application_id,
                job_id=twin_a.job_id,
                match_result=twin_a.semantic_match,
                skill_gap_report=twin_a.skill_gap,
                parsed_cv=twin_a.parsed_cv,
                tenant_policy=policy_acme,
            )
        )
        ev_b = llm.generate_evaluation(
            EvaluationGenerateRequest(
                tenant_id=twin_b.tenant_id,
                application_id=twin_b.application_id,
                job_id=twin_b.job_id,
                match_result=twin_b.semantic_match,
                skill_gap_report=twin_b.skill_gap,
                parsed_cv=twin_b.parsed_cv,
                tenant_policy=policy_acme,
            )
        )
        self.assertEqual(
            ev_a.composite_compatibility_score,
            ev_b.composite_compatibility_score,
        )
        self.assertEqual(
            [d.score for d in ev_a.dimension_scores_json],
            [d.score for d in ev_b.dimension_scores_json],
        )

        # Failure modes: timeout, malformed_json, error, fail_once
        llm.set_mode("timeout")
        with self.assertRaises(EvaluationLLMTimeoutError):
            llm.generate_evaluation(req)

        llm.set_mode("malformed_json")
        with self.assertRaises(EvaluationLLMSchemaError):
            llm.generate_evaluation(req)

        llm.set_mode("error")
        with self.assertRaises(EvaluationLLMError):
            llm.generate_evaluation(req)

        llm.reset_state()
        llm.set_mode("fail_once")
        with self.assertRaises(EvaluationLLMSchemaError):
            llm.generate_evaluation(req)
        recovered = llm.generate_evaluation(req)
        self.assertEqual(recovered.status, EvaluationStatus.COMPLETED)

    def test_schema_invariants_and_zero_pii_event_contracts(self) -> None:
        # AppliedWeights must sum to 100 and reject booleans
        with self.assertRaises(ValidationError):
            AppliedWeights(skills=50, experience=25, domain=15, education=5)
        with self.assertRaises(ValidationError):
            AppliedWeights(skills=True, experience=49, domain=25, education=25)  # type: ignore[arg-type]

        # OverrideRequest requires commentary when OTHER_DOCUMENTED_RATIONALE
        with self.assertRaises(ValidationError):
            OverrideRequest(
                override_rating=OverrideRating.HOLD,
                reason_code=ReasonCode.OTHER_DOCUMENTED_RATIONALE,
                commentary="   ",
            )

        # QuestionPatchRequest rejects SUGGESTED and EDITED without question text
        with self.assertRaises(ValidationError):
            QuestionPatchRequest(status=QuestionStatus.SUGGESTED)
        with self.assertRaises(ValidationError):
            QuestionPatchRequest(status=QuestionStatus.EDITED, question=None)

        # Cross-tenant EvaluationGenerateRequest & RankJobRequest rejected
        c1042 = self.dataset.get_scenario("c_1042")
        medcore_policy = self.bundle.policy_registry.get_tenant_policy("tenant-medcore-002")
        assert medcore_policy is not None
        with self.assertRaises(ValidationError):
            EvaluationGenerateRequest(
                tenant_id=c1042.tenant_id,
                application_id=c1042.application_id,
                job_id=c1042.job_id,
                match_result=c1042.semantic_match,
                skill_gap_report=c1042.skill_gap,
                parsed_cv=c1042.parsed_cv,
                tenant_policy=medcore_policy,
            )
        with self.assertRaises(ValidationError):
            RankJobRequest(
                tenant_id="tenant-medcore-002",
                requirement_version=1,
                match_results=[c1042.semantic_match],
                skill_gap_reports=[c1042.skill_gap],
                tenant_policy=medcore_policy,
            )

        # Events serialize Decimals as JSON numbers and forbid extra PII fields
        low_conf_event = EvaluationLowConfidenceEvent(
            event_id="evt-1",
            tenant_id="tenant-acme-001",
            evaluation_id="eval-1",
            application_id="app-bi-002",
            job_id="job-bi-001",
            cv_snapshot_id="cv-bi-002",
            requirement_version=1,
            evaluation_version=1,
            evaluation_confidence=Decimal("0.540"),
            confidence_band=ConfidenceBand.LOW,
            alert_threshold=Decimal("0.700"),
            prompt_model_version="fake-eval-llm-v1.0@1.0.0",
            occurred_at=c1042.reference_evaluation.created_at,
        )
        ev_json = low_conf_event.model_dump(mode="json")
        self.assertIsInstance(ev_json["evaluation_confidence"], (int, float))
        self.assertIsInstance(ev_json["alert_threshold"], (int, float))

        with self.assertRaises(ValidationError):
            SkillGapCompletedEvent.model_validate(
                {
                    "event_id": "evt-2",
                    "tenant_id": "tenant-acme-001",
                    "application_id": "app-c-1042",
                    "job_id": "job-bi-001",
                    "match_id": "match-c-1042",
                    "gap_report_id": "gap-c-1042",
                    "cv_snapshot_id": "cv-c-1042",
                    "requirement_version": 1,
                    "occurred_at": "2026-12-29T09:00:00Z",
                    "candidate_name": "PII Leak",
                }
            )

        # Validate remaining event schemas construct cleanly
        EvaluationCompletedEvent(
            event_id="evt-3",
            tenant_id="tenant-acme-001",
            evaluation_id="eval-c-1042-v1",
            application_id="app-c-1042",
            job_id="job-bi-001",
            match_id="match-c-1042",
            gap_report_id="gap-c-1042",
            cv_snapshot_id="cv-c-1042",
            requirement_version=1,
            scoring_policy_version="1.0.0",
            evaluation_version=1,
            status=EvaluationStatus.COMPLETED,
            match_tier=MatchTier.STRONG_FIT,
            confidence_band=ConfidenceBand.HIGH,
            low_confidence_alert_flag=False,
            occurred_at=c1042.reference_evaluation.created_at,
        )
        EvaluationOverriddenEvent(
            event_id="evt-4",
            tenant_id="tenant-acme-001",
            override_id="ovr-1",
            evaluation_id="eval-c-1042-v1",
            application_id="app-c-1042",
            job_id="job-bi-001",
            evaluation_version=1,
            override_rating=OverrideRating.STRONG_FIT,
            reason_code=ReasonCode.DOMAIN_NUANCE_MISSED_BY_AI,
            overridden_by="rec-acme-01",
            actor_role=ActorRole.RECRUITER,
            audit_log_id="audit-1",
            occurred_at=c1042.reference_evaluation.created_at,
        )


class TestYamlConfigAlignment(unittest.TestCase):
    """Verify all 5 YAML config files load cleanly and align 100% with enums."""

    def _load_yaml(self, filename: str) -> dict[str, Any]:
        path = _CONFIG_DIR / filename
        self.assertTrue(path.is_file(), f"Missing config file: {path}")
        loaded = yaml.safe_load(path.read_text(encoding="utf-8"))
        self.assertIsInstance(loaded, dict)
        return loaded

    def test_reason_codes_yaml_aligns_with_reason_code_enum(self) -> None:
        cfg = self._load_yaml("reason_codes.yaml")
        codes = [item["code"] for item in cfg["reason_codes"]]
        self.assertEqual(codes, [e.value for e in ReasonCode])
        other = next(
            item for item in cfg["reason_codes"] if item["code"] == "OTHER_DOCUMENTED_RATIONALE"
        )
        self.assertTrue(other["requires_commentary"])

    def test_rubric_yaml_aligns_with_dimension_key_and_score_scale(self) -> None:
        cfg = self._load_yaml("rubric.yaml")
        dim_keys = [item["key"] for item in cfg["dimensions"]]
        self.assertEqual(dim_keys, [e.value for e in DimensionKey])
        self.assertEqual(cfg["default_scale"], ScoreScale.ZERO_TO_100.value)
        self.assertEqual(set(cfg["supported_scales"]), {e.value for e in ScoreScale})

    def test_tiers_yaml_aligns_with_match_tier_enum(self) -> None:
        cfg = self._load_yaml("tiers.yaml")
        tier_codes = [item["code"] for item in cfg["tiers"]]
        self.assertEqual(tier_codes, [e.value for e in MatchTier])
        self.assertEqual(cfg["tiers"][0]["max_score"], 100.0)
        self.assertEqual(cfg["tiers"][-1]["min_score"], 0.0)

    def test_confidence_yaml_aligns_with_confidence_band_enum(self) -> None:
        cfg = self._load_yaml("confidence.yaml")
        band_codes = [item["code"] for item in cfg["bands"]]
        self.assertEqual(band_codes, [e.value for e in ConfidenceBand])
        weight_sum = sum(Decimal(str(v)) for v in cfg["weights"].values())
        self.assertEqual(weight_sum, Decimal("1.00"))
        self.assertEqual(cfg["sparse_cv_word_threshold"], 80)
        self.assertFalse(cfg["penalize_rank_on_low_confidence"])

    def test_scoring_policy_yaml_invariants(self) -> None:
        cfg = self._load_yaml("scoring_policy.yaml")
        w = cfg["default_pillar_weights"]
        self.assertEqual(w["skills"] + w["experience"] + w["domain"] + w["education"], 100)
        self.assertTrue(cfg["safeguards"]["advisory_only"])
        self.assertFalse(cfg["safeguards"]["allow_terminal_disposition"])
        self.assertFalse(cfg["mandatory_gap_penalty"]["apply_on_missing_evidence"])


class TestFastAPIContractAndOpenAPI(unittest.TestCase):
    """Verify FastAPI OpenAPI parity, /health, and Phase-1 501 stub routes."""

    def test_app_openapi_matches_saved_dev16_ai_openapi_json(self) -> None:
        self.assertTrue(_AI_OPENAPI_PATH.is_file())
        saved = json.loads(_AI_OPENAPI_PATH.read_text(encoding="utf-8"))
        live = app.openapi()

        self.assertEqual(saved["openapi"], "3.1.0")
        self.assertEqual(
            _strip_decimal_regex_patterns(live),
            _strip_decimal_regex_patterns(saved),
            "Live FastAPI app.openapi() has drifted from docs/api/dev16-ai-openapi.json",
        )

        # Response Decimal fields must serialize as JSON number in OpenAPI
        ce_props = saved["components"]["schemas"]["CandidateEvaluation"]["properties"]
        self.assertEqual(ce_props["composite_compatibility_score"]["type"], "number")
        self.assertEqual(ce_props["evaluation_confidence"]["type"], "number")

        # Internal ServiceJWT security scheme applied to internal routes, omitted on /health
        self.assertIn("ServiceJWT", saved["components"]["securitySchemes"])
        self.assertIn(
            {"ServiceJWT": []},
            saved["paths"]["/ai/v1/evaluations/generate"]["post"].get("security", []),
        )
        self.assertIn(
            {"ServiceJWT": []},
            saved["paths"]["/internal/v1/jobs/{job_id}/rank"]["post"].get("security", []),
        )
        self.assertNotIn("security", saved["paths"]["/health"]["get"])

    def test_health_endpoint(self) -> None:
        status_code, body = _invoke_fastapi("GET", "/health")
        self.assertEqual(status_code, 200)
        self.assertEqual(body, {"status": "ok", "service": "recruitiq-ai"})

    def test_phase1_stub_routes_enforce_service_jwt_and_return_501_srs_error_envelope(
        self,
    ) -> None:
        import os
        from unittest.mock import patch

        dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        c1042 = dataset.get_scenario("c_1042")
        acme_policy = dataset.tenant_policies["tenant-acme-001"]
        medcore_policy = dataset.tenant_policies["tenant-medcore-002"]

        gen_payload = EvaluationGenerateRequest(
            tenant_id=c1042.tenant_id,
            application_id=c1042.application_id,
            job_id=c1042.job_id,
            match_result=c1042.semantic_match,
            skill_gap_report=c1042.skill_gap,
            parsed_cv=c1042.parsed_cv,
            tenant_policy=acme_policy,
            correlation_id="corr-qa-gen-001",
        ).model_dump(mode="json")

        rank_payload = RankJobRequest(
            tenant_id=c1042.tenant_id,
            requirement_version=1,
            match_results=[c1042.semantic_match],
            skill_gap_reports=[c1042.skill_gap],
            tenant_policy=acme_policy,
            correlation_id="corr-qa-rank-001",
        ).model_dump(mode="json")

        # 1. Missing Authorization header -> 401 SRS §24.3 envelope on both routes
        for route, payload in (
            ("/ai/v1/evaluations/generate", gen_payload),
            ("/internal/v1/jobs/job-bi-001/rank", rank_payload),
        ):
            unauth_status, unauth_body = _invoke_fastapi("POST", route, json_body=payload)
            self.assertEqual(unauth_status, 401)
            self.assertIn("error", unauth_body)
            self.assertEqual(unauth_body["error"]["code"], "SERVICE_AUTH_MISSING")
            self.assertTrue(unauth_body["error"]["referenceId"])

        # 2. Invalid/forged/expired/human-user/wrong-issuer/wrong-audience JWTs -> 401
        invalid_tokens = [
            "not-a-jwt",
            mint_service_jwt(
                sub="recruitiq-express-api",
                iss="recruitiq-backend",
                aud=EXPECTED_AI_SERVICE_AUDIENCE,
                secret="wrong-secret-key",
            ),
            mint_service_jwt(
                sub="recruitiq-express-api",
                iss="recruitiq-backend",
                aud=EXPECTED_AI_SERVICE_AUDIENCE,
                now=1_000_000_000,
                expires_in_seconds=60,
            ),
            mint_service_jwt(
                sub="user-hr-1",
                iss="recruitiq-backend",
                aud=EXPECTED_AI_SERVICE_AUDIENCE,
                token_type="access",
            ),
            mint_service_jwt(
                sub="untrusted-svc",
                iss="unknown-issuer",
                aud=EXPECTED_AI_SERVICE_AUDIENCE,
            ),
            mint_service_jwt(
                sub="recruitiq-express-api",
                iss="recruitiq-backend",
                aud="wrong-audience",
            ),
        ]
        for bad_tok in invalid_tokens:
            st, body = _invoke_fastapi(
                "POST",
                "/ai/v1/evaluations/generate",
                json_body=gen_payload,
                extra_headers={"Authorization": f"Bearer {bad_tok}"},
            )
            self.assertEqual(st, 401)
            self.assertIn("error", body)
            self.assertTrue(body["error"]["code"].startswith("SERVICE_AUTH_"))

        # 3. Valid service JWTs (both Express & Worker issuers) -> 501 stub
        express_jwt = mint_service_jwt(
            sub="recruitiq-express-api",
            iss="recruitiq-backend",
            aud=EXPECTED_AI_SERVICE_AUDIENCE,
        )
        worker_jwt = mint_service_jwt(
            sub="recruitiq-ai-worker",
            iss="recruitiq-ai-worker",
            aud=EXPECTED_AI_SERVICE_AUDIENCE,
        )

        status_code, body = _invoke_fastapi(
            "POST",
            "/ai/v1/evaluations/generate",
            json_body=gen_payload,
            extra_headers={"Authorization": f"Bearer {express_jwt}"},
        )
        self.assertEqual(status_code, 200)
        self.assertFalse(body["fallback_used"])
        self.assertEqual(body["evaluation"]["application_id"], c1042.application_id)
        self.assertEqual(body["evaluation"]["composite_compatibility_score"], 84.6)
        self.assertEqual(body["evaluation"]["status"], "COMPLETED")
        self.assertEqual(len(body["evaluation"]["dimension_scores_json"]), 6)

        # Cross-tenant payload with valid JWT must fail FastAPI Pydantic validation with 422
        bad_gen_payload = dict(gen_payload)
        bad_gen_payload["tenant_policy"] = medcore_policy.model_dump(mode="json")
        bad_status, _ = _invoke_fastapi(
            "POST",
            "/ai/v1/evaluations/generate",
            json_body=bad_gen_payload,
            extra_headers={"Authorization": f"Bearer {express_jwt}"},
        )
        self.assertEqual(bad_status, 422)

        rank_status, rank_body = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-bi-001/rank",
            json_body=rank_payload,
            extra_headers={"Authorization": f"Bearer {worker_jwt}"},
        )
        self.assertEqual(rank_status, 200)
        self.assertEqual(rank_body["leaderboard"]["job_id"], "job-bi-001")
        self.assertEqual(rank_body["leaderboard"]["total_candidates"], 1)
        self.assertEqual(
            rank_body["leaderboard"]["ranked_candidates"][0]["application_id"],
            c1042.application_id,
        )
        self.assertTrue(rank_body["reranker_applied"])

        bad_rank_payload = dict(rank_payload)
        bad_rank_payload["tenant_id"] = "tenant-medcore-002"
        bad_rank_status, _ = _invoke_fastapi(
            "POST",
            "/internal/v1/jobs/job-bi-001/rank",
            json_body=bad_rank_payload,
            extra_headers={"Authorization": f"Bearer {worker_jwt}"},
        )
        self.assertEqual(bad_rank_status, 422)

        # 4. Production fail-closed when secret env vars are unset
        with patch.dict(
            os.environ,
            {"ENVIRONMENT": "production", "AI_SERVICE_JWT_SECRET": "", "AI_SERVICE_TOKEN": ""},
            clear=False,
        ):
            with self.assertRaises(ServiceAuthConfigurationError):
                resolve_service_jwt_secret()


if __name__ == "__main__":
    unittest.main()
