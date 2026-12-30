"""Phase 4 Blind Screening Anonymization, Pronoun Neutralization & PII Leak Verification.

Implements SRS FR-EVL-006 and AC-015:
- Replaces candidate names with stable anonymous labels (never raw PII).
- Neutralizes gendered pronouns and honorifics without corrupting substrings.
- Masks academic institutions and graduation years when `strict_academic_anonymization=True`.
- Supports optional lazy `spaCy` NER redaction (`en_core_web_sm`) with graceful
  zero-crash fallback when `spacy` is not installed (e.g. `ai-service/.venv`).
- Stores clean anonymized narratives in a separate `BlindTextRecord` artifact
  decoupled from PII presentation fields.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from functools import lru_cache
import os
import re
from typing import Any, Optional, Sequence

from ..schemas import (
    CandidateEvaluation,
    ParsedCVSummary,
    RisksAndFlags,
    TenantPolicyConfig,
)
from .ranker import derive_blind_candidate_label
from .sanitizer import _extract_name_tokens, extract_academic_identifiers

_HIDDEN_BY_POLICY = "Hidden by policy"

_ANONYMOUS_LABEL_RE = re.compile(r"^Candidate #[A-Z]-[A-Z0-9]{3,16}$")

# Whole-word gendered pronoun / honorific rules applied in strict priority order.
_HONORIFIC_REMOVE_RE = re.compile(r"\b(?:Mr|Mrs|Ms|Miss)\.\s*", re.IGNORECASE)

_PRONOUN_RULES: tuple[tuple[re.Pattern[str], str], ...] = (
    # Compound slash forms first
    (re.compile(r"\bhe\s*/\s*she\b", re.IGNORECASE), "they"),
    (re.compile(r"\bshe\s*/\s*he\b", re.IGNORECASE), "they"),
    (re.compile(r"\bhim\s*/\s*her\b", re.IGNORECASE), "them"),
    (re.compile(r"\bher\s*/\s*him\b", re.IGNORECASE), "them"),
    (re.compile(r"\bhis\s*/\s*her\b", re.IGNORECASE), "their"),
    (re.compile(r"\bher\s*/\s*his\b", re.IGNORECASE), "their"),
    # Contractions & subject+auxiliary pairs (preserve natural grammar: "the candidate is/has/was")
    (re.compile(r"\b(?:he|she)'s\b", re.IGNORECASE), "the candidate is"),
    (re.compile(r"\b(?:he|she)\s+is\b", re.IGNORECASE), "the candidate is"),
    (re.compile(r"\b(?:he|she)\s+has\b", re.IGNORECASE), "the candidate has"),
    (re.compile(r"\b(?:he|she)\s+was\b", re.IGNORECASE), "the candidate was"),
    # Reflexives
    (re.compile(r"\b(?:himself|herself)\b", re.IGNORECASE), "themselves"),
    # Standalone possessive
    (re.compile(r"\bhers\b", re.IGNORECASE), "theirs"),
    # Possessive determiners ("her experience" -> "their experience", "his skills" -> "their skills")
    (re.compile(r"\bhis\b", re.IGNORECASE), "their"),
    (re.compile(r"\bher\b(?=\s+[A-Za-z])", re.IGNORECASE), "their"),
    # Object pronouns ("contact her." / "with him")
    (re.compile(r"\b(?:him|her)\b", re.IGNORECASE), "them"),
    # Remaining standalone subject pronouns
    (re.compile(r"\b(?:he|she)\b", re.IGNORECASE), "they"),
)

_GENERIC_ACADEMIC_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(
        r"\bUniversity\s+of\s+[A-Z][A-Za-z&.\-]*(?:\s+(?:of\s+)?[A-Z][A-Za-z&.\-]*){0,5}\b"
    ),
    re.compile(
        r"\b[A-Z][A-Za-z&.\-]*(?:\s+[A-Z][A-Za-z&.\-]*){0,4}\s+"
        r"(?:University|Institute\s+of\s+Technology|Polytechnic|College(?:\s+of\s+[A-Z][A-Za-z&.\-]*)?)\b"
    ),
)

_CONTEXTUAL_GRAD_YEAR_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(graduated\s+in|class\s+of)\s+(?:19|20)\d{2}\b", re.IGNORECASE),
    re.compile(r"\(\s*(?:19|20)\d{2}\s*\)"),
)

_ACADEMIC_ORG_KEYWORDS: tuple[str, ...] = (
    "university",
    "college",
    "institute",
    "school",
    "academy",
    "polytechnic",
)

_SPACY_SAFE_SKIP_TOKENS: frozenset[str] = frozenset(
    {
        "candidate",
        "hidden by policy",
        "sql",
        "dax",
        "python",
        "pandas",
        "power bi",
        "tableau",
        "snowflake",
        "redis",
        "fastapi",
        "postgresql",
        "docker",
        "kubernetes",
        "aws",
        "azure",
        "gcp",
        "medidata",
        "pinnacle",
        "cdisc",
        "sdtm",
        "adam",
        "etl",
        "dbt",
    }
)

_EMAIL_LEAK_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE_LEAK_RE = re.compile(
    r"(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)"
)
_NATIONAL_ID_LEAK_RE = re.compile(
    r"(?:\b\d{3}-\d{2}-\d{4}\b|\b\d{9}[VvXx]\b|\b(?:SSN|NIC|Passport)\s*[:#]?\s*[A-Za-z0-9-]{6,20}\b)",
    re.IGNORECASE,
)
_GENDERED_PRONOUN_LEAK_RE = re.compile(
    r"\b(?:he|him|his|himself|she|her|hers|herself)\b",
    re.IGNORECASE,
)
_HONORIFIC_LEAK_RE = re.compile(r"\b(?:Mr|Mrs|Ms|Miss)\.(?=\s|$)", re.IGNORECASE)


@dataclass(frozen=True)
class BlindTextRecord:
    """Clean anonymized narrative artifact stored separately from PII fields (FR-EVL-006)."""

    evaluation_id: str
    tenant_id: str
    application_id: str
    candidate_label: str
    blind_mode_applied: bool
    blind_policy_version: Optional[str]
    executive_summary: str
    dimension_explanations: tuple[str, ...]
    strengths: tuple[str, ...]
    risks: tuple[str, ...]
    verification_flags: tuple[str, ...]


@dataclass(frozen=True)
class BlindAnonymizationResult:
    """Result of applying blind screening anonymization and PII leak verification."""

    evaluation: CandidateEvaluation
    blind_text_record: BlindTextRecord
    pronouns_neutralized_count: int = 0
    academic_redactions_count: int = 0
    spacy_entities_redacted: int = 0
    pii_leak_check_passed: bool = True
    remaining_leaks: list[str] = field(default_factory=list)


def _match_case(original: str, replacement: str) -> str:
    if original.isupper() and len(original) > 1:
        return replacement.upper()
    if original and original[0].isupper():
        return replacement[0].upper() + replacement[1:]
    return replacement


def neutralize_pronouns(text: str) -> tuple[str, int]:
    """Neutralize gendered pronouns and honorifics cleanly without corrupting substrings."""
    if not text:
        return text, 0

    working = text
    total_count = 0

    working, hon_count = _HONORIFIC_REMOVE_RE.subn("", working)
    total_count += hon_count

    for pattern, replacement in _PRONOUN_RULES:
        def _replace(match: re.Match[str], repl: str = replacement) -> str:
            return _match_case(match.group(0), repl)

        working, count = pattern.subn(_replace, working)
        total_count += count

    return working, total_count


def mask_academic_text(
    text: str,
    *,
    institutions: Sequence[str] = (),
    graduation_years: Sequence[str] = (),
) -> tuple[str, int]:
    """Mask academic institution names and graduation years with `'Hidden by policy'`."""
    if not text:
        return text, 0

    working = text
    redactions = 0

    # 1. Explicit institution names (longest first to prevent partial shadowing).
    sorted_insts = sorted(
        {str(inst).strip() for inst in institutions if str(inst).strip()},
        key=len,
        reverse=True,
    )
    for inst in sorted_insts:
        pattern = re.compile(rf"(?<!\w){re.escape(inst)}(?!\w)", re.IGNORECASE)
        working, count = pattern.subn(_HIDDEN_BY_POLICY, working)
        redactions += count

    # 2. Generic university / college / institute phrases.
    for pattern in _GENERIC_ACADEMIC_PATTERNS:
        def _mask_inst(match: re.Match[str]) -> str:
            if _HIDDEN_BY_POLICY.lower() in match.group(0).lower():
                return match.group(0)
            return _HIDDEN_BY_POLICY

        matches = [
            m for m in pattern.finditer(working)
            if _HIDDEN_BY_POLICY.lower() not in m.group(0).lower()
        ]
        if matches:
            working = pattern.sub(_mask_inst, working)
            redactions += len(matches)

    # 3. Explicit graduation years from education_entries.
    for year in graduation_years:
        year_str = str(year).strip()
        if re.fullmatch(r"(?:19|20)\d{2}", year_str):
            pattern = re.compile(rf"\b{re.escape(year_str)}\b")
            working, count = pattern.subn(_HIDDEN_BY_POLICY, working)
            redactions += count

    # 4. Contextual graduation year expressions ("graduated in 2018", "(2018)").
    working, ctx_count = _CONTEXTUAL_GRAD_YEAR_PATTERNS[0].subn(
        rf"\1 {_HIDDEN_BY_POLICY}", working
    )
    redactions += ctx_count

    working, paren_count = _CONTEXTUAL_GRAD_YEAR_PATTERNS[1].subn(
        f"({_HIDDEN_BY_POLICY})", working
    )
    redactions += paren_count

    return working, redactions


@lru_cache(maxsize=1)
def _load_spacy_model() -> Optional[Any]:
    """Lazily import `spacy` and load `en_core_web_sm` if installed; otherwise return None."""
    try:
        import spacy  # type: ignore[import-not-found]

        return spacy.load("en_core_web_sm")
    except Exception:
        return None


def _spacy_enabled(use_spacy: Optional[bool]) -> bool:
    if use_spacy is not None:
        return bool(use_spacy)
    return os.getenv("BLIND_USE_SPACY", "false").strip().lower() in {
        "1",
        "true",
        "yes",
    }


def redact_entities_with_spacy(
    text: str,
    *,
    strict_academic: bool = False,
    use_spacy: Optional[bool] = None,
) -> tuple[str, int]:
    """Optional lazy `spaCy` NER redaction pass with graceful zero-crash fallback."""
    if not text or not _spacy_enabled(use_spacy):
        return text, 0

    nlp = _load_spacy_model()
    if nlp is None:
        return text, 0

    doc = nlp(text)
    spans_to_replace: list[tuple[int, int, str]] = []

    for ent in doc.ents:
        ent_text = ent.text.strip()
        ent_lower = ent_text.lower()
        if not ent_text or ent_lower in _SPACY_SAFE_SKIP_TOKENS:
            continue
        if ent_text.startswith("Candidate #") or _HIDDEN_BY_POLICY.lower() in ent_lower:
            continue

        if ent.label_ == "PERSON":
            # Avoid corrupting purely numeric/acronym tokens that small NER occasionally mislabels.
            if len(ent_text) < 3 or ent_text.isupper():
                continue
            spans_to_replace.append((ent.start_char, ent.end_char, "the candidate"))
        elif strict_academic and ent.label_ == "ORG":
            if any(kw in ent_lower for kw in _ACADEMIC_ORG_KEYWORDS):
                spans_to_replace.append((ent.start_char, ent.end_char, _HIDDEN_BY_POLICY))

    if not spans_to_replace:
        return text, 0

    # Replace right-to-left so earlier offsets stay intact.
    working = text
    for start_char, end_char, replacement in sorted(
        spans_to_replace, key=lambda item: item[0], reverse=True
    ):
        working = working[:start_char] + replacement + working[end_char:]

    return working, len(spans_to_replace)


def _redact_candidate_name_text(
    text: str,
    candidate_name: Optional[str],
) -> tuple[str, int]:
    if not text or not candidate_name or not candidate_name.strip():
        return text, 0

    working = text
    count = 0
    full_name, tokens = _extract_name_tokens(candidate_name)
    if full_name:
        full_re = re.compile(rf"(?<!\w){re.escape(full_name)}(?!\w)", re.IGNORECASE)
        working, c = full_re.subn("the candidate", working)
        count += c
    for token in tokens:
        tok_re = re.compile(rf"\b{re.escape(token)}\b", re.IGNORECASE)
        working, c = tok_re.subn("the candidate", working)
        count += c
    return working, count


def _collect_evaluation_text_fields(
    evaluation: CandidateEvaluation,
) -> list[tuple[str, str]]:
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


def verify_no_pii_leaks(
    evaluation: CandidateEvaluation,
    *,
    original_cv: Optional[ParsedCVSummary] = None,
    strict_academic: bool = False,
) -> list[str]:
    """Verify ALL narrative fields of `evaluation` contain zero PII or blind-mode leaks."""
    leaks: list[str] = []
    fields = _collect_evaluation_text_fields(evaluation)

    name_patterns: list[re.Pattern[str]] = []
    inst_patterns: list[re.Pattern[str]] = []
    year_patterns: list[re.Pattern[str]] = []

    if original_cv is not None:
        if original_cv.candidate_name and original_cv.candidate_name.strip():
            full_name, tokens = _extract_name_tokens(original_cv.candidate_name)
            if full_name:
                name_patterns.append(
                    re.compile(rf"(?<!\w){re.escape(full_name)}(?!\w)", re.IGNORECASE)
                )
            for tok in tokens:
                name_patterns.append(re.compile(rf"\b{re.escape(tok)}\b", re.IGNORECASE))

        if strict_academic:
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

    for field_name, text in fields:
        if not text:
            continue
        if _EMAIL_LEAK_RE.search(text):
            leaks.append(f"email_leak in {field_name}")
        if _PHONE_LEAK_RE.search(text):
            leaks.append(f"phone_leak in {field_name}")
        if _NATIONAL_ID_LEAK_RE.search(text):
            leaks.append(f"national_id_leak in {field_name}")
        if any(pat.search(text) for pat in name_patterns):
            leaks.append(f"candidate_name_leak in {field_name}")
        if evaluation.blind_mode_applied:
            pronoun_match = _GENDERED_PRONOUN_LEAK_RE.search(text)
            if pronoun_match:
                leaks.append(
                    f"gendered_pronoun_leak in {field_name}: '{pronoun_match.group(0)}'"
                )
            hon_match = _HONORIFIC_LEAK_RE.search(text)
            if hon_match:
                leaks.append(
                    f"gendered_honorific_leak in {field_name}: '{hon_match.group(0)}'"
                )
        if strict_academic:
            if any(pat.search(text) for pat in inst_patterns):
                leaks.append(f"academic_institution_leak in {field_name}")
            if any(pat.search(text) for pat in year_patterns):
                leaks.append(f"graduation_year_leak in {field_name}")

    return leaks


def _build_blind_text_record(evaluation: CandidateEvaluation) -> BlindTextRecord:
    return BlindTextRecord(
        evaluation_id=evaluation.evaluation_id,
        tenant_id=evaluation.tenant_id,
        application_id=evaluation.application_id,
        candidate_label=evaluation.candidate_label,
        blind_mode_applied=evaluation.blind_mode_applied,
        blind_policy_version=evaluation.blind_policy_version,
        executive_summary=evaluation.executive_summary,
        dimension_explanations=tuple(
            dim.explanation for dim in evaluation.dimension_scores_json
        ),
        strengths=tuple(item.text for item in evaluation.strengths_json),
        risks=tuple(item.text for item in evaluation.risks_and_flags_json.risks),
        verification_flags=tuple(
            item.text for item in evaluation.risks_and_flags_json.verification_flags
        ),
    )


def apply_blind_anonymization(
    evaluation: CandidateEvaluation,
    tenant_policy: TenantPolicyConfig,
    *,
    original_cv: Optional[ParsedCVSummary] = None,
    candidate_label_override: Optional[str] = None,
    use_spacy: Optional[bool] = None,
) -> BlindAnonymizationResult:
    """Apply blind-mode label, pronoun neutralization, academic masking & PII verification.

    Always returns a brand-new `CandidateEvaluation` copy alongside a separate
    `BlindTextRecord` artifact (FR-EVL-006).
    """
    blind_active = bool(tenant_policy.blind_mode_enabled or evaluation.blind_mode_applied)
    strict_academic = bool(blind_active and tenant_policy.strict_academic_anonymization)

    candidate_name = original_cv.candidate_name if original_cv is not None else None
    institutions: tuple[str, ...] = ()
    graduation_years: tuple[str, ...] = ()
    if original_cv is not None and strict_academic:
        institutions, graduation_years = extract_academic_identifiers(original_cv)

    # Resolve blind-safe candidate label.
    if candidate_label_override is not None and candidate_label_override.strip():
        resolved_label = candidate_label_override.strip()
    elif blind_active:
        if _ANONYMOUS_LABEL_RE.match(evaluation.candidate_label.strip()):
            resolved_label = evaluation.candidate_label.strip()
        else:
            resolved_label = derive_blind_candidate_label(evaluation.application_id)
    else:
        resolved_label = evaluation.candidate_label

    pronouns_total = 0
    academic_total = 0
    spacy_total = 0

    def _transform(text: str) -> str:
        nonlocal pronouns_total, academic_total, spacy_total
        if not text:
            return text
        working = text
        if candidate_name:
            working, _ = _redact_candidate_name_text(working, candidate_name)
        if blind_active:
            working, p_cnt = neutralize_pronouns(working)
            pronouns_total += p_cnt
        if strict_academic:
            working, a_cnt = mask_academic_text(
                working,
                institutions=institutions,
                graduation_years=graduation_years,
            )
            academic_total += a_cnt
        if blind_active:
            working, s_cnt = redact_entities_with_spacy(
                working,
                strict_academic=strict_academic,
                use_spacy=use_spacy,
            )
            spacy_total += s_cnt
        return working

    cleaned_summary = _transform(evaluation.executive_summary)
    cleaned_dims = [
        dim.model_copy(update={"explanation": _transform(dim.explanation)})
        for dim in evaluation.dimension_scores_json
    ]
    cleaned_strengths = [
        item.model_copy(update={"text": _transform(item.text)})
        for item in evaluation.strengths_json
    ]
    cleaned_risks = [
        item.model_copy(update={"text": _transform(item.text)})
        for item in evaluation.risks_and_flags_json.risks
    ]
    cleaned_flags = [
        item.model_copy(update={"text": _transform(item.text)})
        for item in evaluation.risks_and_flags_json.verification_flags
    ]
    cleaned_profs = [
        item.model_copy(update={"justification": _transform(item.justification)})
        for item in evaluation.proficiency_inferences_json
    ]
    cleaned_questions = [
        q.model_copy(
            update={
                "question": _transform(q.question),
                "rationale": _transform(q.rationale),
                "strong_answer_indicators": [
                    _transform(ind) for ind in q.strong_answer_indicators
                ],
            }
        )
        for q in evaluation.suggested_questions_json
    ]

    blind_policy_version = (
        tenant_policy.blind_policy_version
        or evaluation.blind_policy_version
        or (tenant_policy.policy_version if blind_active else None)
    )

    cleaned_evaluation = evaluation.model_copy(
        update={
            "candidate_label": resolved_label,
            "blind_mode_applied": blind_active,
            "blind_policy_version": blind_policy_version if blind_active else None,
            "executive_summary": cleaned_summary,
            "dimension_scores_json": cleaned_dims,
            "strengths_json": cleaned_strengths,
            "risks_and_flags_json": RisksAndFlags(
                risks=cleaned_risks,
                verification_flags=cleaned_flags,
            ),
            "proficiency_inferences_json": cleaned_profs,
            "suggested_questions_json": cleaned_questions,
        },
        deep=True,
    )

    remaining_leaks = verify_no_pii_leaks(
        cleaned_evaluation,
        original_cv=original_cv,
        strict_academic=strict_academic,
    )
    blind_record = _build_blind_text_record(cleaned_evaluation)

    return BlindAnonymizationResult(
        evaluation=cleaned_evaluation,
        blind_text_record=blind_record,
        pronouns_neutralized_count=pronouns_total,
        academic_redactions_count=academic_total,
        spacy_entities_redacted=spacy_total,
        pii_leak_check_passed=len(remaining_leaks) == 0,
        remaining_leaks=remaining_leaks,
    )
