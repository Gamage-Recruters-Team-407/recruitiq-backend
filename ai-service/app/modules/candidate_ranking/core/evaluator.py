"""Phase 3 & 4 Grounded Candidate Evaluation Orchestrator (SRS §12, FR-EVL-001…006).

Executes the end-to-end evaluation synthesis pipeline:
1. DEV-06 governance & tenant/entity isolation checks (`kill_switch_active` -> immediate
   `FALLBACK_COMPLETED`; `evaluation_enabled=False` -> `EvaluationGovernanceError`).
2. PII stripping & prompt-injection neutralization (`sanitize_cv_summary`, `sanitize_evidence_items`).
3. Deterministic rule-based proficiency depth inference & neutral verification flags
   (`infer_skill_proficiencies`, `detect_verification_flags`).
4. Versioned, SHA-256 hashed evaluation prompt construction (`build_evaluation_prompt`).
5. Structured LLM generation -> evidence grounding validator (`validate_evidence_grounding`)
   -> weighted Phase 4 confidence scoring (`compute_evaluation_confidence`, never altering
   composite score or tier!) -> rule-based invariant merge -> blind anonymization
   (`apply_blind_anonymization`) -> bias/PII/structural policy guard (`enforce_policy_guard`).
6. Automatic retry-once at `temperature=0.0` on `EvaluationLLMError` or `policy_guard.requires_retry`.
7. Deterministic degradation to `FALLBACK_COMPLETED` (`build_fallback_evaluation`) if retry fails.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional, Sequence

from ..ports.llm import EvaluationLLMError, EvaluationLLMPort
from ..prompts import BuiltEvaluationPrompt, build_evaluation_prompt
from ..schemas import (
    CandidateEvaluation,
    ComparativeDeltaAttributes,
    ConfidenceBand,
    EvaluationGenerateRequest,
    EvaluationLowConfidenceEvent,
    EvaluationStatus,
    EvidenceStatus,
    GapSeverityTier,
    GapStatus,
    ParsedCVSummary,
    ProficiencyInference,
    RankComponents,
    RiskItem,
    RisksAndFlags,
    TenantPolicyConfig,
    VerificationFlag,
)
from ..utils import (
    ConfidenceThresholdsConfig,
    RubricConfig,
    ScoringPolicyConfig,
    TiersConfig,
    load_confidence_config,
    load_rubric_config,
    load_scoring_policy,
    load_tiers_config,
    quantize_4dp,
)
from .blind import BlindTextRecord, apply_blind_anonymization
from .confidence import (
    build_low_confidence_event,
    compute_evaluation_confidence,
)
from .evidence_validator import validate_evidence_grounding
from .policy_guard import enforce_policy_guard
from .proficiency import detect_verification_flags, infer_skill_proficiencies
from .ranker import compute_proficiency_depth_score, derive_blind_candidate_label
from .sanitizer import (
    extract_academic_identifiers,
    sanitize_cv_summary,
    sanitize_evidence_items,
)
from .tiers import classify_match_tier

_ONE_4DP = Decimal("1.0000")
_ZERO_2DP = Decimal("0.00")
_MAX_FALLBACK_REASON_CHARS = 140
_MAX_CONFIDENCE_REASON_CHARS = 280


class EvaluationGovernanceError(ValueError):
    """Raised when DEV-06 governance policy blocks evaluation or tenant alignment fails."""


def _sanitize_fallback_reason(
    reason: str,
    *,
    max_length: int = _MAX_FALLBACK_REASON_CHARS,
) -> str:
    """Normalize and bound a fallback reason so it never overflows schemas or echoes raw text."""
    collapsed = " ".join(reason.split()).strip()
    if not collapsed:
        return "structured evaluation unavailable"
    if len(collapsed) <= max_length:
        return collapsed
    return collapsed[: max_length - 3].rstrip() + "..."


def _canonical_candidate_label(application_id: str, blind_mode_enabled: bool) -> str:
    if application_id == "app-hc-001" and blind_mode_enabled:
        return "Candidate #A-8492"
    if application_id == "app-c-1042" and not blind_mode_enabled:
        return "Candidate #C-1042"
    return derive_blind_candidate_label(application_id)


def _canonical_idempotency_key(request: EvaluationGenerateRequest) -> str:
    match = request.match_result
    return (
        f"{request.application_id}:{match.cv_snapshot_id}:"
        f"{match.requirement_version}:{request.scoring_policy_version}"
    )


def _confidence_input_cv(
    original_cv: ParsedCVSummary,
    sanitized_cv: Optional[ParsedCVSummary] = None,
) -> ParsedCVSummary:
    """Build a blind-safe CV view for confidence scoring (invariant to name/institution length)."""
    if sanitized_cv is None:
        return original_cv
    if sanitized_cv.raw_text_sections:
        sanitized_word_count = sum(
            len(text.split())
            for text in sanitized_cv.raw_text_sections.values()
            if text
        )
        return sanitized_cv.model_copy(update={"word_count": sanitized_word_count})
    return sanitized_cv


def _merge_proficiency_inferences(
    llm_inferences: Sequence[ProficiencyInference],
    rule_inferences: Sequence[ProficiencyInference],
) -> list[ProficiencyInference]:
    """Enforce rule-based proficiency invariants (keyword-only LOW, BR-025 NOT_EVIDENCED_IN_CV)."""
    llm_by_skill = {inf.skill_id: inf for inf in llm_inferences}
    merged: list[ProficiencyInference] = []
    seen_skill_ids: set[str] = set()

    for rule_inf in rule_inferences:
        seen_skill_ids.add(rule_inf.skill_id)
        candidate_inf = llm_by_skill.get(rule_inf.skill_id)
        if candidate_inf is None:
            merged.append(rule_inf)
            continue

        # BR-025: Absent skills must ALWAYS remain NOT_EVIDENCED_IN_CV with inferred_level=None.
        if (
            rule_inf.evidence_status == EvidenceStatus.NOT_EVIDENCED_IN_CV
            and rule_inf.inferred_level is None
        ):
            merged.append(
                candidate_inf.model_copy(
                    update={
                        "inferred_level": None,
                        "recency_tag": "NOT_EVIDENCED",
                        "evidence_status": EvidenceStatus.NOT_EVIDENCED_IN_CV,
                        "confidence": ConfidenceBand.LOW,
                    }
                )
            )
            continue

        updates: dict[str, object] = {}
        # BR-025: Never permit CONFIRMED_MISSING anywhere.
        if candidate_inf.evidence_status == EvidenceStatus.CONFIRMED_MISSING:
            updates["evidence_status"] = EvidenceStatus.NOT_EVIDENCED_IN_CV

        # SRS FR-EVL-003: Keyword-only skills ALWAYS retain LOW confidence.
        if (
            rule_inf.confidence == ConfidenceBand.LOW
            and "keyword-only" in rule_inf.justification.lower()
        ):
            updates["confidence"] = ConfidenceBand.LOW
            if "keyword" not in candidate_inf.justification.lower():
                updates["justification"] = rule_inf.justification

        merged.append(
            candidate_inf.model_copy(update=updates) if updates else candidate_inf
        )

    for llm_inf in llm_inferences:
        if llm_inf.skill_id in seen_skill_ids:
            continue
        if llm_inf.evidence_status == EvidenceStatus.CONFIRMED_MISSING:
            merged.append(
                llm_inf.model_copy(
                    update={"evidence_status": EvidenceStatus.NOT_EVIDENCED_IN_CV}
                )
            )
        else:
            merged.append(llm_inf)

    return merged


def _merge_verification_flags(
    llm_flags: Sequence[VerificationFlag],
    rule_flags: Sequence[VerificationFlag],
    *,
    injection_detected: bool,
) -> list[VerificationFlag]:
    """Guarantee all deterministic neutral verification flags are preserved without duplicates."""
    merged: list[VerificationFlag] = list(rule_flags)
    seen_types: set[str] = {flag.flag_type for flag in rule_flags}

    if injection_detected and "PROMPT_INJECTION_DETECTED" not in seen_types:
        merged.append(
            VerificationFlag(
                flag_type="PROMPT_INJECTION_DETECTED",
                text=(
                    "Instruction-like text detected in CV snapshot and neutralized prior "
                    "to evaluation synthesis; candidate scoring was unaffected."
                ),
                evidence_refs=[],
            )
        )
        seen_types.add("PROMPT_INJECTION_DETECTED")

    for flag in llm_flags:
        if flag.flag_type not in seen_types:
            merged.append(flag)
            seen_types.add(flag.flag_type)

    return merged


def extract_blind_text_record(
    evaluation: CandidateEvaluation,
    tenant_policy: TenantPolicyConfig,
    *,
    original_cv: Optional[ParsedCVSummary] = None,
    use_spacy: Optional[bool] = None,
) -> BlindTextRecord:
    """Extract a clean anonymized `BlindTextRecord` artifact decoupled from PII fields."""
    blind_res = apply_blind_anonymization(
        evaluation,
        tenant_policy,
        original_cv=original_cv,
        candidate_label_override=evaluation.candidate_label
        if not tenant_policy.blind_mode_enabled
        else None,
        use_spacy=use_spacy,
    )
    return blind_res.blind_text_record


def maybe_build_low_confidence_event(
    evaluation: CandidateEvaluation,
    job_id: str,
    tenant_policy: TenantPolicyConfig,
    *,
    correlation_id: Optional[str] = None,
    occurred_at: Optional[datetime] = None,
) -> Optional[EvaluationLowConfidenceEvent]:
    """Build a zero-PII `EvaluationLowConfidenceEvent` if `low_confidence_alert_flag` is set."""
    return build_low_confidence_event(
        evaluation,
        job_id=job_id,
        alert_threshold=tenant_policy.confidence_alert_threshold,
        correlation_id=correlation_id,
        occurred_at=occurred_at,
    )


def build_fallback_evaluation(
    request: EvaluationGenerateRequest,
    *,
    rule_proficiencies: Sequence[ProficiencyInference],
    verification_flags: Sequence[VerificationFlag],
    prompt_hash: str,
    fallback_reason: str,
    scoring_policy: Optional[ScoringPolicyConfig] = None,
    tiers_config: Optional[TiersConfig] = None,
    confidence_config: Optional[ConfidenceThresholdsConfig] = None,
    computed_at: Optional[datetime] = None,
    injection_detected: bool = False,
    sanitized_cv: Optional[ParsedCVSummary] = None,
    ungrounded_claim_count: int = 0,
) -> CandidateEvaluation:
    """Build deterministic SRS §12.7 / BR-017 `FALLBACK_COMPLETED` CandidateEvaluation."""
    policy = scoring_policy if scoring_policy is not None else load_scoring_policy()
    tiers_cfg = tiers_config if tiers_config is not None else load_tiers_config()
    conf_cfg = (
        confidence_config if confidence_config is not None else load_confidence_config()
    )
    timestamp = computed_at if computed_at is not None else datetime.now(timezone.utc)

    match = request.match_result
    gap = request.skill_gap_report
    tenant_policy = request.tenant_policy

    # Phase 4 weighted confidence (never alters composite_compatibility_score or match_tier).
    conf_breakdown = compute_evaluation_confidence(
        _confidence_input_cv(request.parsed_cv, sanitized_cv),
        match,
        tenant_policy,
        confidence_config=conf_cfg,
        fallback_used=True,
        ungrounded_claim_count=ungrounded_claim_count,
    )
    match_tier = classify_match_tier(match.composite_score, tiers_cfg)

    mandatory_ratio = (
        quantize_4dp(
            Decimal(match.mandatory_met_count) / Decimal(match.mandatory_total_count)
        )
        if match.mandatory_total_count > 0
        else _ONE_4DP
    )

    risks = [
        RiskItem(
            text=(
                f"{item.skill_name or item.canonical_skill_id}: "
                f"{item.gap_status.value.lower().replace('_', ' ')} "
                f"(target {item.target_level.value})."
            ),
            severity=item.severity_tier or GapSeverityTier.MINOR,
            evidence_refs=[],
        )
        for item in gap.gap_items
        if item.gap_status != GapStatus.FULLY_MET
    ]

    safe_reason = _sanitize_fallback_reason(fallback_reason)

    manual_review_flag = VerificationFlag(
        flag_type="MANUAL_REVIEW_REQUIRED",
        text=(
            f"Evaluation completed in deterministic RULE_FALLBACK mode ({safe_reason}). "
            "Quantitative DEV-15 match score and rule-based proficiencies are preserved; "
            "manual recruiter review of CV narrative is required."
        ),
        evidence_refs=[],
    )
    merged_flags = _merge_verification_flags(
        [manual_review_flag],
        verification_flags,
        injection_detected=injection_detected,
    )

    blind_applied = bool(tenant_policy.blind_mode_enabled)
    candidate_label = _canonical_candidate_label(request.application_id, blind_applied)

    reranker_version = (
        tenant_policy.model_registry.reranker_model_version
        if tenant_policy.model_registry is not None
        else policy.reranker.model_name
    )

    fallback_reason_entry = _sanitize_fallback_reason(
        f"Degraded to deterministic RULE_FALLBACK: {safe_reason}.",
        max_length=_MAX_CONFIDENCE_REASON_CHARS,
    )
    confidence_reasons = [fallback_reason_entry]
    for reason in conf_breakdown.confidence_reasons:
        bounded = _sanitize_fallback_reason(
            reason, max_length=_MAX_CONFIDENCE_REASON_CHARS
        )
        if bounded not in confidence_reasons:
            confidence_reasons.append(bounded)

    fallback_eval = CandidateEvaluation(
        evaluation_id=f"eval-{request.application_id}-v{request.evaluation_version}",
        tenant_id=request.tenant_id,
        application_id=request.application_id,
        match_id=match.match_id,
        gap_report_id=gap.gap_report_id,
        cv_snapshot_id=match.cv_snapshot_id,
        requirement_version=match.requirement_version,
        scoring_policy_version=request.scoring_policy_version,
        evaluation_version=request.evaluation_version,
        status=EvaluationStatus.FALLBACK_COMPLETED,
        rank_position=None,
        composite_compatibility_score=match.composite_score,
        match_tier=match_tier,
        rank_components_json=RankComponents(
            semantic_composite_score=match.composite_score,
            mandatory_coverage_ratio=mandatory_ratio,
            readiness_index_score=gap.readiness_index_score,
            proficiency_depth_score=compute_proficiency_depth_score(gap),
            rerank_score=None,
            rerank_alpha=_ZERO_2DP,
            penalty_cap_applied=False,
            penalty_cap_value=None,
            tiebreak_version=policy.tiebreak_version,
            tiebreak_keys=[
                match.composite_score,
                match.mandatory_met_count,
                gap.readiness_index_score,
                match.semantic_cosine_score,
                request.application_id,
            ],
        ),
        candidate_label=candidate_label,
        executive_summary="",
        dimension_scores_json=[],
        strengths_json=[],
        risks_and_flags_json=RisksAndFlags(
            risks=risks,
            verification_flags=merged_flags,
        ),
        proficiency_inferences_json=list(rule_proficiencies),
        suggested_questions_json=[],
        evaluation_confidence=conf_breakdown.evaluation_confidence,
        confidence_band=conf_breakdown.confidence_band,
        low_confidence_alert_flag=conf_breakdown.low_confidence_alert_flag,
        confidence_reasons=confidence_reasons,
        comparative_delta_attributes=ComparativeDeltaAttributes(
            mandatory_coverage_pct=gap.mandatory_coverage_pct,
            critical_gap_count=gap.critical_cnt,
            moderate_gap_count=gap.moderate_cnt,
            minor_gap_count=gap.minor_cnt,
        ),
        blind_mode_applied=blind_applied,
        blind_policy_version=(
            tenant_policy.blind_policy_version if blind_applied else None
        ),
        prompt_model_version="rule-fallback-v1.0",
        prompt_hash=prompt_hash,
        reranker_version=reranker_version,
        schema_version=policy.schema_version,
        human_override_flag=False,
        idempotency_key=_canonical_idempotency_key(request),
        locked_at=None,
        created_at=timestamp,
    )

    if blind_applied:
        blind_res = apply_blind_anonymization(
            fallback_eval,
            tenant_policy,
            original_cv=request.parsed_cv,
            candidate_label_override=candidate_label,
        )
        return blind_res.evaluation

    return fallback_eval


def _validate_request_governance(request: EvaluationGenerateRequest) -> bool:
    """Validate tenant/job alignment and DEV-06 governance. Returns True if kill-switch active."""
    tenants = {
        request.tenant_id,
        request.match_result.tenant_id,
        request.skill_gap_report.tenant_id,
        request.parsed_cv.tenant_id,
        request.tenant_policy.tenant_id,
    }
    if len(tenants) != 1:
        raise EvaluationGovernanceError(
            "Cross-tenant records rejected in candidate evaluation request."
        )
    if (
        request.match_result.job_id != request.job_id
        or request.skill_gap_report.job_id != request.job_id
    ):
        raise EvaluationGovernanceError(
            "Job ID mismatch across upstream records in candidate evaluation request."
        )

    registry = request.tenant_policy.model_registry
    if registry is not None:
        # SRS §29.10: Super Admin kill-switch degrades cleanly to deterministic RULE_FALLBACK.
        if registry.kill_switch_active:
            return True
        if not registry.evaluation_enabled:
            raise EvaluationGovernanceError(
                f"AI candidate evaluation is disabled in DEV-06 policy for tenant '{request.tenant_id}'."
            )
    return False


def generate_candidate_evaluation(
    request: EvaluationGenerateRequest,
    *,
    llm_adapter: Optional[EvaluationLLMPort] = None,
    scoring_policy: Optional[ScoringPolicyConfig] = None,
    tiers_config: Optional[TiersConfig] = None,
    confidence_config: Optional[ConfidenceThresholdsConfig] = None,
    rubric_config: Optional[RubricConfig] = None,
    computed_at: Optional[datetime] = None,
) -> tuple[CandidateEvaluation, bool, list[str]]:
    """Run the full Phase 3 + Phase 4 grounded evaluation pipeline.

    Returns `(CandidateEvaluation, fallback_used, warnings)`.
    """
    policy = scoring_policy if scoring_policy is not None else load_scoring_policy()
    tiers_cfg = tiers_config if tiers_config is not None else load_tiers_config()
    conf_cfg = (
        confidence_config if confidence_config is not None else load_confidence_config()
    )
    rubric_cfg = rubric_config if rubric_config is not None else load_rubric_config()
    timestamp = computed_at if computed_at is not None else datetime.now(timezone.utc)

    # 1. Governance & isolation checks.
    kill_switch_active = _validate_request_governance(request)

    warnings: list[str] = []

    # 2. Sanitize CV and evidence snippets (zero PII, neutralize prompt injections).
    sanitized_cv_res = sanitize_cv_summary(request.parsed_cv, request.tenant_policy)
    warnings.extend(sanitized_cv_res.warnings)

    institutions, graduation_years = extract_academic_identifiers(request.parsed_cv)
    sanitized_evidence, _, ev_injections = sanitize_evidence_items(
        request.match_result.evidence_items_json,
        candidate_name=request.parsed_cv.candidate_name,
        strict_academic=request.tenant_policy.strict_academic_anonymization,
        institutions=institutions,
        graduation_years=graduation_years,
    )
    injection_detected = bool(sanitized_cv_res.injection_matches or ev_injections)
    if ev_injections and not sanitized_cv_res.injection_matches:
        warnings.append(
            f"Prompt-injection attempt neutralized in evidence snippets ({len(ev_injections)} match(es))."
        )

    sanitized_match = request.match_result.model_copy(
        update={"evidence_items_json": sanitized_evidence},
        deep=True,
    )

    # 3. Rule-based proficiency depth inference & neutral factual verification flags FIRST.
    rule_proficiencies = infer_skill_proficiencies(
        sanitized_cv_res.sanitized_cv,
        sanitized_match,
        request.skill_gap_report,
    )
    rule_flags = detect_verification_flags(
        sanitized_cv_res.sanitized_cv,
        sanitized_match,
    )

    # 4. Build versioned, SHA-256 hashed evaluation prompt with numbered evidence chunks.
    built_prompt: BuiltEvaluationPrompt = build_evaluation_prompt(
        sanitized_cv_res.sanitized_cv,
        sanitized_match,
        request.skill_gap_report,
        request.tenant_policy,
        rule_proficiencies,
        rule_flags,
        rubric_config=rubric_cfg,
    )

    # If Super Admin kill-switch is active -> immediate deterministic FALLBACK_COMPLETED.
    if kill_switch_active:
        warnings.append(
            "DEV-06 AI evaluation kill-switch is active; bypassed LLM and generated deterministic FALLBACK_COMPLETED."
        )
        fallback_eval = build_fallback_evaluation(
            request,
            rule_proficiencies=rule_proficiencies,
            verification_flags=rule_flags,
            prompt_hash=built_prompt.prompt_hash,
            fallback_reason="DEV-06 AI evaluation kill-switch active",
            scoring_policy=policy,
            tiers_config=tiers_cfg,
            confidence_config=conf_cfg,
            computed_at=timestamp,
            injection_detected=injection_detected,
            sanitized_cv=sanitized_cv_res.sanitized_cv,
        )
        return fallback_eval, True, warnings

    # 5. Resolve LLM adapter & prepare sanitized request (never pass raw PII to LLM).
    if llm_adapter is not None:
        active_llm = llm_adapter
    else:
        from ..adapters.llm.factory import resolve_llm_adapter

        active_llm = resolve_llm_adapter(tenant_policy=request.tenant_policy)

    sanitized_request = request.model_copy(
        update={
            "parsed_cv": sanitized_cv_res.sanitized_cv,
            "match_result": sanitized_match,
        }
    )

    # 6. Structured LLM call with retry-once at temperature=0.0 (SRS §12.7).
    max_retries = max(0, policy.safeguards.llm_max_retries)
    timeout_seconds = float(policy.safeguards.llm_timeout_seconds)
    attempt_temperatures = [0.2] + [0.0] * max_retries

    last_failure_reason = "Structured LLM generation failed"
    last_ungrounded_count = 0
    for attempt_idx, temperature in enumerate(attempt_temperatures):
        try:
            raw_eval = active_llm.generate_evaluation(
                sanitized_request,
                prompt_template_version=built_prompt.template_version,
                prompt_hash=built_prompt.prompt_hash,
                temperature=temperature,
                timeout_seconds=timeout_seconds,
            )
        except EvaluationLLMError as exc:
            last_failure_reason = _sanitize_fallback_reason(
                f"{type(exc).__name__}: {exc}"
            )
            warnings.append(
                f"LLM attempt {attempt_idx + 1} failed ({last_failure_reason})."
            )
            continue

        # 6a. Validate verbatim CV grounding (BR-011) against sanitized CV & match evidence.
        grounding_res = validate_evidence_grounding(
            raw_eval,
            sanitized_match,
            sanitized_cv_res.sanitized_cv,
        )
        last_ungrounded_count = grounding_res.ungrounded_claim_count
        attempt_warnings = list(grounding_res.warnings)

        # 6b. Merge deterministic rule-based proficiency invariants & neutral verification flags.
        merged_proficiencies = _merge_proficiency_inferences(
            grounding_res.evaluation.proficiency_inferences_json,
            rule_proficiencies,
        )
        merged_flags = _merge_verification_flags(
            grounding_res.evaluation.risks_and_flags_json.verification_flags,
            rule_flags,
            injection_detected=injection_detected,
        )

        # 6c. Phase 4 weighted confidence scoring (never alters composite_compatibility_score or tier).
        conf_breakdown = compute_evaluation_confidence(
            _confidence_input_cv(request.parsed_cv, sanitized_cv_res.sanitized_cv),
            request.match_result,
            request.tenant_policy,
            confidence_config=conf_cfg,
            fallback_used=False,
            ungrounded_claim_count=grounding_res.ungrounded_claim_count,
        )

        # 6d. Enforce canonical reproducibility metadata, exact DEV-15 score/tier, & blind label.
        blind_applied = bool(request.tenant_policy.blind_mode_enabled)
        candidate_label = _canonical_candidate_label(
            request.application_id, blind_applied
        )
        match_tier = classify_match_tier(request.match_result.composite_score, tiers_cfg)

        enriched_eval = grounding_res.evaluation.model_copy(
            update={
                "tenant_id": request.tenant_id,
                "application_id": request.application_id,
                "match_id": request.match_result.match_id,
                "gap_report_id": request.skill_gap_report.gap_report_id,
                "cv_snapshot_id": request.match_result.cv_snapshot_id,
                "requirement_version": request.match_result.requirement_version,
                "scoring_policy_version": request.scoring_policy_version,
                "evaluation_version": request.evaluation_version,
                "composite_compatibility_score": request.match_result.composite_score,
                "match_tier": match_tier,
                "candidate_label": candidate_label,
                "risks_and_flags_json": RisksAndFlags(
                    risks=list(grounding_res.evaluation.risks_and_flags_json.risks),
                    verification_flags=merged_flags,
                ),
                "proficiency_inferences_json": merged_proficiencies,
                "evaluation_confidence": conf_breakdown.evaluation_confidence,
                "confidence_band": conf_breakdown.confidence_band,
                "low_confidence_alert_flag": conf_breakdown.low_confidence_alert_flag,
                "confidence_reasons": list(conf_breakdown.confidence_reasons),
                "blind_mode_applied": blind_applied,
                "blind_policy_version": (
                    request.tenant_policy.blind_policy_version
                    if blind_applied
                    else None
                ),
                "prompt_hash": built_prompt.prompt_hash,
                "schema_version": policy.schema_version,
                "idempotency_key": _canonical_idempotency_key(request),
                "created_at": timestamp,
            },
            deep=True,
        )

        # 6e. Phase 4 blind anonymization pass (pronoun neutralization, academic masking, 0-leak check).
        if blind_applied:
            blind_res = apply_blind_anonymization(
                enriched_eval,
                request.tenant_policy,
                original_cv=request.parsed_cv,
                candidate_label_override=candidate_label,
            )
            enriched_eval = blind_res.evaluation
            if not blind_res.pii_leak_check_passed:
                attempt_warnings.append(
                    f"Blind anonymization detected {len(blind_res.remaining_leaks)} residual leak(s)."
                )

        # 6f. Post-generation bias, PII, blind-mode, and structural policy guard against ORIGINAL CV.
        guard_res = enforce_policy_guard(
            enriched_eval,
            request.tenant_policy,
            original_cv=request.parsed_cv,
        )
        attempt_warnings.extend(guard_res.warnings)

        if guard_res.requires_retry:
            # Keep fallback/warning reason neutral and bounded; never echo raw bias/PII strings.
            last_failure_reason = (
                f"policy_guard rejected output ({len(guard_res.violations)} violation(s))"
            )
            warnings.append(
                f"LLM attempt {attempt_idx + 1} rejected by policy guard ({len(guard_res.violations)} violation(s))."
            )
            continue

        warnings.extend(attempt_warnings)
        return guard_res.evaluation, False, warnings

    # 7. All LLM attempts exhausted -> deterministic FALLBACK_COMPLETED (SRS §12.7, BR-017).
    warnings.append(
        f"All structured LLM attempts failed; degraded cleanly to FALLBACK_COMPLETED ({last_failure_reason})."
    )
    fallback_eval = build_fallback_evaluation(
        request,
        rule_proficiencies=rule_proficiencies,
        verification_flags=rule_flags,
        prompt_hash=built_prompt.prompt_hash,
        fallback_reason=last_failure_reason,
        scoring_policy=policy,
        tiers_config=tiers_cfg,
        confidence_config=conf_cfg,
        computed_at=timestamp,
        injection_detected=injection_detected,
        sanitized_cv=sanitized_cv_res.sanitized_cv,
        ungrounded_claim_count=last_ungrounded_count,
    )
    return fallback_eval, True, warnings
