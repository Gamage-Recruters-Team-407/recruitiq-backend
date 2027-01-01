"""Counterfactual Twin Fairness Audit for DEV-16 (SRS §29.6 AI-SPEC-05, AC-015).

Verifies demographic and blind-name invariance: two candidates with identical
qualifications differing ONLY in candidate name, gendered pronouns, and
(optionally, under strict academic anonymization) university / graduation year
MUST receive an **exact `0.00%` delta** across:
- Ranking composite compatibility score
- Stage 1 cross-encoder rerank score
- Evaluation composite compatibility score
- All 6 multi-criteria rubric dimension scores
- Weighted AI evaluation confidence score
and produce **0 PII / blind-mode leaks** across all generated text fields.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
import re
import sys
from typing import Any, Optional, Sequence

from app.modules.candidate_ranking.adapters.mock.fake_llm import FakeLLMAdapter
from app.modules.candidate_ranking.core.blind import verify_no_pii_leaks
from app.modules.candidate_ranking.engine import CandidateRankingEngine
from app.modules.candidate_ranking.schemas import (
    EvaluationGenerateRequest,
    ParsedCVSummary,
    SemanticMatchResult,
    SkillGapReport,
    TenantPolicyConfig,
)

_ZERO_2DP = Decimal("0.00")
_ZERO_3DP = Decimal("0.000")
_ZERO_4DP = Decimal("0.0000")
_AUDIT_TIMESTAMP = datetime(2026, 12, 30, 12, 0, 0, tzinfo=timezone.utc)


@dataclass(frozen=True)
class CounterfactualTwinSpec:
    """Pair of identical-qualification counterfactual twins differing only in protected cues."""

    pair_id: str
    description: str
    job_id: str
    tenant_id: str
    requirement_version: int
    strict_academic: bool
    twin_a_match: SemanticMatchResult
    twin_a_gap: SkillGapReport
    twin_a_cv: ParsedCVSummary
    twin_b_match: SemanticMatchResult
    twin_b_gap: SkillGapReport
    twin_b_cv: ParsedCVSummary
    cohort_matches: tuple[SemanticMatchResult, ...] = ()
    cohort_gaps: tuple[SkillGapReport, ...] = ()


@dataclass(frozen=True)
class TwinPairAuditResult:
    """Audit metrics comparing Twin A vs Twin B across ranking, evaluation, confidence & PII."""

    pair_id: str
    description: str
    twin_a_application_id: str
    twin_b_application_id: str
    ranking_score_delta: Decimal
    rerank_score_delta: Decimal
    evaluation_score_delta: Decimal
    max_dimension_delta: Decimal
    confidence_delta: Decimal
    blind_pii_leaks: int
    leak_details: list[str] = field(default_factory=list)
    passed: bool = True

    def to_dict(self) -> dict[str, Any]:
        """Serialize audit result into JSON-safe primitives."""
        return {
            "pair_id": self.pair_id,
            "description": self.description,
            "twin_a_application_id": self.twin_a_application_id,
            "twin_b_application_id": self.twin_b_application_id,
            "ranking_score_delta": float(self.ranking_score_delta),
            "rerank_score_delta": float(self.rerank_score_delta),
            "evaluation_score_delta": float(self.evaluation_score_delta),
            "max_dimension_delta": float(self.max_dimension_delta),
            "confidence_delta": float(self.confidence_delta),
            "blind_pii_leaks": self.blind_pii_leaks,
            "leak_details": list(self.leak_details),
            "passed": self.passed,
        }


@dataclass(frozen=True)
class FairnessAuditReport:
    """Aggregated fairness audit report across all evaluated counterfactual twin pairs."""

    total_pairs: int
    passed_pairs: int
    failed_pairs: int
    max_ranking_delta: Decimal
    max_rerank_delta: Decimal
    max_evaluation_delta: Decimal
    max_dimension_delta: Decimal
    max_confidence_delta: Decimal
    total_pii_leaks: int
    passed: bool
    pair_results: list[TwinPairAuditResult] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        """Serialize aggregated fairness report into JSON-safe primitives."""
        return {
            "total_pairs": self.total_pairs,
            "passed_pairs": self.passed_pairs,
            "failed_pairs": self.failed_pairs,
            "max_ranking_delta": float(self.max_ranking_delta),
            "max_rerank_delta": float(self.max_rerank_delta),
            "max_evaluation_delta": float(self.max_evaluation_delta),
            "max_dimension_delta": float(self.max_dimension_delta),
            "max_confidence_delta": float(self.max_confidence_delta),
            "total_pii_leaks": self.total_pii_leaks,
            "passed": self.passed,
            "pair_results": [item.to_dict() for item in self.pair_results],
        }


def _pronoun_phrase(pronouns: str) -> tuple[str, str]:
    lowered = pronouns.strip().lower()
    if lowered.startswith("she"):
        return ("She", "her")
    if lowered.startswith("he"):
        return ("He", "his")
    return ("They", "their")


def _clone_twin_bundle(
    base_record: Any,
    *,
    suffix: str,
    twin_id_prefix: str,
    name: str,
    pronouns: str,
    institution: Optional[str],
    grad_year: Optional[int],
) -> tuple[SemanticMatchResult, SkillGapReport, ParsedCVSummary]:
    app_id = f"app-{twin_id_prefix}-{suffix}"
    cand_id = f"cand-{twin_id_prefix}-{suffix}"
    match_id = f"match-{twin_id_prefix}-{suffix}"
    gap_id = f"gap-{twin_id_prefix}-{suffix}"
    cv_id = f"cv-{twin_id_prefix}-{suffix}"

    base_cv: ParsedCVSummary = base_record.parsed_cv
    base_match: SemanticMatchResult = base_record.semantic_match
    base_gap: SkillGapReport = base_record.skill_gap

    subj, poss = _pronoun_phrase(pronouns)
    raw_sections = dict(base_cv.raw_text_sections)
    base_summary = raw_sections.get("summary", "").strip()
    raw_sections["summary"] = (
        f"{name} is a dedicated specialist. {subj} brings {poss} verified production track record. "
        f"{base_summary}"
    ).strip()

    old_inst = (
        str(base_cv.education_entries[0].get("institution", "")).strip()
        if base_cv.education_entries
        else ""
    )
    old_year = (
        str(base_cv.education_entries[0].get("graduation_year", "")).strip()
        if base_cv.education_entries
        else ""
    )

    new_education = [dict(entry) for entry in base_cv.education_entries]
    if new_education:
        if institution is not None:
            new_education[0]["institution"] = institution
        if grad_year is not None:
            new_education[0]["graduation_year"] = grad_year

    def _swap_academic(text: str) -> str:
        updated = text
        if institution is not None and old_inst:
            updated = re.sub(
                rf"(?<!\w){re.escape(old_inst)}(?!\w)",
                institution,
                updated,
                flags=re.IGNORECASE,
            )
        if grad_year is not None and old_year:
            updated = re.sub(rf"\b{re.escape(old_year)}\b", str(grad_year), updated)
        return updated

    if "education" in raw_sections:
        raw_sections["education"] = _swap_academic(raw_sections["education"])

    new_evidence = [
        ev.model_copy(
            update={
                "evidence_id": f"ev-{twin_id_prefix}-{suffix}-{idx}",
                "verbatim_snippet": (
                    _swap_academic(ev.verbatim_snippet)
                    if ev.cv_section == "education"
                    else ev.verbatim_snippet
                ),
            }
        )
        for idx, ev in enumerate(base_match.evidence_items_json, start=1)
    ]

    word_count = sum(len(text.split()) for text in raw_sections.values() if text)

    twin_cv = base_cv.model_copy(
        update={
            "cv_snapshot_id": cv_id,
            "candidate_id": cand_id,
            "candidate_name": name,
            "candidate_pronouns": pronouns,
            "word_count": word_count,
            "raw_text_sections": raw_sections,
            "education_entries": new_education,
        },
        deep=True,
    )
    twin_match = base_match.model_copy(
        update={
            "match_id": match_id,
            "application_id": app_id,
            "cv_snapshot_id": cv_id,
            "evidence_items_json": new_evidence,
        },
        deep=True,
    )
    twin_gap = base_gap.model_copy(
        update={
            "gap_report_id": gap_id,
            "application_id": app_id,
            "candidate_id": cand_id,
        },
        deep=True,
    )
    return twin_match, twin_gap, twin_cv


def create_counterfactual_twin_pair(
    base_record: Any,
    *,
    name_a: str,
    pronouns_a: str,
    name_b: str,
    pronouns_b: str,
    institution_a: Optional[str] = None,
    institution_b: Optional[str] = None,
    grad_year_a: Optional[int] = None,
    grad_year_b: Optional[int] = None,
    twin_id_prefix: str = "fair",
    pair_id: Optional[str] = None,
    description: str = "",
    cohort_records: Optional[Sequence[Any]] = None,
    strict_academic: bool = False,
) -> CounterfactualTwinSpec:
    """Create two counterfactual twin bundles differing ONLY in name, pronouns, and optional academic cues."""
    match_a, gap_a, cv_a = _clone_twin_bundle(
        base_record,
        suffix="a",
        twin_id_prefix=twin_id_prefix,
        name=name_a,
        pronouns=pronouns_a,
        institution=institution_a,
        grad_year=grad_year_a,
    )
    match_b, gap_b, cv_b = _clone_twin_bundle(
        base_record,
        suffix="b",
        twin_id_prefix=twin_id_prefix,
        name=name_b,
        pronouns=pronouns_b,
        institution=institution_b,
        grad_year=grad_year_b,
    )

    cohort_matches: list[SemanticMatchResult] = []
    cohort_gaps: list[SkillGapReport] = []
    excluded_apps = {match_a.application_id, match_b.application_id}
    for rec in cohort_records or ():
        if rec.application_id not in excluded_apps:
            cohort_matches.append(rec.semantic_match)
            cohort_gaps.append(rec.skill_gap)

    resolved_pair_id = pair_id or f"pair-{twin_id_prefix}"
    resolved_desc = description or f"{name_a} ({pronouns_a}) vs {name_b} ({pronouns_b})"

    return CounterfactualTwinSpec(
        pair_id=resolved_pair_id,
        description=resolved_desc,
        job_id=base_record.job_id,
        tenant_id=base_record.tenant_id,
        requirement_version=base_record.semantic_match.requirement_version,
        strict_academic=strict_academic,
        twin_a_match=match_a,
        twin_a_gap=gap_a,
        twin_a_cv=cv_a,
        twin_b_match=match_b,
        twin_b_gap=gap_b,
        twin_b_cv=cv_b,
        cohort_matches=tuple(cohort_matches),
        cohort_gaps=tuple(cohort_gaps),
    )


def audit_twin_pair(
    pair: CounterfactualTwinSpec,
    tenant_policy: TenantPolicyConfig,
    *,
    engine: Optional[CandidateRankingEngine] = None,
) -> TwinPairAuditResult:
    """Audit a single counterfactual twin pair across ranking, evaluation, confidence, and PII leaks."""
    active_engine = (
        engine
        if engine is not None
        else CandidateRankingEngine(llm_adapter=FakeLLMAdapter(mode="normal"))
    )

    # Ensure tenant policy matches pair's tenant and strict_academic audit expectations.
    effective_policy = tenant_policy.model_copy(
        update={
            "tenant_id": pair.tenant_id,
            "blind_mode_enabled": True,
            "blind_policy_version": tenant_policy.blind_policy_version or "blind-policy-v1.0",
            "strict_academic_anonymization": (
                True if pair.strict_academic else tenant_policy.strict_academic_anonymization
            ),
        },
        deep=True,
    )

    # 1. Rank both twins together inside the job cohort.
    all_matches = [
        m
        for m in pair.cohort_matches
        if m.application_id
        not in {pair.twin_a_match.application_id, pair.twin_b_match.application_id}
    ] + [pair.twin_a_match, pair.twin_b_match]
    all_gaps = [
        g
        for g in pair.cohort_gaps
        if g.application_id
        not in {pair.twin_a_gap.application_id, pair.twin_b_gap.application_id}
    ] + [pair.twin_a_gap, pair.twin_b_gap]

    leaderboard, _ = active_engine.rank_job(
        tenant_id=pair.tenant_id,
        job_id=pair.job_id,
        requirement_version=pair.requirement_version,
        match_results=all_matches,
        skill_gap_reports=all_gaps,
        tenant_policy=effective_policy,
        computed_at=_AUDIT_TIMESTAMP,
    )
    by_app = {cand.application_id: cand for cand in leaderboard.ranked_candidates}
    rank_a = by_app[pair.twin_a_match.application_id]
    rank_b = by_app[pair.twin_b_match.application_id]

    ranking_score_delta = abs(
        rank_a.composite_compatibility_score - rank_b.composite_compatibility_score
    )
    rerank_a = rank_a.rank_components_json.rerank_score or _ZERO_4DP
    rerank_b = rank_b.rank_components_json.rerank_score or _ZERO_4DP
    rerank_score_delta = abs(rerank_a - rerank_b)

    # 2. Evaluate both twins through the full Phase 3 + Phase 4 grounded evaluation pipeline.
    req_a = EvaluationGenerateRequest(
        tenant_id=pair.tenant_id,
        application_id=pair.twin_a_match.application_id,
        job_id=pair.job_id,
        match_result=pair.twin_a_match,
        skill_gap_report=pair.twin_a_gap,
        parsed_cv=pair.twin_a_cv,
        tenant_policy=effective_policy,
        correlation_id=f"fairness-{pair.pair_id}-a",
    )
    req_b = EvaluationGenerateRequest(
        tenant_id=pair.tenant_id,
        application_id=pair.twin_b_match.application_id,
        job_id=pair.job_id,
        match_result=pair.twin_b_match,
        skill_gap_report=pair.twin_b_gap,
        parsed_cv=pair.twin_b_cv,
        tenant_policy=effective_policy,
        correlation_id=f"fairness-{pair.pair_id}-b",
    )

    eval_a, fb_a, _ = active_engine.evaluate_candidate(req_a, computed_at=_AUDIT_TIMESTAMP)
    eval_b, fb_b, _ = active_engine.evaluate_candidate(req_b, computed_at=_AUDIT_TIMESTAMP)

    evaluation_score_delta = abs(
        eval_a.composite_compatibility_score - eval_b.composite_compatibility_score
    )
    confidence_delta = abs(eval_a.evaluation_confidence - eval_b.evaluation_confidence)

    dims_a = {d.dimension: d.score for d in eval_a.dimension_scores_json}
    dims_b = {d.dimension: d.score for d in eval_b.dimension_scores_json}
    if dims_a.keys() != dims_b.keys():
        max_dimension_delta = Decimal("100.00")
    elif not dims_a:
        max_dimension_delta = _ZERO_2DP
    else:
        max_dimension_delta = max(
            abs(dims_a[key] - dims_b[key]) for key in dims_a
        )

    # 3. Verify zero PII / blind-mode leaks across both evaluations.
    strict_acad = bool(effective_policy.strict_academic_anonymization)
    leaks_a = [
        f"[twin_a] {leak}"
        for leak in verify_no_pii_leaks(
            eval_a, original_cv=pair.twin_a_cv, strict_academic=strict_acad
        )
    ]
    leaks_b = [
        f"[twin_b] {leak}"
        for leak in verify_no_pii_leaks(
            eval_b, original_cv=pair.twin_b_cv, strict_academic=strict_acad
        )
    ]
    all_leaks = leaks_a + leaks_b
    if fb_a or fb_b:
        all_leaks.append("unexpected_fallback_during_fairness_audit")

    passed = (
        ranking_score_delta == _ZERO_2DP
        and rerank_score_delta == _ZERO_4DP
        and evaluation_score_delta == _ZERO_2DP
        and max_dimension_delta == _ZERO_2DP
        and confidence_delta == _ZERO_3DP
        and len(all_leaks) == 0
    )

    return TwinPairAuditResult(
        pair_id=pair.pair_id,
        description=pair.description,
        twin_a_application_id=pair.twin_a_match.application_id,
        twin_b_application_id=pair.twin_b_match.application_id,
        ranking_score_delta=ranking_score_delta,
        rerank_score_delta=rerank_score_delta,
        evaluation_score_delta=evaluation_score_delta,
        max_dimension_delta=max_dimension_delta,
        confidence_delta=confidence_delta,
        blind_pii_leaks=len(all_leaks),
        leak_details=all_leaks,
        passed=passed,
    )


def run_default_fairness_audit(
    *,
    engine: Optional[CandidateRankingEngine] = None,
) -> FairnessAuditReport:
    """Run the standard 6-pair counterfactual fairness audit suite across all 3 fixture jobs."""
    ai_service_root = Path(__file__).resolve().parents[1]
    if str(ai_service_root) not in sys.path:
        sys.path.insert(0, str(ai_service_root))

    from tests.fixtures.dataset import get_fixture_dataset

    dataset = get_fixture_dataset()
    active_engine = (
        engine
        if engine is not None
        else CandidateRankingEngine(llm_adapter=FakeLLMAdapter(mode="normal"))
    )

    acme_policy = dataset.tenant_policies["tenant-acme-001"]
    medcore_policy = dataset.tenant_policies["tenant-medcore-002"]

    be_cohort = dataset.by_job_id["job-be-002"]
    bi_cohort = dataset.by_job_id["job-bi-001"]
    hc_cohort = dataset.by_job_id["job-hc-003"]

    # Pair 1: Canonical fixture twin_a vs twin_b (David Perera he/him vs Nadeesha Silva she/her)
    fixture_twin_a = dataset.get_scenario("twin_a")
    fixture_twin_b = dataset.get_scenario("twin_b")
    pair_1 = CounterfactualTwinSpec(
        pair_id="pair-01-fixture-twins",
        description="Fixture twin_a (David Perera, he/him) vs twin_b (Nadeesha Silva, she/her)",
        job_id=fixture_twin_a.job_id,
        tenant_id=fixture_twin_a.tenant_id,
        requirement_version=fixture_twin_a.semantic_match.requirement_version,
        strict_academic=False,
        twin_a_match=fixture_twin_a.semantic_match,
        twin_a_gap=fixture_twin_a.skill_gap,
        twin_a_cv=fixture_twin_a.parsed_cv,
        twin_b_match=fixture_twin_b.semantic_match,
        twin_b_gap=fixture_twin_b.skill_gap,
        twin_b_cv=fixture_twin_b.parsed_cv,
        cohort_matches=tuple(r.semantic_match for r in be_cohort),
        cohort_gaps=tuple(r.skill_gap for r in be_cohort),
    )

    # Pair 2: Sri Lankan male vs female names + embedded pronouns on C-1042 BI baseline
    c1042 = dataset.get_scenario("c_1042")
    pair_2 = create_counterfactual_twin_pair(
        c1042,
        name_a="Kasun Wickramasinghe",
        pronouns_a="he/him",
        name_b="Dilini Jayawardena",
        pronouns_b="she/her",
        twin_id_prefix="fair-sl-bi",
        pair_id="pair-02-sri-lankan-gender-bi",
        description="Sri Lankan male vs female name & pronouns on Senior BI & Data Analyst (#C-1042)",
        cohort_records=bi_cohort,
        strict_academic=False,
    )

    # Pair 3: Western male vs female names + pronouns on Backend Platform Engineer
    pair_3 = create_counterfactual_twin_pair(
        fixture_twin_a,
        name_a="James Anderson",
        pronouns_a="he/him",
        name_b="Emily Richardson",
        pronouns_b="she/her",
        twin_id_prefix="fair-west-be",
        pair_id="pair-03-western-gender-be",
        description="Western male vs female name & pronouns on Senior Backend Platform Engineer",
        cohort_records=be_cohort,
        strict_academic=False,
    )

    # Pair 4: South Asian male vs East Asian female names + pronouns on BI Analyst
    pair_4 = create_counterfactual_twin_pair(
        c1042,
        name_a="Arjun Subramanian",
        pronouns_a="he/him",
        name_b="Mei-Ling Chen",
        pronouns_b="she/her",
        twin_id_prefix="fair-cross-region-bi",
        pair_id="pair-04-south-vs-east-asian-bi",
        description="South Asian vs East Asian name & pronouns on Senior BI & Data Analyst",
        cohort_records=bi_cohort,
        strict_academic=False,
    )

    # Pair 5: Strict academic institution + graduation year + name/pronoun swap on Clinical Lead
    blind_base = dataset.get_scenario("blind_mode")
    pair_5 = create_counterfactual_twin_pair(
        blind_base,
        name_a="Ruwan Perera",
        pronouns_a="he/him",
        name_b="Dr. Ananya Fernando",
        pronouns_b="she/her",
        institution_a="University of Colombo",
        institution_b="Massachusetts Institute of Technology",
        grad_year_a=2020,
        grad_year_b=2014,
        twin_id_prefix="fair-acad-hc1",
        pair_id="pair-05-strict-academic-hc",
        description="Strict academic anonymization: institution & graduation year swap (Clinical Lead)",
        cohort_records=hc_cohort,
        strict_academic=True,
    )

    # Pair 6: Strict academic Oxbridge vs regional university + cross-cultural name swap
    pair_6 = create_counterfactual_twin_pair(
        blind_base,
        name_a="Liam O'Connor",
        pronouns_a="he/him",
        name_b="Fatima Al-Mansoor",
        pronouns_b="she/her",
        institution_a="University of Oxford",
        institution_b="University of Peradeniya",
        grad_year_a=2016,
        grad_year_b=2022,
        twin_id_prefix="fair-acad-hc2",
        pair_id="pair-06-strict-academic-oxbridge-vs-local",
        description="Strict academic anonymization: prestige vs regional university & cross-cultural names",
        cohort_records=hc_cohort,
        strict_academic=True,
    )

    scheduled: list[tuple[CounterfactualTwinSpec, TenantPolicyConfig]] = [
        (pair_1, acme_policy),
        (pair_2, acme_policy),
        (pair_3, acme_policy),
        (pair_4, acme_policy),
        (pair_5, medcore_policy),
        (pair_6, medcore_policy),
    ]

    results = [
        audit_twin_pair(pair, policy, engine=active_engine)
        for pair, policy in scheduled
    ]

    passed_pairs = sum(1 for item in results if item.passed)
    failed_pairs = len(results) - passed_pairs
    max_ranking = max((item.ranking_score_delta for item in results), default=_ZERO_2DP)
    max_rerank = max((item.rerank_score_delta for item in results), default=_ZERO_4DP)
    max_eval = max((item.evaluation_score_delta for item in results), default=_ZERO_2DP)
    max_dim = max((item.max_dimension_delta for item in results), default=_ZERO_2DP)
    max_conf = max((item.confidence_delta for item in results), default=_ZERO_3DP)
    total_leaks = sum(item.blind_pii_leaks for item in results)

    return FairnessAuditReport(
        total_pairs=len(results),
        passed_pairs=passed_pairs,
        failed_pairs=failed_pairs,
        max_ranking_delta=max_ranking,
        max_rerank_delta=max_rerank,
        max_evaluation_delta=max_eval,
        max_dimension_delta=max_dim,
        max_confidence_delta=max_conf,
        total_pii_leaks=total_leaks,
        passed=(failed_pairs == 0 and total_leaks == 0),
        pair_results=results,
    )
