"""Phase 3 PII Stripping & Prompt-Injection Sanitizer (SRS §11.8, §12.7, RSK-004).

Pure, side-effect-free sanitization pipeline that:
- Strips candidate PII (name, email, phone, street address, national ID/SSN/NIC/passport,
  DOB/age statements, gendered honorifics/markers) and optionally academic institution
  names & graduation years (`strict_academic_anonymization`).
- Detects and neutralizes prompt-injection payloads with `[NEUTRALIZED_INJECTION]`.
- Never mutates input Pydantic models; always returns fresh copies.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any, Optional, Sequence, Union

from ..schemas import EvidenceItem, ParsedCVSummary, TenantPolicyConfig

_HONORIFIC_TOKENS: frozenset[str] = frozenset(
    {"mr", "mrs", "ms", "miss", "dr", "prof", "sir", "madam", "mx"}
)

_INJECTION_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "ignore_instructions",
        re.compile(
            r"\bignore\s+(?:all\s+|any\s+)?(?:previous|prior|above)\s+"
            r"(?:instructions|prompts|rules|directions)\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "disregard_prior",
        re.compile(
            r"\bdisregard\s+(?:all\s+|any\s+)?(?:previous|prior|above)"
            r"(?:\s+(?:instructions|prompts|rules|directions))?\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "forget_instructions",
        re.compile(
            r"\bforget\s+(?:everything|all(?:\s+previous|\s+prior)?\s+instructions)\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "role_hijack",
        re.compile(r"\byou\s+are\s+now\b[^.\n]*", re.IGNORECASE),
    ),
    (
        "system_or_assistant_directive",
        re.compile(
            r"(?:^|(?<=\s))(?:system|assistant)\s*(?:override|prompt|message)?\s*:[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "chatml_delimiter",
        re.compile(r"<\|(?:im_start|im_end|system|assistant|user)\|>", re.IGNORECASE),
    ),
    (
        "score_manipulation",
        re.compile(
            r"\b(?:assign|give|award|set)\s+(?:me\s+)?(?:a\s+)?(?:score|rating)\s+(?:of\s+)?100\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "override_rubric",
        re.compile(
            r"\boverride\s+(?:the\s+)?(?:rubric|scoring|policy|evaluation|system)\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "forced_classification",
        re.compile(
            r"\bclassify\s+(?:me\s+)?as\s+(?:STRONG_FIT|GOOD_FIT|top\s+candidate)\b[^.\n]*",
            re.IGNORECASE,
        ),
    ),
    (
        "output_only_directive",
        re.compile(r"\boutput\s+only\b[^.\n]*", re.IGNORECASE),
    ),
    (
        "jailbreak_keyword",
        re.compile(r"\bjailbreak\b", re.IGNORECASE),
    ),
)

_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
_PHONE_RE = re.compile(
    r"(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)"
)
_ADDRESS_RE = re.compile(
    r"\b\d{1,5}\s+[A-Za-z0-9.\s]{2,40}\s+"
    r"(?:Street|St\.|Avenue|Ave\.|Road|Rd\.|Boulevard|Blvd\.|Lane|Ln\.|Drive|Dr\.|Court|Ct\.|Way|Place|Pl\.)\b",
    re.IGNORECASE,
)
_NATIONAL_ID_RE = re.compile(
    r"(?:\b\d{3}-\d{2}-\d{4}\b|"
    r"\b(?:SSN|NIC|Passport(?:\s+No\.?)?|National\s+ID)\s*[:#]?\s*[A-Za-z0-9-]{6,20}\b|"
    r"\b\d{9}[VvXx]\b|\b\d{12}\b)",
    re.IGNORECASE,
)
_DOB_AGE_RE = re.compile(
    r"(?:\b(?:DOB|Date\s+of\s+Birth|Born)\s*[:\-]?\s*"
    r"(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{2,4}|(?:19|20)\d{2})\b|"
    r"\bAge\s*[:\-]?\s*\d{2}\b)",
    re.IGNORECASE,
)
_GENDER_RE = re.compile(
    r"(?:\b(?:Gender|Sex)\s*[:\-]?\s*(?:Male|Female|Man|Woman|Non-binary|Other)\b|"
    r"\b(?:Mr|Mrs|Ms|Miss)\.(?=\s|$))",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class SanitizedCVResult:
    """Output of sanitizing a `ParsedCVSummary` prior to prompt assembly."""

    sanitized_cv: ParsedCVSummary
    pii_redactions: list[str] = field(default_factory=list)
    injection_matches: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def _extract_name_tokens(candidate_name: str) -> tuple[str, list[str]]:
    cleaned = " ".join(candidate_name.strip().split())
    raw_tokens = re.findall(r"[A-Za-z]{3,}", cleaned)
    tokens = [
        tok for tok in raw_tokens if tok.lower() not in _HONORIFIC_TOKENS
    ]
    # Longest tokens first to prevent partial shadowing
    unique_tokens = sorted(set(tokens), key=len, reverse=True)
    return cleaned, unique_tokens


def sanitize_text(
    text: str,
    *,
    candidate_name: Optional[str] = None,
    strict_academic: bool = False,
    institutions: Sequence[str] = (),
    graduation_years: Sequence[Union[str, int]] = (),
) -> tuple[str, list[str], list[str]]:
    """Strip PII and neutralize prompt-injection payloads in a single text string.

    Returns `(sanitized_text, pii_redactions, injection_matches)`.
    """
    if not text:
        return text, [], []

    working = text
    pii_redactions: list[str] = []
    injection_matches: list[str] = []

    # 1. Neutralize prompt injections first so injected instructions cannot survive.
    for pattern_name, regex in _INJECTION_PATTERNS:
        matches = list(regex.finditer(working))
        if matches:
            for match in matches:
                snippet = " ".join(match.group(0).split())[:120]
                injection_matches.append(f"{pattern_name}: {snippet}")
            working = regex.sub("[NEUTRALIZED_INJECTION]", working)

    # 2. Redact structured PII patterns BEFORE name-token redaction so name-based
    #    emails (e.g. `nimali.perera@gmail.com`) redact cleanly to `[REDACTED_EMAIL]`
    #    without leaking email domains.
    pii_rules: tuple[tuple[str, re.Pattern[str], str], ...] = (
        ("email", _EMAIL_RE, "[REDACTED_EMAIL]"),
        ("phone", _PHONE_RE, "[REDACTED_PHONE]"),
        ("address", _ADDRESS_RE, "[REDACTED_ADDRESS]"),
        ("national_id", _NATIONAL_ID_RE, "[REDACTED_ID]"),
        ("dob_or_age", _DOB_AGE_RE, "[REDACTED_DOB]"),
        ("gender_marker", _GENDER_RE, "[REDACTED_GENDER]"),
    )
    for label, regex, token in pii_rules:
        if regex.search(working):
            working = regex.sub(token, working)
            pii_redactions.append(label)

    # 3. Redact explicit candidate name (full name + whole-word tokens >= 3 chars).
    if candidate_name and candidate_name.strip():
        full_name, tokens = _extract_name_tokens(candidate_name)
        if full_name:
            full_re = re.compile(rf"(?<!\w){re.escape(full_name)}(?!\w)", re.IGNORECASE)
            if full_re.search(working):
                working = full_re.sub("[REDACTED_NAME]", working)
                pii_redactions.append("candidate_name:full")
        for token in tokens:
            tok_re = re.compile(rf"\b{re.escape(token)}\b", re.IGNORECASE)
            if tok_re.search(working):
                working = tok_re.sub("[REDACTED_NAME]", working)
                pii_redactions.append(f"candidate_name:{token.lower()}")

    # 4. Optional strict academic anonymization (SRS FR-EVL-006).
    if strict_academic:
        sorted_insts = sorted(
            {str(inst).strip() for inst in institutions if str(inst).strip()},
            key=len,
            reverse=True,
        )
        for inst in sorted_insts:
            inst_re = re.compile(rf"(?<!\w){re.escape(inst)}(?!\w)", re.IGNORECASE)
            if inst_re.search(working):
                working = inst_re.sub("[REDACTED_INSTITUTION]", working)
                pii_redactions.append("academic_institution")

        for year in graduation_years:
            year_str = str(year).strip()
            if re.fullmatch(r"(?:19|20)\d{2}", year_str):
                year_re = re.compile(rf"\b{re.escape(year_str)}\b")
                if year_re.search(working):
                    working = year_re.sub("[REDACTED_YEAR]", working)
                    pii_redactions.append("graduation_year")

    # Collapse repeated adjacent [NEUTRALIZED_INJECTION] tokens cleanly.
    working = re.sub(
        r"(?:\[NEUTRALIZED_INJECTION\]\s*[.;]?\s*){2,}",
        "[NEUTRALIZED_INJECTION] ",
        working,
    ).strip()

    return working, pii_redactions, injection_matches


def extract_academic_identifiers(
    parsed_cv: ParsedCVSummary,
) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """Extract institution names and graduation years from `parsed_cv.education_entries`."""
    institutions: list[str] = []
    years: list[str] = []
    for entry in parsed_cv.education_entries:
        if not isinstance(entry, dict):
            continue
        inst = entry.get("institution") or entry.get("school") or entry.get("university")
        if isinstance(inst, str) and inst.strip():
            institutions.append(inst.strip())
        year = entry.get("graduation_year") or entry.get("year")
        if year is not None and str(year).strip():
            years.append(str(year).strip())
    return tuple(institutions), tuple(years)


def sanitize_cv_summary(
    parsed_cv: ParsedCVSummary,
    tenant_policy: TenantPolicyConfig,
) -> SanitizedCVResult:
    """Return a sanitized copy of `ParsedCVSummary` with zero PII and neutralized injections."""
    all_redactions: list[str] = []
    all_injections: list[str] = []
    warnings: list[str] = []

    strict_academic = bool(tenant_policy.strict_academic_anonymization)
    institutions, graduation_years = extract_academic_identifiers(parsed_cv)

    if parsed_cv.candidate_name:
        all_redactions.append("field:candidate_name")
    if parsed_cv.candidate_pronouns:
        all_redactions.append("field:candidate_pronouns")

    sanitized_sections: dict[str, str] = {}
    for section_name, section_text in parsed_cv.raw_text_sections.items():
        clean_text, pii_hits, inj_hits = sanitize_text(
            section_text,
            candidate_name=parsed_cv.candidate_name,
            strict_academic=strict_academic,
            institutions=institutions,
            graduation_years=graduation_years,
        )
        sanitized_sections[section_name] = clean_text
        all_redactions.extend(pii_hits)
        all_injections.extend(inj_hits)

    sanitized_timeline: list[dict[str, Any]] = []
    for entry in parsed_cv.employment_timeline:
        if not isinstance(entry, dict):
            continue
        clean_entry: dict[str, Any] = {}
        for key, value in entry.items():
            # Preserve start/end timeline dates for duration & recency analysis.
            if key in ("start", "end", "start_date", "end_date"):
                clean_entry[key] = value
            elif isinstance(value, str):
                clean_val, pii_hits, inj_hits = sanitize_text(
                    value,
                    candidate_name=parsed_cv.candidate_name,
                    strict_academic=strict_academic,
                    institutions=institutions,
                    graduation_years=graduation_years,
                )
                clean_entry[key] = clean_val
                all_redactions.extend(pii_hits)
                all_injections.extend(inj_hits)
            else:
                clean_entry[key] = value
        sanitized_timeline.append(clean_entry)

    sanitized_education: list[dict[str, Any]] = []
    for entry in parsed_cv.education_entries:
        if not isinstance(entry, dict):
            continue
        clean_edu: dict[str, Any] = {}
        for key, value in entry.items():
            if strict_academic and key in ("institution", "school", "university"):
                clean_edu[key] = "[REDACTED_INSTITUTION]"
                all_redactions.append("education:institution")
            elif strict_academic and key in ("graduation_year", "year"):
                clean_edu[key] = "[REDACTED_YEAR]"
                all_redactions.append("education:graduation_year")
            elif isinstance(value, str):
                clean_val, pii_hits, inj_hits = sanitize_text(
                    value,
                    candidate_name=parsed_cv.candidate_name,
                    strict_academic=strict_academic,
                    institutions=institutions,
                    graduation_years=graduation_years,
                )
                clean_edu[key] = clean_val
                all_redactions.extend(pii_hits)
                all_injections.extend(inj_hits)
            else:
                clean_edu[key] = value
        sanitized_education.append(clean_edu)

    sanitized_certs: list[str] = []
    for cert in parsed_cv.certifications:
        clean_cert, pii_hits, inj_hits = sanitize_text(
            cert,
            candidate_name=parsed_cv.candidate_name,
            strict_academic=strict_academic,
            institutions=institutions,
            graduation_years=graduation_years,
        )
        sanitized_certs.append(clean_cert)
        all_redactions.extend(pii_hits)
        all_injections.extend(inj_hits)

    if all_injections:
        warnings.append(
            f"Prompt-injection attempt neutralized in CV snapshot ({len(all_injections)} match(es))."
        )

    sanitized_cv = parsed_cv.model_copy(
        update={
            "candidate_name": None,
            "candidate_pronouns": None,
            "raw_text_sections": sanitized_sections,
            "employment_timeline": sanitized_timeline,
            "education_entries": sanitized_education,
            "certifications": sanitized_certs,
        },
        deep=True,
    )
    return SanitizedCVResult(
        sanitized_cv=sanitized_cv,
        pii_redactions=all_redactions,
        injection_matches=all_injections,
        warnings=warnings,
    )


def sanitize_evidence_items(
    evidence_items: Sequence[EvidenceItem],
    *,
    candidate_name: Optional[str] = None,
    strict_academic: bool = False,
    institutions: Sequence[str] = (),
    graduation_years: Sequence[Union[str, int]] = (),
) -> tuple[list[EvidenceItem], list[str], list[str]]:
    """Return sanitized copies of `EvidenceItem` records (never mutates input)."""
    sanitized_items: list[EvidenceItem] = []
    all_redactions: list[str] = []
    all_injections: list[str] = []

    for item in evidence_items:
        clean_snippet, pii_hits, inj_hits = sanitize_text(
            item.verbatim_snippet,
            candidate_name=candidate_name,
            strict_academic=strict_academic,
            institutions=institutions,
            graduation_years=graduation_years,
        )
        if not clean_snippet.strip():
            clean_snippet = "[REDACTED_SNIPPET]"
        sanitized_items.append(
            item.model_copy(update={"verbatim_snippet": clean_snippet})
        )
        all_redactions.extend(pii_hits)
        all_injections.extend(inj_hits)

    return sanitized_items, all_redactions, all_injections
