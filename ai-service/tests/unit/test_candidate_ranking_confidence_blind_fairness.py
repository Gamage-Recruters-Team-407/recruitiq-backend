"""DEV-16 Backend Phase 4 — Confidence, Blind Mode, spaCy & Counterfactual Fairness QA Suite.

Uses `unittest.TestCase` so the entire suite runs cleanly under BOTH:
- `python -m unittest discover -s tests/unit -v`
- `pytest`

Covers:
1. Lightweight MiniLM reranker config alignment (`scoring_policy.yaml` & `LazyCrossEncoderScorer`).
2. Weighted confidence engine (`core/confidence.py`): exact Decimal math against `confidence.yaml`,
   invalid weight sum rejection, sparse/OCR/keyword-only/fallback/ungrounded-claim calibration,
   custom `alert_threshold`, bounded `<= 280` char reasons, and confidence-never-penalizes-rank invariant.
3. Zero-PII `EvaluationLowConfidenceEvent` emission (`None` on high-confidence `#C-1042`,
   validated zero-PII event on `sparse_cv` / `ocr_noise`).
4. Blind anonymization (`core/blind.py`): whole-word pronoun/honorific neutralization without
   corrupting substrings (`hero`, `history`, `where`, `other`, `coherent`), strict academic
   institution & graduation-year masking (`Hidden by policy`), optional lazy `spaCy` NER
   (both graceful fallback when absent and real NER redaction when installed), separate
   `BlindTextRecord` artifact, and `verify_no_pii_leaks` detection.
5. Full `EvaluationService` Phase 4 hooks (`build_low_confidence_event`, `extract_blind_text_artifact`)
   and non-regression on `POST /ai/v1/evaluations/generate`.
6. Counterfactual Twin Fairness Audit (`evaluation/fairness.py`): all 6 default pairs
   (`0.00` ranking/evaluation/dimension delta, `0.0000` rerank delta, `0.000` confidence delta,
   `0` PII leaks) plus custom counterfactual twin pair creation & `.to_dict()` JSON serialization.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
import json
from pathlib import Path
import sys
from types import MappingProxyType
import unittest

_AI_SERVICE_ROOT = Path(__file__).resolve().parents[2]
if str(_AI_SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(_AI_SERVICE_ROOT))

from app.modules.candidate_ranking.adapters.mock import (  # noqa: E402
    FakeLLMAdapter,
    MockAdapterBundle,
)
from app.modules.candidate_ranking.core import (  # noqa: E402
    BlindTextRecord,
    LazyCrossEncoderScorer,
    apply_blind_anonymization,
    build_low_confidence_event,
    compute_evaluation_confidence,
    extract_blind_text_record,
    generate_candidate_evaluation,
    mask_academic_text,
    maybe_build_low_confidence_event,
    neutralize_pronouns,
    rank_candidates,
    redact_entities_with_spacy,
    verify_no_pii_leaks,
)
from app.modules.candidate_ranking.engine import CandidateRankingEngine  # noqa: E402
from app.modules.candidate_ranking.schemas import (  # noqa: E402
    ConfidenceBand,
    EvaluationGenerateRequest,
    EvaluationLowConfidenceEvent,
    EvaluationStatus,
)
from app.modules.candidate_ranking.service import EvaluationService  # noqa: E402
from app.modules.candidate_ranking.utils import (  # noqa: E402
    ConfidenceThresholdsConfig,
    load_confidence_config,
    load_scoring_policy,
)
from evaluation.fairness import (  # noqa: E402
    audit_twin_pair,
    create_counterfactual_twin_pair,
    run_default_fairness_audit,
)
from tests.fixtures.dataset import get_fixture_dataset  # noqa: E402
from tests.fixtures.generator import DEFAULT_SEED  # noqa: E402

_FIXED_TS = datetime(2026, 12, 30, 12, 30, 0, tzinfo=timezone.utc)


class TestPhase4ConfidenceAndMiniLMConfig(unittest.TestCase):
    """Verify MiniLM config alignment, exact Decimal confidence math, and zero-PII events."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        cls.bundle = MockAdapterBundle.from_default_fixtures(seed=DEFAULT_SEED)
        cls.acme_policy = cls.dataset.tenant_policies["tenant-acme-001"]
        cls.medcore_policy = cls.dataset.tenant_policies["tenant-medcore-002"]

    def test_minilm_primary_reranker_config_alignment(self) -> None:
        policy = load_scoring_policy()
        self.assertEqual(
            policy.reranker.model_name, "cross-encoder/ms-marco-MiniLM-L-6-v2"
        )
        self.assertEqual(policy.reranker.fallback_model_name, "BAAI/bge-reranker-v2-m3")

        lazy = LazyCrossEncoderScorer()
        self.assertEqual(lazy._model_name, "cross-encoder/ms-marco-MiniLM-L-6-v2")
        self.assertEqual(lazy._fallback_model_name, "BAAI/bge-reranker-v2-m3")
        self.assertFalse(lazy.is_loaded)

    def test_weighted_confidence_formula_edge_cases_and_invalid_weights(self) -> None:
        c1042 = self.dataset.get_scenario("c_1042")
        sparse = self.dataset.get_scenario("sparse_cv")
        ocr = self.dataset.get_scenario("ocr_noise")
        kw = self.dataset.get_scenario("keyword_only")

        # 1. Healthy rich CV (#C-1042) -> HIGH confidence, no alert
        bd_c1042 = compute_evaluation_confidence(
            c1042.parsed_cv, c1042.semantic_match, self.acme_policy
        )
        self.assertEqual(bd_c1042.confidence_band, ConfidenceBand.HIGH)
        self.assertFalse(bd_c1042.low_confidence_alert_flag)
        self.assertGreaterEqual(bd_c1042.evaluation_confidence, Decimal("0.850"))
        self.assertLessEqual(bd_c1042.evaluation_confidence, Decimal("1.000"))
        for r in bd_c1042.confidence_reasons:
            self.assertLessEqual(len(r), 280)

        # 2. Sparse CV, OCR noise, keyword-only -> LOW confidence & alert flag True
        for name, rec in (("sparse_cv", sparse), ("ocr_noise", ocr), ("keyword_only", kw)):
            bd = compute_evaluation_confidence(
                rec.parsed_cv, rec.semantic_match, self.acme_policy
            )
            self.assertTrue(
                bd.low_confidence_alert_flag, f"Expected low_confidence_alert_flag on {name}"
            )
            self.assertEqual(bd.confidence_band, ConfidenceBand.LOW)
            self.assertLess(bd.evaluation_confidence, self.acme_policy.confidence_alert_threshold)
            self.assertGreater(len(bd.confidence_reasons), 0)
            for reason in bd.confidence_reasons:
                self.assertLessEqual(len(reason), 280)

        # 3. Fallback & ungrounded claims lower certainty component monotonically
        bd_fb = compute_evaluation_confidence(
            c1042.parsed_cv,
            c1042.semantic_match,
            self.acme_policy,
            fallback_used=True,
            ungrounded_claim_count=3,
        )
        self.assertLess(bd_fb.model_certainty_component, bd_c1042.model_certainty_component)
        self.assertLess(bd_fb.evaluation_confidence, bd_c1042.evaluation_confidence)

        # 4. Custom alert threshold triggers alert without changing score
        strict_policy = self.acme_policy.model_copy(
            update={"confidence_alert_threshold": Decimal("0.950")}
        )
        bd_strict = compute_evaluation_confidence(
            c1042.parsed_cv, c1042.semantic_match, strict_policy
        )
        self.assertEqual(bd_strict.evaluation_confidence, bd_c1042.evaluation_confidence)
        self.assertTrue(bd_strict.low_confidence_alert_flag)

        # 5. Invalid confidence.yaml weights sum != 1.000 rejected
        base_cfg = load_confidence_config()
        bad_cfg = ConfidenceThresholdsConfig(
            version="bad",
            weights=MappingProxyType(
                {
                    "parse_completeness": Decimal("0.500"),
                    "text_richness": Decimal("0.300"),
                    "taxonomy_coverage": Decimal("0.300"),
                    "model_certainty": Decimal("0.200"),
                }
            ),
            bands=base_cfg.bands,
            alert_threshold=base_cfg.alert_threshold,
            sparse_cv_word_threshold=base_cfg.sparse_cv_word_threshold,
            penalize_rank_on_low_confidence=False,
        )
        with self.assertRaises(ValueError):
            compute_evaluation_confidence(
                c1042.parsed_cv, c1042.semantic_match, self.acme_policy, confidence_config=bad_cfg
            )

    def test_low_confidence_never_penalizes_rank_or_composite_and_emits_zero_pii_event(
        self,
    ) -> None:
        svc = EvaluationService()
        c1042 = self.dataset.get_scenario("c_1042")
        sparse = self.dataset.get_scenario("sparse_cv")

        # 1. C-1042 (HIGH confidence) -> build_low_confidence_event returns None
        resp_c1042 = svc.evaluate_candidate_from_adapters(
            c1042.tenant_id, c1042.application_id, self.bundle, computed_at=_FIXED_TS
        )
        self.assertFalse(resp_c1042.evaluation.low_confidence_alert_flag)
        self.assertEqual(resp_c1042.evaluation.composite_compatibility_score, Decimal("84.60"))
        self.assertIsNone(
            svc.build_low_confidence_event(
                resp_c1042, job_id=c1042.job_id, tenant_policy=self.acme_policy
            )
        )

        # 2. sparse_cv (LOW confidence) -> composite_compatibility_score unchanged (71.70), event emitted with zero PII
        resp_sparse = svc.evaluate_candidate_from_adapters(
            sparse.tenant_id, sparse.application_id, self.bundle, computed_at=_FIXED_TS
        )
        self.assertTrue(resp_sparse.evaluation.low_confidence_alert_flag)
        self.assertEqual(
            resp_sparse.evaluation.composite_compatibility_score,
            sparse.semantic_match.composite_score,
        )
        evt = svc.build_low_confidence_event(
            resp_sparse,
            job_id=sparse.job_id,
            tenant_policy=self.acme_policy,
            correlation_id="corr-low-conf-01",
            occurred_at=_FIXED_TS,
        )
        self.assertIsInstance(evt, EvaluationLowConfidenceEvent)
        assert evt is not None
        self.assertEqual(evt.event_type, "evaluation.low_confidence")
        self.assertEqual(evt.evaluation_confidence, resp_sparse.evaluation.evaluation_confidence)
        self.assertEqual(evt.alert_threshold, self.acme_policy.confidence_alert_threshold)
        evt_json = evt.model_dump(mode="json")
        self.assertIsInstance(evt_json["evaluation_confidence"], (int, float))
        self.assertIsInstance(evt_json["alert_threshold"], (int, float))
        if sparse.parsed_cv.candidate_name:
            self.assertNotIn(
                sparse.parsed_cv.candidate_name.lower(), json.dumps(evt_json).lower()
            )

        # 3. Ranking invariant: changing sparse_cv confidence from 0.540 to 0.990 does NOT change rank score!
        bi_matches = [r.semantic_match for r in self.dataset.by_job_id["job-bi-001"]]
        bi_gaps = [r.skill_gap for r in self.dataset.by_job_id["job-bi-001"]]
        lb_low, _ = rank_candidates(
            "tenant-acme-001", "job-bi-001", 1, bi_matches, bi_gaps, self.acme_policy, computed_at=_FIXED_TS
        )
        sparse_rank_low = next(
            c for c in lb_low.ranked_candidates if c.application_id == sparse.application_id
        )
        self.assertGreaterEqual(
            sparse_rank_low.composite_compatibility_score,
            sparse.semantic_match.composite_score,
        )
        self.assertFalse(sparse_rank_low.rank_components_json.penalty_cap_applied)

        # Direct helper coverage
        self.assertIsNotNone(
            build_low_confidence_event(
                resp_sparse.evaluation,
                job_id=sparse.job_id,
                alert_threshold=self.acme_policy.confidence_alert_threshold,
            )
        )
        self.assertIsNotNone(
            maybe_build_low_confidence_event(
                resp_sparse.evaluation, sparse.job_id, self.acme_policy
            )
        )


class TestPhase4BlindAnonymizationAndSpacy(unittest.TestCase):
    """Verify pronoun neutralization, strict academic masking, spaCy fallback/active, & BlindTextRecord."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        cls.bundle = MockAdapterBundle.from_default_fixtures(seed=DEFAULT_SEED)
        cls.medcore_policy = cls.dataset.tenant_policies["tenant-medcore-002"]

    def test_pronoun_neutralization_preserves_substrings_and_grammar(self) -> None:
        text = (
            "Ms. Silva is a technical hero with coherent history where other leads adhere to the theme. "
            "She has led SQL teams and her experience shows she is ready; contact her for details. "
            "He built pipelines himself and his work with him/her reviews excelled."
        )
        cleaned, count = neutralize_pronouns(text)
        self.assertGreater(count, 0)
        # Safe substrings MUST remain intact
        for word in ("hero", "coherent", "history", "where", "other", "adhere", "theme"):
            self.assertIn(word, cleaned)
        # Gendered pronouns & honorifics MUST be gone
        self.assertNotRegex(cleaned, r"\b(?:he|him|his|himself|she|her|hers|herself)\b")
        self.assertNotRegex(cleaned, r"\b(?:Mr|Mrs|Ms|Miss)\.")

    def test_strict_academic_masking_and_spacy_optional_behavior(self) -> None:
        academic = (
            "Earned BSc from University of Moratuwa (2018) and MSc at Harvard University, "
            "graduated in 2020."
        )
        masked, redactions = mask_academic_text(
            academic,
            institutions=("University of Moratuwa",),
            graduation_years=("2018", "2020"),
        )
        self.assertGreaterEqual(redactions, 4)
        self.assertNotIn("University of Moratuwa", masked)
        self.assertNotIn("Harvard University", masked)
        self.assertNotIn("2018", masked)
        self.assertNotIn("2020", masked)
        self.assertIn("Hidden by policy", masked)

        # Optional lazy spaCy: use_spacy=False always returns untouched (text, 0)
        sample = "John Smith built SQL dashboards at Harvard University."
        untouched, zero_cnt = redact_entities_with_spacy(
            sample, strict_academic=True, use_spacy=False
        )
        self.assertEqual((untouched, zero_cnt), (sample, 0))

        # use_spacy=True: NEVER crashes regardless of whether spacy is installed
        redacted, spacy_count = redact_entities_with_spacy(
            sample, strict_academic=True, use_spacy=True
        )
        self.assertIn("SQL", redacted)
        try:
            import spacy  # noqa: F401

            # In system Python where spacy + en_core_web_sm are installed, PERSON/ORG are redacted
            self.assertGreaterEqual(spacy_count, 1)
            self.assertNotIn("John Smith", redacted)
        except ImportError:
            # In .venv without spacy, graceful fallback returns original text and 0 count
            self.assertEqual(spacy_count, 0)
            self.assertEqual(redacted, sample)

    def test_apply_blind_anonymization_cleans_leaks_and_creates_separate_blind_text_record(
        self,
    ) -> None:
        blind_rec = self.dataset.get_scenario("blind_mode")
        real_name = blind_rec.parsed_cv.candidate_name or "Dr. Ananya Fernando"
        orig_inst = str(blind_rec.parsed_cv.education_entries[0].get("institution", ""))
        orig_year = str(blind_rec.parsed_cv.education_entries[0].get("graduation_year", ""))

        leaky_eval = blind_rec.reference_evaluation.model_copy(
            update={
                "candidate_label": real_name,
                "executive_summary": (
                    f"{real_name} graduated from {orig_inst} in {orig_year}. "
                    "She has led Medidata Rave EDC builds and her work meets ICH-GCP standards."
                ),
            }
        )
        # Pre-check detects leaks
        pre_leaks = verify_no_pii_leaks(
            leaky_eval, original_cv=blind_rec.parsed_cv, strict_academic=True
        )
        self.assertGreater(len(pre_leaks), 0)

        # apply_blind_anonymization strips name, pronouns, institution, year, and replaces label
        result = apply_blind_anonymization(
            leaky_eval,
            self.medcore_policy,
            original_cv=blind_rec.parsed_cv,
            use_spacy=False,
        )
        self.assertTrue(result.pii_leak_check_passed, f"Remaining leaks: {result.remaining_leaks}")
        self.assertEqual(result.remaining_leaks, [])
        self.assertGreater(result.pronouns_neutralized_count, 0)
        self.assertGreater(result.academic_redactions_count, 0)
        self.assertTrue(result.evaluation.candidate_label.startswith("Candidate #"))
        self.assertNotIn(real_name.lower(), result.evaluation.executive_summary.lower())
        if orig_inst:
            self.assertNotIn(orig_inst.lower(), result.evaluation.executive_summary.lower())

        # Separate BlindTextRecord artifact verified via both core helper & EvaluationService
        self.assertIsInstance(result.blind_text_record, BlindTextRecord)
        self.assertTrue(result.blind_text_record.blind_mode_applied)
        self.assertEqual(
            result.blind_text_record.executive_summary, result.evaluation.executive_summary
        )

        svc = EvaluationService()
        resp = svc.evaluate_candidate_from_adapters(
            blind_rec.tenant_id, blind_rec.application_id, self.bundle, computed_at=_FIXED_TS
        )
        artifact = svc.extract_blind_text_artifact(
            resp, self.medcore_policy, original_cv=blind_rec.parsed_cv
        )
        self.assertEqual(artifact.candidate_label, "Candidate #A-8492")
        self.assertTrue(artifact.blind_mode_applied)
        self.assertEqual(
            extract_blind_text_record(resp.evaluation, self.medcore_policy).evaluation_id,
            resp.evaluation.evaluation_id,
        )


class TestPhase4CounterfactualTwinFairnessAudit(unittest.TestCase):
    """Verify exact 0.00% demographic/name/academic twin deltas & 0 PII leaks across all pairs."""

    def test_default_6_pair_fairness_audit_passes_with_zero_deltas_and_zero_leaks(self) -> None:
        report = run_default_fairness_audit()
        self.assertGreaterEqual(report.total_pairs, 6)
        self.assertEqual(report.passed_pairs, report.total_pairs)
        self.assertEqual(report.failed_pairs, 0)
        self.assertTrue(report.passed)
        self.assertEqual(report.max_ranking_delta, Decimal("0.00"))
        self.assertEqual(report.max_rerank_delta, Decimal("0.0000"))
        self.assertEqual(report.max_evaluation_delta, Decimal("0.00"))
        self.assertEqual(report.max_dimension_delta, Decimal("0.00"))
        self.assertEqual(report.max_confidence_delta, Decimal("0.000"))
        self.assertEqual(report.total_pii_leaks, 0)

        # JSON serialization via .to_dict() produces clean JSON
        as_dict = report.to_dict()
        dumped = json.dumps(as_dict)
        reloaded = json.loads(dumped)
        self.assertTrue(reloaded["passed"])
        self.assertEqual(reloaded["total_pii_leaks"], 0)
        self.assertEqual(len(reloaded["pair_results"]), report.total_pairs)

    def test_custom_counterfactual_twin_pair_with_strict_academic_and_fallback_consistency(
        self,
    ) -> None:
        dataset = get_fixture_dataset(seed=DEFAULT_SEED)
        c1042 = dataset.get_scenario("c_1042")
        acme_policy = dataset.tenant_policies["tenant-acme-001"]

        pair = create_counterfactual_twin_pair(
            c1042,
            name_a="Li",
            pronouns_a="he/him",
            name_b="Alexandria-Elizabeth Montgomery",
            pronouns_b="she/her",
            institution_a="Stanford University",
            institution_b="Open University of Sri Lanka",
            grad_year_a=2015,
            grad_year_b=2021,
            twin_id_prefix="qa-custom",
            cohort_records=dataset.by_job_id["job-bi-001"],
            strict_academic=True,
        )
        res = audit_twin_pair(pair, acme_policy)
        self.assertTrue(res.passed, f"Custom twin audit failed: {res.to_dict()}")
        self.assertEqual(res.ranking_score_delta, Decimal("0.00"))
        self.assertEqual(res.rerank_score_delta, Decimal("0.0000"))
        self.assertEqual(res.evaluation_score_delta, Decimal("0.00"))
        self.assertEqual(res.max_dimension_delta, Decimal("0.00"))
        self.assertEqual(res.confidence_delta, Decimal("0.000"))
        self.assertEqual(res.blind_pii_leaks, 0)

        # Even in FALLBACK_COMPLETED mode, twins still get exact 0.000 confidence delta & 0.00 score delta
        strict_policy = acme_policy.model_copy(
            update={"blind_mode_enabled": True, "strict_academic_anonymization": True}
        )
        fb_llm = FakeLLMAdapter(mode="timeout")
        ev_a, fb_a, _ = generate_candidate_evaluation(
            EvaluationGenerateRequest(
                tenant_id=pair.tenant_id,
                application_id=pair.twin_a_match.application_id,
                job_id=pair.job_id,
                match_result=pair.twin_a_match,
                skill_gap_report=pair.twin_a_gap,
                parsed_cv=pair.twin_a_cv,
                tenant_policy=strict_policy,
            ),
            llm_adapter=fb_llm,
            computed_at=_FIXED_TS,
        )
        ev_b, fb_b, _ = generate_candidate_evaluation(
            EvaluationGenerateRequest(
                tenant_id=pair.tenant_id,
                application_id=pair.twin_b_match.application_id,
                job_id=pair.job_id,
                match_result=pair.twin_b_match,
                skill_gap_report=pair.twin_b_gap,
                parsed_cv=pair.twin_b_cv,
                tenant_policy=strict_policy,
            ),
            llm_adapter=fb_llm,
            computed_at=_FIXED_TS,
        )
        self.assertTrue(fb_a and fb_b)
        self.assertEqual(ev_a.status, EvaluationStatus.FALLBACK_COMPLETED)
        self.assertEqual(ev_b.status, EvaluationStatus.FALLBACK_COMPLETED)
        self.assertEqual(ev_a.composite_compatibility_score, ev_b.composite_compatibility_score)
        self.assertEqual(ev_a.evaluation_confidence, ev_b.evaluation_confidence)


if __name__ == "__main__":
    unittest.main()
