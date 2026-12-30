"""Deterministic FakeLLMAdapter implementing `EvaluationLLMPort`.

Used across Phase 1–6 development and automated test suites (Decision B10) to
produce schema-valid, CV-grounded, blind-safe `CandidateEvaluation` scorecards
without external network calls. Includes configurable failure/timeout modes to
verify retry-once and `RULE_FALLBACK` degradation (SRS §12.7).
"""

from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import hashlib
from typing import Literal, Optional

from app.modules.candidate_ranking.ports.llm import (
    EvaluationLLMError,
    EvaluationLLMSchemaError,
    EvaluationLLMTimeoutError,
)
from app.modules.candidate_ranking.schemas import (
    CandidateEvaluation,
    ComparativeDeltaAttributes,
    ConfidenceBand,
    DimensionKey,
    DimensionScore,
    EvaluationGenerateRequest,
    EvaluationStatus,
    EvidenceStatus,
    GapSeverityTier,
    GapStatus,
    ProficiencyInference,
    ProficiencyLevel,
    QuestionStatus,
    RankComponents,
    RiskItem,
    RisksAndFlags,
    ScoreScale,
    StrengthItem,
    SuggestedQuestion,
    VerificationFlag,
)

FakeLLMMode = Literal["normal", "timeout", "malformed_json", "fail_once", "error"]

_FIXED_CREATED_AT = datetime(2026, 12, 29, 10, 0, 0, tzinfo=timezone.utc)


def _quantize_score(value: Decimal) -> Decimal:
    clamped = max(Decimal("0.00"), min(Decimal("100.00"), value))
    return clamped.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _scale_dimension_score(score_0_100: Decimal, scale: ScoreScale) -> Decimal:
    if scale == ScoreScale.ONE_TO_FIVE:
        scaled = Decimal("1.00") + (_quantize_score(score_0_100) / Decimal("100.00")) * Decimal("4.00")
        clamped = max(Decimal("1.00"), min(Decimal("5.00"), scaled))
        return clamped.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return _quantize_score(score_0_100)


def _classify_confidence_band(confidence: Decimal) -> ConfidenceBand:
    if confidence >= Decimal("0.850"):
        return ConfidenceBand.HIGH
    if confidence >= Decimal("0.700"):
        return ConfidenceBand.MEDIUM
    return ConfidenceBand.LOW


def _stable_blind_label(application_id: str) -> str:
    if application_id == "app-hc-001":
        return "Candidate #A-8492"
    digest = hashlib.sha256(application_id.encode("utf-8")).hexdigest()[:4].upper()
    return f"Candidate #A-{digest}"


def _build_prompt_hash(
    request: EvaluationGenerateRequest,
    prompt_template_version: str,
) -> str:
    payload = "|".join(
        [
            prompt_template_version,
            request.tenant_id,
            request.application_id,
            request.match_result.cv_snapshot_id,
            str(request.match_result.requirement_version),
            request.scoring_policy_version,
        ]
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]


class FakeLLMAdapter:
    """Deterministic local implementation of `EvaluationLLMPort`."""

    def __init__(
        self,
        *,
        mode: FakeLLMMode = "normal",
        model_version: str = "fake-eval-llm-v1.0",
        reranker_version: str = "BAAI/bge-reranker-v2-m3",
        schema_version: str = "1.0.0",
        fail_for_application_ids: Optional[set[str]] = None,
    ) -> None:
        self._mode: FakeLLMMode = mode
        self._model_version = model_version
        self._reranker_version = reranker_version
        self._schema_version = schema_version
        self._fail_for_application_ids: set[str] = set(fail_for_application_ids or set())
        self._failed_once_apps: set[str] = set()
        self.call_count: int = 0
        self.call_history: list[dict[str, object]] = []

    @property
    def provider_name(self) -> str:
        return "fake"

    @property
    def model_version(self) -> str:
        return self._model_version

    @property
    def mode(self) -> FakeLLMMode:
        return self._mode

    def set_mode(self, mode: FakeLLMMode) -> None:
        """Switch failure/timeout simulation mode at runtime for fallback tests."""
        self._mode = mode

    def reset_state(self) -> None:
        """Clear call counters and fail-once tracking between test cases."""
        self.call_count = 0
        self.call_history.clear()
        self._failed_once_apps.clear()

    def _maybe_raise_simulated_failure(
        self,
        application_id: str,
        timeout_seconds: float,
    ) -> None:
        targeted = application_id in self._fail_for_application_ids
        if self._mode == "timeout" or (targeted and self._mode == "normal"):
            raise EvaluationLLMTimeoutError(
                f"Simulated LLM timeout after {timeout_seconds:.1f}s for application '{application_id}'."
            )
        if self._mode == "malformed_json":
            raise EvaluationLLMSchemaError(
                f"Simulated malformed JSON output for application '{application_id}'."
            )
        if self._mode == "error":
            raise EvaluationLLMError(
                f"Simulated upstream LLM provider failure for application '{application_id}'."
            )
        if self._mode == "fail_once" and application_id not in self._failed_once_apps:
            self._failed_once_apps.add(application_id)
            raise EvaluationLLMSchemaError(
                f"Simulated transient schema error on first attempt for application '{application_id}'."
            )

    def generate_evaluation(
        self,
        request: EvaluationGenerateRequest,
        *,
        prompt_template_version: str = "1.0.0",
        prompt_hash: Optional[str] = None,
        temperature: float = 0.0,
        timeout_seconds: float = 15.0,
    ) -> CandidateEvaluation:
        self.call_count += 1
        self.call_history.append(
            {
                "application_id": request.application_id,
                "tenant_id": request.tenant_id,
                "temperature": temperature,
                "timeout_seconds": timeout_seconds,
                "prompt_template_version": prompt_template_version,
            }
        )
        self._maybe_raise_simulated_failure(request.application_id, timeout_seconds)

        match = request.match_result
        gap = request.skill_gap_report
        cv = request.parsed_cv
        policy = request.tenant_policy

        blind_applied = policy.blind_mode_enabled
        candidate_label = (
            _stable_blind_label(request.application_id)
            if blind_applied
            else (
                "Candidate #C-1042"
                if request.application_id == "app-c-1042"
                else f"Candidate #{request.application_id.upper()}"
            )
        )

        evidence_ids = [
            item.evidence_id
            for item in match.evidence_items_json
            if item.evidence_id is not None
        ]
        skill_evidence_refs = [
            item.evidence_id
            for item in match.evidence_items_json
            if item.evidence_id is not None and item.cv_section in {"experience", "skills", "projects"}
        ]
        edu_evidence_refs = [
            item.evidence_id
            for item in match.evidence_items_json
            if item.evidence_id is not None and item.cv_section in {"education", "certifications"}
        ]

        scale = policy.dimension_score_scale
        seniority_raw = _quantize_score(
            (match.score_exp * Decimal("0.65")) + (match.score_skills * Decimal("0.35"))
        )
        progression_raw = _quantize_score(
            (match.score_exp * Decimal("0.70")) + (match.score_domain * Decimal("0.30"))
        )
        edu_explanation = (
            "Academic and credential alignment assessed with institution and graduation year masked per blind policy."
            if (blind_applied and policy.strict_academic_anonymization)
            else "Academic qualifications and professional certifications evaluated directly against requisition criteria."
        )

        dimension_scores = [
            DimensionScore(
                dimension=DimensionKey.CORE_TECHNICAL_COMPETENCE,
                score=_scale_dimension_score(match.score_skills, scale),
                scale=scale,
                explanation=(
                    f"Candidate satisfies {match.mandatory_met_count} of {match.mandatory_total_count} "
                    f"mandatory competencies based on verified CV evidence."
                ),
                evidence_refs=skill_evidence_refs[:3],
            ),
            DimensionScore(
                dimension=DimensionKey.PRACTICAL_EXPERIENCE_DEPTH,
                score=_scale_dimension_score(match.score_exp, scale),
                scale=scale,
                explanation=(
                    f"Documented {cv.total_experience_years} years of relevant work history aligned "
                    "with target role responsibilities."
                ),
                evidence_refs=skill_evidence_refs[:2],
            ),
            DimensionScore(
                dimension=DimensionKey.SENIORITY_LEADERSHIP_FIT,
                score=_scale_dimension_score(seniority_raw, scale),
                scale=scale,
                explanation=(
                    "Ownership scope and delivery autonomy inferred neutrally from role responsibilities "
                    "and verified project outcomes."
                ),
                evidence_refs=skill_evidence_refs[:2],
            ),
            DimensionScore(
                dimension=DimensionKey.DOMAIN_INDUSTRY_ALIGNMENT,
                score=_scale_dimension_score(match.score_domain, scale),
                scale=scale,
                explanation=(
                    f"Domain alignment scored {match.score_domain}% with {gap.readiness_index_score}% "
                    f"role readiness ({gap.readiness_tier.value})."
                ),
                evidence_refs=evidence_ids[:2],
            ),
            DimensionScore(
                dimension=DimensionKey.ACADEMIC_CERTIFICATION_READINESS,
                score=_scale_dimension_score(match.score_edu, scale),
                scale=scale,
                explanation=edu_explanation,
                evidence_refs=edu_evidence_refs[:2],
            ),
            DimensionScore(
                dimension=DimensionKey.CAREER_PROGRESSION_CONSISTENCY,
                score=_scale_dimension_score(progression_raw, scale),
                scale=scale,
                explanation=(
                    "Chronological career progression and skill continuity assessed neutrally from "
                    "documented employment timeline."
                ),
                evidence_refs=evidence_ids[:1],
            ),
        ]

        strengths: list[StrengthItem] = []
        for item in match.evidence_items_json[:5]:
            refs = [item.evidence_id] if item.evidence_id else []
            strengths.append(
                StrengthItem(
                    text=(
                        f"Verified {item.job_skill} ({item.match_type.value.lower()} match) "
                        f"evidenced in {item.cv_section} section."
                    ),
                    evidence_refs=refs,
                )
            )

        risks: list[RiskItem] = []
        for g_item in gap.gap_items:
            if g_item.gap_status != GapStatus.FULLY_MET:
                label = g_item.skill_name or g_item.canonical_skill_id
                risks.append(
                    RiskItem(
                        text=(
                            f"{label} classified as {g_item.gap_status.value.lower().replace('_', ' ')} "
                            f"against target level {g_item.target_level.value}."
                        ),
                        severity=g_item.severity_tier or GapSeverityTier.MINOR,
                        evidence_refs=[],
                    )
                )

        verification_flags: list[VerificationFlag] = []
        if cv.word_count < 80:
            verification_flags.append(
                VerificationFlag(
                    flag_type="SPARSE_CV_CONTENT",
                    text=(
                        f"Parsed CV contains {cv.word_count} words (below 80-word reliability threshold); "
                        "human screening review recommended without punitive score deduction."
                    ),
                    evidence_refs=[],
                )
            )
        if cv.ocr_noise_ratio >= Decimal("0.250"):
            verification_flags.append(
                VerificationFlag(
                    flag_type="HIGH_OCR_NOISE",
                    text=(
                        f"Elevated OCR artifact ratio ({cv.ocr_noise_ratio}) detected in parsed text; "
                        "verify raw resume document during screening."
                    ),
                    evidence_refs=[],
                )
            )
        if cv.keyword_only_skills:
            verification_flags.append(
                VerificationFlag(
                    flag_type="KEYWORD_ONLY_SKILLS",
                    text=(
                        "Skills listed solely as keywords without supporting project narrative: "
                        + ", ".join(cv.keyword_only_skills[:5])
                        + "."
                    ),
                    evidence_refs=[],
                )
            )

        keyword_set = {s.lower() for s in cv.keyword_only_skills}
        proficiencies: list[ProficiencyInference] = []
        for g_item in gap.gap_items:
            skill_label = g_item.skill_name or g_item.canonical_skill_id
            is_kw_only = skill_label.lower() in keyword_set
            if g_item.gap_status == GapStatus.MISSING:
                ev_status = EvidenceStatus.NOT_EVIDENCED_IN_CV
                conf_band = ConfidenceBand.MEDIUM
                recency = "NOT_EVIDENCED"
                justification = f"No verifiable CV narrative found evidencing {skill_label}."
            elif is_kw_only:
                ev_status = EvidenceStatus.VERIFIED_IN_CV
                conf_band = ConfidenceBand.LOW
                recency = "UNSPECIFIED"
                justification = (
                    f"{skill_label} appears only in a comma-separated skills list without project context."
                )
            else:
                ev_status = EvidenceStatus.VERIFIED_IN_CV
                conf_band = ConfidenceBand.HIGH if g_item.gap_status == GapStatus.FULLY_MET else ConfidenceBand.MEDIUM
                recency = "RECENT_<=2Y"
                justification = (
                    f"Inferred {g_item.actual_level.value if g_item.actual_level else 'limited'} depth "
                    f"for {skill_label} from documented work history."
                )
            proficiencies.append(
                ProficiencyInference(
                    skill_id=g_item.canonical_skill_id,
                    skill_name=skill_label,
                    target_level=g_item.target_level,
                    inferred_level=g_item.actual_level,
                    recency_tag=recency,
                    evidence_status=ev_status,
                    justification=justification,
                    confidence=conf_band,
                )
            )

        questions: list[SuggestedQuestion] = []
        probe_candidates = [
            g for g in gap.gap_items if g.gap_status != GapStatus.FULLY_MET
        ] + [
            g for g in gap.gap_items if g.gap_status == GapStatus.FULLY_MET
        ]
        for idx, g_item in enumerate(probe_candidates[:5], start=1):
            skill_label = g_item.skill_name or g_item.canonical_skill_id
            questions.append(
                SuggestedQuestion(
                    id=f"q-{request.application_id}-{idx}",
                    question=(
                        f"Walk through a production scenario where you applied {skill_label} "
                        "to solve a complex requirement, including architectural trade-offs and validation."
                    ),
                    target_skill=skill_label,
                    rationale=(
                        f"Validate practical depth for {skill_label} "
                        f"(gap status: {g_item.gap_status.value})."
                    ),
                    strong_answer_indicators=[
                        f"Explains concrete production trade-offs and edge cases in {skill_label}",
                        "Quantifies measurable delivery impact and debugging methodology",
                    ],
                    status=QuestionStatus.SUGGESTED,
                )
            )
        while len(questions) < 4:
            idx = len(questions) + 1
            questions.append(
                SuggestedQuestion(
                    id=f"q-{request.application_id}-{idx}",
                    question=(
                        "Describe a cross-functional delivery where you reconciled ambiguous requirements "
                        "under a tight timeline and verified output quality."
                    ),
                    target_skill="Role Execution & Quality",
                    rationale="Verify practical ownership scope and engineering rigor.",
                    strong_answer_indicators=[
                        "Articulates structured requirement clarification and testing steps",
                        "Demonstrates objective stakeholder communication",
                    ],
                    status=QuestionStatus.SUGGESTED,
                )
            )

        eval_confidence = match.confidence_score
        conf_band = _classify_confidence_band(eval_confidence)
        low_conf_alert = eval_confidence < policy.confidence_alert_threshold
        confidence_reasons: list[str] = []
        if cv.word_count < 80:
            confidence_reasons.append("Sparse CV text (<80 words) limits automated certainty.")
        if cv.ocr_noise_ratio >= Decimal("0.250"):
            confidence_reasons.append("Elevated OCR noise reduced text extraction fidelity.")
        if cv.parse_completeness < Decimal("0.700"):
            confidence_reasons.append("Incomplete CV section parsing detected.")
        if not confidence_reasons:
            confidence_reasons.append("High parse completeness and clear taxonomy grounding.")

        mandatory_ratio = (
            (Decimal(match.mandatory_met_count) / Decimal(match.mandatory_total_count)).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )
            if match.mandatory_total_count > 0
            else Decimal("1.0000")
        )
        computed_prompt_hash = prompt_hash or _build_prompt_hash(request, prompt_template_version)
        idempotency_key = (
            f"{request.application_id}:{match.cv_snapshot_id}:"
            f"{match.requirement_version}:{request.scoring_policy_version}"
        )

        executive_summary = (
            f"{candidate_label} achieved a composite compatibility score of {match.composite_score}% "
            f"({match.match_tier.value.replace('_', ' ').title()}) with {match.mandatory_met_count} of "
            f"{match.mandatory_total_count} mandatory competencies verified in the CV snapshot. "
            f"The candidate demonstrates {cv.total_experience_years} years of documented experience "
            f"and a skill readiness index of {gap.readiness_index_score}% ({gap.readiness_tier.value}). "
            f"They present {gap.critical_cnt} critical, {gap.moderate_cnt} moderate, and {gap.minor_cnt} minor "
            "skill gaps for focused validation during structured interviews."
        )

        return CandidateEvaluation(
            evaluation_id=f"eval-{request.application_id}-v{request.evaluation_version}",
            tenant_id=request.tenant_id,
            application_id=request.application_id,
            match_id=match.match_id,
            gap_report_id=gap.gap_report_id,
            cv_snapshot_id=match.cv_snapshot_id,
            requirement_version=match.requirement_version,
            scoring_policy_version=request.scoring_policy_version,
            evaluation_version=request.evaluation_version,
            status=EvaluationStatus.COMPLETED,
            rank_position=None,
            composite_compatibility_score=match.composite_score,
            match_tier=match.match_tier,
            rank_components_json=RankComponents(
                semantic_composite_score=match.composite_score,
                mandatory_coverage_ratio=mandatory_ratio,
                readiness_index_score=gap.readiness_index_score,
                proficiency_depth_score=match.score_skills,
                rerank_score=match.semantic_cosine_score,
                rerank_alpha=Decimal("0.15"),
                penalty_cap_applied=False,
                penalty_cap_value=None,
                tiebreak_version="1.0.0",
                tiebreak_keys=[
                    match.composite_score,
                    match.mandatory_met_count,
                    gap.readiness_index_score,
                    match.semantic_cosine_score,
                    request.application_id,
                ],
            ),
            candidate_label=candidate_label,
            executive_summary=executive_summary,
            dimension_scores_json=dimension_scores,
            strengths_json=strengths[:5],
            risks_and_flags_json=RisksAndFlags(
                risks=risks,
                verification_flags=verification_flags,
            ),
            proficiency_inferences_json=proficiencies,
            suggested_questions_json=questions,
            evaluation_confidence=eval_confidence,
            confidence_band=conf_band,
            low_confidence_alert_flag=low_conf_alert,
            confidence_reasons=confidence_reasons,
            comparative_delta_attributes=ComparativeDeltaAttributes(
                mandatory_coverage_pct=gap.mandatory_coverage_pct,
                critical_gap_count=gap.critical_cnt,
                moderate_gap_count=gap.moderate_cnt,
                minor_gap_count=gap.minor_cnt,
            ),
            blind_mode_applied=blind_applied,
            blind_policy_version=policy.blind_policy_version if blind_applied else None,
            prompt_model_version=f"{self._model_version}@{prompt_template_version}",
            prompt_hash=computed_prompt_hash,
            reranker_version=self._reranker_version,
            schema_version=self._schema_version,
            human_override_flag=False,
            idempotency_key=idempotency_key,
            locked_at=None,
            created_at=_FIXED_CREATED_AT,
        )
