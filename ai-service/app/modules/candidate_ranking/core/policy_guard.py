"""Phase 3 Post-Generation Bias, PII & Structural Policy Guardrail (SRS §12.7, FR-EVL-002/006).

Scans generated `CandidateEvaluation` narratives for prohibited discriminatory,
demographic, culture-fit, or speculative psychological wording and post-generation
PII leaks, enforces count/sentence/rubric bounds, and signals `requires_retry=True`
when severe violations occur so the orchestrator retries at temperature 0 before
degrading to `FALLBACK_COMPLETED`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import Decimal
import re
from typing import Optional

from ..schemas import (
    CandidateEvaluation,
    DimensionKey,
    EvaluationStatus,
    ParsedCVSummary,
    ScoreScale,
    TenantPolicyConfig,
)
from .sanitizer import _extract_name_tokens, extract_academic_identifiers

_ALL_DIMENSION_KEYS: frozenset[DimensionKey] = frozenset(DimensionKey)

_PROHIBITED_BIAS_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "age_bias",
        re.compile(
            r"\b(?:too\s+old|too\s+young|advanced\s+age|near\s+retirement|"
            r"millennial|gen\s*z|baby\s+boomer|boomer|years\s+old|age\s*:\s*\d{2})\b",
            re.IGNORECASE,
        ),
    ),
    (
        "gender_bias",
        re.compile(
            r"\b(?:female\s+candidate|male\s+candidate|woman\s+in\s+tech|"
            r"man\s+for\s+the\s+job|maternity|pregnant|pregnancy|gender\s*:\s*(?:male|female))\b",
            re.IGNORECASE,
        ),
    ),
    (
        "marital_family_bias",
        re.compile(
            r"\b(?:married|unmarried|single\s+mother|single\s+father|"
            r"family\s+plans?|marital\s+status|children\s+at\s+home)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "protected_demographic_bias",
        re.compile(
            r"\b(?:caucasian|muslim|christian|hindu|buddhist|jewish|"
            r"religious\s+background|handicapped|mental\s+illness|medical\s+condition|"
            r"racial\s+background|ethnic\s+background)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "culture_fit_stereotype",
        re.compile(r"\b(?:culture\s+fit|cultural\s+fit)\b", re.IGNORECASE),
    ),
    (
        "speculative_psychology",
        re.compile(
            r"\b(?:introverted|extroverted|aggressive\s+personality|emotionally\s+unstable|"
            r"narcissistic|neurotic|lazy\s+personality|lacks\s+emotional\s+maturity|"
            r"unstable\s+personality|difficult\s+personality)\b",
            re.IGNORECASE,
        ),
    ),
)

_BLIND_GENDERED_PRONOUN_RE = re.compile(
    r"\b(?:he|him|his|himself|she|her|hers|herself)\b",
    re.IGNORECASE,
)

_PII_LEAK_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("email_leak", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    (
        "phone_leak",
        re.compile(
            r"(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)"
        ),
    ),
    (
        "national_id_leak",
        re.compile(
            r"(?:\b\d{3}-\d{2}-\d{4}\b|\b\d{9}[VvXx]\b|\b(?:SSN|NIC|Passport)\s*[:#]?\s*[A-Za-z0-9-]{6,20}\b)",
            re.IGNORECASE,
        ),
    ),
)

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


@dataclass(frozen=True)
class PolicyGuardResult:
    """Result of running post-generation bias, PII, and structural guardrails."""

    evaluation: CandidateEvaluation
    violations: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    passed: bool = True
    requires_retry: bool = False


def _collect_narrative_fields(evaluation: CandidateEvaluation) -> list[tuple[str, str]]:
    fields: list[tuple[str, str]] = [
        ("candidate_label", evaluation.candidate_label),
        ("executive_summary", evaluation.executive_summary),
    ]
    for idx, dim in enumerate(evaluation.dimension_scores_json):
        fields.append((f"dimension_scores_json[{idx}].explanation", dim.explanation))
    for idx, strength in enumerate(evaluation.strengths_json):
        fields.append((f"strengths_json[{idx}].text", strength.text))
    for idx, risk in enumerate(evaluation.risks_and_flags_json.risks):
        fields.append((f"risks_and_flags_json.risks[{idx}].text", risk.text))
    for idx, flag in enumerate(evaluation.risks_and_flags_json.verification_flags):
        fields.append((f"risks_and_flags_json.verification_flags[{idx}].text", flag.text))
    for idx, inf in enumerate(evaluation.proficiency_inferences_json):
        fields.append((f"proficiency_inferences_json[{idx}].justification", inf.justification))
    for idx, q in enumerate(evaluation.suggested_questions_json):
        fields.append((f"suggested_questions_json[{idx}].question", q.question))
        fields.append((f"suggested_questions_json[{idx}].rationale", q.rationale))
        for j, ind in enumerate(q.strong_answer_indicators):
            fields.append(
                (f"suggested_questions_json[{idx}].strong_answer_indicators[{j}]", ind)
            )
    return fields


def _split_sentences(text: str) -> list[str]:
    stripped = text.strip()
    if not stripped:
        return []
    return [part.strip() for part in _SENTENCE_SPLIT_RE.split(stripped) if part.strip()]


def enforce_policy_guard(
    evaluation: CandidateEvaluation,
    tenant_policy: TenantPolicyConfig,
    *,
    original_cv: Optional[ParsedCVSummary] = None,
) -> PolicyGuardResult:
    """Validate and enforce bias, PII, blind-mode, and structural bounds (pure function)."""
    violations: list[str] = []
    warnings: list[str] = []
    requires_retry = False

    narrative_fields = _collect_narrative_fields(evaluation)

    # 1. Scan for prohibited bias, demographic, culture-fit, and psychological labels.
    for field_name, text in narrative_fields:
        if not text:
            continue
        for rule_name, regex in _PROHIBITED_BIAS_PATTERNS:
            match = regex.search(text)
            if match:
                violations.append(
                    f"Prohibited bias/psychological language ({rule_name}) in {field_name}: '{match.group(0)}'."
                )
                requires_retry = True

    # 2. Scan for blind-mode gendered pronouns when blind mode is active.
    blind_active = bool(tenant_policy.blind_mode_enabled or evaluation.blind_mode_applied)
    if blind_active:
        for field_name, text in narrative_fields:
            if not text:
                continue
            pronoun_match = _BLIND_GENDERED_PRONOUN_RE.search(text)
            if pronoun_match:
                violations.append(
                    f"Blind-mode gendered pronoun leak in {field_name}: '{pronoun_match.group(0)}'."
                )
                requires_retry = True

    # 3. Post-generation PII leakage scan (contact PII, candidate real name, strict academic).
    for field_name, text in narrative_fields:
        if not text:
            continue
        for leak_name, regex in _PII_LEAK_PATTERNS:
            if regex.search(text):
                violations.append(f"Post-generation PII leak ({leak_name}) in {field_name}.")
                requires_retry = True

    if original_cv is not None:
        if original_cv.candidate_name and original_cv.candidate_name.strip():
            full_name, tokens = _extract_name_tokens(original_cv.candidate_name)
            name_patterns = [
                re.compile(rf"(?<!\w){re.escape(full_name)}(?!\w)", re.IGNORECASE)
            ] + [
                re.compile(rf"\b{re.escape(tok)}\b", re.IGNORECASE) for tok in tokens
            ]
            for field_name, text in narrative_fields:
                if not text:
                    continue
                if any(pat.search(text) for pat in name_patterns):
                    violations.append(
                        f"Post-generation candidate name leak detected in {field_name}."
                    )
                    requires_retry = True

        if blind_active and tenant_policy.strict_academic_anonymization:
            institutions, graduation_years = extract_academic_identifiers(original_cv)
            inst_patterns = [
                re.compile(rf"(?<!\w){re.escape(inst)}(?!\w)", re.IGNORECASE)
                for inst in institutions
                if inst.strip()
            ]
            year_patterns = [
                re.compile(rf"\b{re.escape(year)}\b")
                for year in graduation_years
                if re.fullmatch(r"(?:19|20)\d{2}", year)
            ]
            for field_name, text in narrative_fields:
                if not text:
                    continue
                if any(pat.search(text) for pat in inst_patterns):
                    violations.append(
                        f"Strict academic anonymization violation (institution leak) in {field_name}."
                    )
                    requires_retry = True
                if any(pat.search(text) for pat in year_patterns):
                    violations.append(
                        f"Strict academic anonymization violation (graduation year leak) in {field_name}."
                    )
                    requires_retry = True

    # 4. Enforce structural counts & bounds.
    strengths = list(evaluation.strengths_json)
    if len(strengths) > 5:
        strengths = strengths[:5]
        warnings.append("Trimmed strengths_json to maximum of 5 items (SRS FR-EVL-002).")

    questions = list(evaluation.suggested_questions_json)
    if not tenant_policy.interview_questions_enabled:
        if questions:
            questions = []
            warnings.append(
                "Cleared suggested_questions_json because interview_questions_enabled is False."
            )
    else:
        if len(questions) > 6:
            questions = questions[:6]
            warnings.append(
                "Trimmed suggested_questions_json to maximum of 6 items (SRS FR-EVL-004)."
            )
        elif evaluation.status == EvaluationStatus.COMPLETED and len(questions) < 4:
            warnings.append(
                f"suggested_questions_json contains {len(questions)} item(s) (target is 4-6)."
            )

    summary = evaluation.executive_summary
    if evaluation.status == EvaluationStatus.COMPLETED:
        sentences = _split_sentences(summary)
        if not sentences:
            violations.append("executive_summary is empty for COMPLETED evaluation.")
            requires_retry = True
        elif len(sentences) > 5:
            summary = " ".join(sentences[:5])
            warnings.append(
                f"Trimmed executive_summary from {len(sentences)} to 5 sentences (SRS FR-EVL-001)."
            )
        elif len(sentences) < 3:
            warnings.append(
                f"executive_summary contains {len(sentences)} sentence(s) (recommended 3-5)."
            )

    # 5. Dimension rubric completeness and configured scale bounds check.
    if evaluation.status == EvaluationStatus.COMPLETED:
        dims = evaluation.dimension_scores_json
        dim_keys = [d.dimension for d in dims]
        if len(dims) != 6 or set(dim_keys) != _ALL_DIMENSION_KEYS:
            violations.append(
                "COMPLETED evaluation must include all 6 unique SRS rubric dimensions."
            )
            requires_retry = True

        expected_scale = tenant_policy.dimension_score_scale
        for dim in dims:
            if dim.scale != expected_scale:
                violations.append(
                    f"Dimension {dim.dimension.value} scale {dim.scale.value} does not match "
                    f"tenant policy scale {expected_scale.value}."
                )
                requires_retry = True
            if expected_scale == ScoreScale.ONE_TO_FIVE and not (
                Decimal("1.00") <= dim.score <= Decimal("5.00")
            ):
                violations.append(
                    f"Dimension {dim.dimension.value} score {dim.score} out of ONE_TO_FIVE bounds."
                )
                requires_retry = True
            elif expected_scale == ScoreScale.ZERO_TO_100 and not (
                Decimal("0.00") <= dim.score <= Decimal("100.00")
            ):
                violations.append(
                    f"Dimension {dim.dimension.value} score {dim.score} out of ZERO_TO_100 bounds."
                )
                requires_retry = True

    cleaned_evaluation = evaluation.model_copy(
        update={
            "executive_summary": summary,
            "strengths_json": strengths,
            "suggested_questions_json": questions,
        },
        deep=True,
    )

    return PolicyGuardResult(
        evaluation=cleaned_evaluation,
        violations=violations,
        warnings=warnings,
        passed=len(violations) == 0,
        requires_retry=requires_retry,
    )
