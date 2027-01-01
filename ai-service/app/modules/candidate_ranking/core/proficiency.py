"""Phase 3 Rule-Based Skill Proficiency Inference & Neutral Verification Flags.

Implements SRS FR-EVL-002 (neutral factual verification flags), FR-EVL-003
(contextual skill proficiency depth inference), and BR-025 (`NOT_EVIDENCED_IN_CV`
never labeled `CONFIRMED_MISSING`). Runs deterministically BEFORE LLM synthesis.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
import re
from typing import Any, Optional, Sequence

from ..schemas import (
    ConfidenceBand,
    EvidenceStatus,
    GapStatus,
    ParsedCVSummary,
    ProficiencyInference,
    ProficiencyLevel,
    SemanticMatchResult,
    SkillGapItem,
    SkillGapReport,
    VerificationFlag,
)
from ..utils import load_confidence_config, quantize_2dp, to_decimal

_LEADERSHIP_VERBS: tuple[str, ...] = (
    "architected",
    "led",
    "mentored",
    "optimized",
    "governed",
    "scaled",
    "designed",
    "spearheaded",
    "production",
    "directed",
    "owned",
)

_LEADERSHIP_RE = re.compile(
    r"\b(" + "|".join(_LEADERSHIP_VERBS) + r")\b",
    re.IGNORECASE,
)

_QUANTIFIED_METRIC_RE = re.compile(
    r"(?:\b\d+(?:\.\d+)?%|\$\d[\d,.]*[KMBkmb]?|\b\d+\+|"
    r"\b\d[\d,.]*\s*(?:million|billion|ms|req/s|dashboards|users|stores|pipelines|trials)\b|"
    r"\b\d+(?:\.\d+)?x\b|\bSLA\b)",
    re.IGNORECASE,
)

_DURATION_RE = re.compile(
    r"\b(\d+(?:\.\d+)?)\+?\s*(?:years?|yrs?)\b",
    re.IGNORECASE,
)

_OCR_NOISE_THRESHOLD = Decimal("0.250")
_EMPLOYMENT_GAP_MONTHS_THRESHOLD = 6

_PROFICIENCY_RANK: dict[ProficiencyLevel, int] = {
    ProficiencyLevel.BEGINNER_FAMILIAR: 1,
    ProficiencyLevel.INTERMEDIATE_WORKING: 2,
    ProficiencyLevel.ADVANCED_PROFICIENT: 3,
    ProficiencyLevel.EXPERT_LEAD: 4,
}


@dataclass(frozen=True)
class ProficiencySignalSummary:
    """Extracted rule-based textual and timeline signals for a single skill."""

    skill_id: str
    skill_name: str
    duration_years: Optional[Decimal]
    recency_tag: str
    leadership_verbs: tuple[str, ...]
    quantified_metrics: tuple[str, ...]
    matching_certifications: tuple[str, ...]
    is_keyword_only: bool
    has_contextual_narrative: bool


def _parse_year_month(
    raw: Any,
    reference_year: int,
) -> Optional[tuple[int, int]]:
    if raw is None:
        return None
    text = str(raw).strip()
    if not text:
        return None
    if text.lower() in {"present", "current", "now", "ongoing"}:
        return (reference_year, 12)

    ym_match = re.match(r"^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$", text)
    if ym_match:
        year = int(ym_match.group(1))
        month = max(1, min(12, int(ym_match.group(2))))
        return (year, month)

    y_match = re.match(r"^(\d{4})$", text)
    if y_match:
        return (int(y_match.group(1)), 6)

    return None


def _to_month_index(ym: tuple[int, int]) -> int:
    return ym[0] * 12 + (ym[1] - 1)


def _format_ym(ym: tuple[int, int]) -> str:
    return f"{ym[0]:04d}-{ym[1]:02d}"


def _derive_recency_tag(
    employment_timeline: Sequence[dict[str, Any]],
    reference_year: int,
) -> str:
    latest_end: Optional[tuple[int, int]] = None
    for entry in employment_timeline:
        if not isinstance(entry, dict):
            continue
        end_ym = _parse_year_month(
            entry.get("end") or entry.get("end_date"),
            reference_year,
        )
        if end_ym is not None and (
            latest_end is None or _to_month_index(end_ym) > _to_month_index(latest_end)
        ):
            latest_end = end_ym

    if latest_end is None:
        return "UNSPECIFIED"

    years_ago = max(0, reference_year - latest_end[0])
    if years_ago <= 2:
        return "RECENT_<=2Y"
    if years_ago <= 5:
        return "MODERATE_2_5Y"
    if years_ago < 8:
        return "OLDER_5_7Y"
    return "LEGACY_>=8Y"


def _skill_search_terms(skill_name: str, canonical_skill_id: str) -> list[str]:
    terms: list[str] = []
    if skill_name.strip():
        terms.append(skill_name.strip())
    if canonical_skill_id.strip():
        cleaned_id = re.sub(r"^skill[-_]", "", canonical_skill_id.strip(), flags=re.IGNORECASE)
        cleaned_id = cleaned_id.replace("-", " ").replace("_", " ").strip()
        if cleaned_id and cleaned_id.lower() not in {t.lower() for t in terms}:
            terms.append(cleaned_id)

    # Also add primary technical head tokens (e.g., "DAX" from "DAX Advanced Modeling")
    for raw in list(terms):
        parts = [p.strip() for p in re.split(r"[&/,()]+", raw) if len(p.strip()) >= 2]
        for part in parts:
            if part.lower() not in {t.lower() for t in terms}:
                terms.append(part)
        words = [
            w for w in re.findall(r"[A-Za-z0-9+#.-]{3,}", raw)
            if w.lower() not in {
                "advanced", "modeling", "architecture", "certification",
                "analytics", "systems", "development", "management",
                "engineering", "operations", "oversight", "and", "the", "for",
            }
        ]
        for word in words:
            if word.lower() not in {t.lower() for t in terms}:
                terms.append(word)
    return terms


def _text_mentions_any_term(text: str, terms: Sequence[str]) -> bool:
    if not text:
        return False
    for term in terms:
        if re.search(rf"(?<!\w){re.escape(term)}(?!\w)", text, re.IGNORECASE):
            return True
    return False


def _is_in_keyword_only(
    skill_name: str,
    canonical_skill_id: str,
    keyword_only_skills: Sequence[str],
) -> bool:
    if not keyword_only_skills:
        return False
    target_lower = skill_name.strip().lower()
    id_lower = canonical_skill_id.strip().lower()
    for kw in keyword_only_skills:
        kw_lower = kw.strip().lower()
        if not kw_lower:
            continue
        if kw_lower == target_lower or kw_lower == id_lower:
            return True
        if kw_lower in target_lower or target_lower in kw_lower:
            return True
    return False


def _extract_skill_signals(
    gap_item: SkillGapItem,
    parsed_cv: ParsedCVSummary,
    match_result: SemanticMatchResult,
    reference_year: int,
) -> ProficiencySignalSummary:
    skill_label = gap_item.skill_name or gap_item.canonical_skill_id
    terms = _skill_search_terms(skill_label, gap_item.canonical_skill_id)

    # Narrative text excludes raw comma-separated skills list so keyword-only is accurately detected.
    narrative_parts: list[str] = [
        text
        for sec, text in parsed_cv.raw_text_sections.items()
        if sec.lower() != "skills" and text
    ]
    for entry in parsed_cv.employment_timeline:
        if isinstance(entry, dict):
            for key in ("title", "description", "summary", "highlights"):
                val = entry.get(key)
                if isinstance(val, str) and val.strip():
                    narrative_parts.append(val)
    narrative_corpus = "\n".join(narrative_parts)

    # Gather sentences mentioning the skill + matching non-skills evidence snippets.
    sentences = re.split(r"(?<=[.!?\n])\s+", narrative_corpus)
    matching_sentences = [
        s.strip() for s in sentences if s.strip() and _text_mentions_any_term(s, terms)
    ]

    for ev in match_result.evidence_items_json:
        if ev.cv_section.lower() == "skills":
            continue
        if (
            ev.job_skill.strip().lower() == skill_label.strip().lower()
            or _text_mentions_any_term(ev.verbatim_snippet, terms)
        ):
            if _text_mentions_any_term(ev.verbatim_snippet, terms):
                matching_sentences.append(ev.verbatim_snippet.strip())

    has_contextual_narrative = len(matching_sentences) > 0
    is_keyword_only = _is_in_keyword_only(
        skill_label, gap_item.canonical_skill_id, parsed_cv.keyword_only_skills
    )

    focused_text = " ".join(matching_sentences)
    leadership_verbs = tuple(
        sorted({m.group(1).lower() for m in _LEADERSHIP_RE.finditer(focused_text)})
    )
    quantified_metrics = tuple(
        sorted({m.group(0).strip() for m in _QUANTIFIED_METRIC_RE.finditer(focused_text)})
    )

    # Duration near skill mention, or fallback to parsed_cv.total_experience_years if evidenced.
    duration_years: Optional[Decimal] = None
    dur_matches = [to_decimal(m.group(1)) for m in _DURATION_RE.finditer(focused_text)]
    if dur_matches:
        duration_years = quantize_2dp(max(dur_matches))
    elif has_contextual_narrative and parsed_cv.total_experience_years > Decimal("0.0"):
        duration_years = quantize_2dp(parsed_cv.total_experience_years)

    matching_certs = tuple(
        cert
        for cert in parsed_cv.certifications
        if _text_mentions_any_term(cert, terms)
    )

    recency_tag = (
        _derive_recency_tag(parsed_cv.employment_timeline, reference_year)
        if has_contextual_narrative
        else "UNSPECIFIED"
    )

    return ProficiencySignalSummary(
        skill_id=gap_item.canonical_skill_id,
        skill_name=skill_label,
        duration_years=duration_years,
        recency_tag=recency_tag,
        leadership_verbs=leadership_verbs,
        quantified_metrics=quantified_metrics,
        matching_certifications=matching_certs,
        is_keyword_only=is_keyword_only,
        has_contextual_narrative=has_contextual_narrative,
    )


def _map_signals_to_level(
    signals: ProficiencySignalSummary,
    gap_item: SkillGapItem,
) -> ProficiencyLevel:
    if not signals.has_contextual_narrative:
        return gap_item.actual_level or ProficiencyLevel.BEGINNER_FAMILIAR

    points = 0
    if signals.duration_years is not None:
        if signals.duration_years >= Decimal("4.00"):
            points += 3
        elif signals.duration_years >= Decimal("2.00"):
            points += 2
        elif signals.duration_years >= Decimal("1.00"):
            points += 1

    if signals.recency_tag == "RECENT_<=2Y":
        points += 1
    elif signals.recency_tag == "LEGACY_>=8Y":
        points -= 1

    if len(signals.leadership_verbs) >= 2:
        points += 2
    elif len(signals.leadership_verbs) == 1:
        points += 1

    if signals.quantified_metrics:
        points += 1
    if signals.matching_certifications:
        points += 1

    if points >= 6:
        derived = ProficiencyLevel.EXPERT_LEAD
    elif points >= 4:
        derived = ProficiencyLevel.ADVANCED_PROFICIENT
    elif points >= 2:
        derived = ProficiencyLevel.INTERMEDIATE_WORKING
    else:
        derived = ProficiencyLevel.BEGINNER_FAMILIAR

    # Respect explicit gap diagnostic caps on deficit/adjacent items while staying signal-grounded.
    if gap_item.actual_level is not None:
        if gap_item.gap_status in (
            GapStatus.PROFICIENCY_DEFICIT,
            GapStatus.TRANSFERABLE_ADJACENT,
        ):
            return (
                gap_item.actual_level
                if _PROFICIENCY_RANK[gap_item.actual_level] <= _PROFICIENCY_RANK[derived]
                else derived
            )
        if gap_item.gap_status == GapStatus.FULLY_MET:
            return (
                gap_item.actual_level
                if _PROFICIENCY_RANK[gap_item.actual_level] >= _PROFICIENCY_RANK[derived]
                else derived
            )

    return derived


def infer_skill_proficiencies(
    parsed_cv: ParsedCVSummary,
    match_result: SemanticMatchResult,
    skill_gap: SkillGapReport,
    *,
    reference_year: int = 2026,
) -> list[ProficiencyInference]:
    """Infer rule-based contextual proficiency depth per skill (SRS FR-EVL-003, BR-025)."""
    inferences: list[ProficiencyInference] = []
    conf_cfg = load_confidence_config()
    low_quality_cv = (
        parsed_cv.word_count < conf_cfg.sparse_cv_word_threshold
        or parsed_cv.ocr_noise_ratio >= _OCR_NOISE_THRESHOLD
        or parsed_cv.parse_completeness < Decimal("0.700")
    )

    for gap_item in skill_gap.gap_items:
        signals = _extract_skill_signals(
            gap_item, parsed_cv, match_result, reference_year
        )

        # BR-025: Never label an absent skill as CONFIRMED_MISSING.
        if (
            gap_item.gap_status == GapStatus.MISSING
            and not signals.has_contextual_narrative
            and not signals.is_keyword_only
        ):
            inferences.append(
                ProficiencyInference(
                    skill_id=signals.skill_id,
                    skill_name=signals.skill_name,
                    target_level=gap_item.target_level,
                    inferred_level=None,
                    recency_tag="NOT_EVIDENCED",
                    evidence_status=EvidenceStatus.NOT_EVIDENCED_IN_CV,
                    justification=(
                        f"No contextual CV evidence was found for {signals.skill_name}; "
                        "classified as NOT_EVIDENCED_IN_CV rather than confirmed missing."
                    ),
                    confidence=ConfidenceBand.LOW,
                )
            )
            continue

        # Keyword-only rule (SRS FR-EVL-003): keyword without project narrative -> LOW confidence.
        if signals.is_keyword_only and not signals.has_contextual_narrative:
            inferred_level = gap_item.actual_level or ProficiencyLevel.BEGINNER_FAMILIAR
            inferences.append(
                ProficiencyInference(
                    skill_id=signals.skill_id,
                    skill_name=signals.skill_name,
                    target_level=gap_item.target_level,
                    inferred_level=inferred_level,
                    recency_tag="UNSPECIFIED",
                    evidence_status=EvidenceStatus.VERIFIED_IN_CV,
                    justification=(
                        f"{signals.skill_name} appears only as a keyword-only listing in the "
                        "skills section without contextual project or work-experience narrative; "
                        "confidence is flagged LOW pending interview verification."
                    ),
                    confidence=ConfidenceBand.LOW,
                )
            )
            continue

        # Transferable adjacent without direct narrative.
        if (
            gap_item.gap_status == GapStatus.TRANSFERABLE_ADJACENT
            and not signals.has_contextual_narrative
        ):
            sibling = gap_item.transferable_from_skill or "adjacent platform experience"
            inferences.append(
                ProficiencyInference(
                    skill_id=signals.skill_id,
                    skill_name=signals.skill_name,
                    target_level=gap_item.target_level,
                    inferred_level=gap_item.actual_level or ProficiencyLevel.BEGINNER_FAMILIAR,
                    recency_tag=_derive_recency_tag(
                        parsed_cv.employment_timeline, reference_year
                    ),
                    evidence_status=EvidenceStatus.NOT_EVIDENCED_IN_CV,
                    justification=(
                        f"Direct production usage of {signals.skill_name} is not evidenced in CV; "
                        f"transferable adjacent foundation inferred from {sibling}."
                    ),
                    confidence=ConfidenceBand.LOW if low_quality_cv else ConfidenceBand.MEDIUM,
                )
            )
            continue

        # Contextual narrative inference.
        inferred_level = _map_signals_to_level(signals, gap_item)

        signal_notes: list[str] = []
        if signals.duration_years is not None:
            signal_notes.append(f"~{signals.duration_years} yrs duration")
        if signals.recency_tag != "UNSPECIFIED":
            signal_notes.append(f"recency={signals.recency_tag}")
        if signals.leadership_verbs:
            signal_notes.append(f"action verbs ({', '.join(signals.leadership_verbs[:3])})")
        if signals.quantified_metrics:
            signal_notes.append(f"quantified outcomes ({', '.join(signals.quantified_metrics[:2])})")
        if signals.matching_certifications:
            signal_notes.append(f"certification ({signals.matching_certifications[0]})")

        if low_quality_cv:
            confidence = ConfidenceBand.LOW
        elif signals.has_contextual_narrative and len(signal_notes) >= 2:
            confidence = ConfidenceBand.HIGH
        elif signals.has_contextual_narrative:
            confidence = ConfidenceBand.MEDIUM
        else:
            confidence = ConfidenceBand.LOW

        signal_summary = (
            "; ".join(signal_notes)
            if signal_notes
            else "contextual skill reference in CV narrative"
        )
        inferences.append(
            ProficiencyInference(
                skill_id=signals.skill_id,
                skill_name=signals.skill_name,
                target_level=gap_item.target_level,
                inferred_level=inferred_level,
                recency_tag=signals.recency_tag,
                evidence_status=EvidenceStatus.VERIFIED_IN_CV,
                justification=(
                    f"Rule-based contextual signals for {signals.skill_name}: {signal_summary}."
                ),
                confidence=confidence,
            )
        )

    return inferences


def detect_verification_flags(
    parsed_cv: ParsedCVSummary,
    match_result: SemanticMatchResult,
    *,
    reference_year: int = 2026,
) -> list[VerificationFlag]:
    """Detect strictly neutral, factual verification flags for human screening calls."""
    flags: list[VerificationFlag] = []
    conf_cfg = load_confidence_config()

    # Parse employment intervals for overlap and gap checks.
    intervals: list[tuple[tuple[int, int], tuple[int, int], str]] = []
    for entry in parsed_cv.employment_timeline:
        if not isinstance(entry, dict):
            continue
        start_ym = _parse_year_month(
            entry.get("start") or entry.get("start_date"), reference_year
        )
        end_ym = _parse_year_month(
            entry.get("end") or entry.get("end_date"), reference_year
        )
        if start_ym is None or end_ym is None:
            continue
        if _to_month_index(end_ym) < _to_month_index(start_ym):
            continue
        role_title = str(entry.get("title") or "Role").strip()
        intervals.append((start_ym, end_ym, role_title))

    intervals.sort(key=lambda item: (_to_month_index(item[0]), _to_month_index(item[1])))

    # 1. Overlapping employment dates (strictly > 1 month overlap).
    overlap_notes: list[str] = []
    for idx in range(len(intervals) - 1):
        prev_start, prev_end, prev_title = intervals[idx]
        curr_start, curr_end, curr_title = intervals[idx + 1]
        overlap_months = _to_month_index(prev_end) - _to_month_index(curr_start)
        if overlap_months > 0:
            overlap_notes.append(
                f"{prev_title} ({_format_ym(prev_start)} to {_format_ym(prev_end)}) "
                f"and {curr_title} ({_format_ym(curr_start)} to {_format_ym(curr_end)})"
            )
    if overlap_notes:
        flags.append(
            VerificationFlag(
                flag_type="OVERLAPPING_EMPLOYMENT_DATES",
                text=(
                    "Employment timeline contains overlapping date intervals "
                    f"({'; '.join(overlap_notes[:2])}); clarify concurrent roles or consulting "
                    "scope neutrally during screening."
                ),
                evidence_refs=[],
            )
        )

    # 2. Unexplained employment gap >= 6 months between merged intervals (strictly neutral).
    if intervals:
        merged: list[tuple[tuple[int, int], tuple[int, int]]] = [
            (intervals[0][0], intervals[0][1])
        ]
        for start_ym, end_ym, _ in intervals[1:]:
            last_start, last_end = merged[-1]
            if _to_month_index(start_ym) <= _to_month_index(last_end) + 1:
                if _to_month_index(end_ym) > _to_month_index(last_end):
                    merged[-1] = (last_start, end_ym)
            else:
                merged.append((start_ym, end_ym))

        gap_notes: list[str] = []
        for idx in range(len(merged) - 1):
            gap_months = _to_month_index(merged[idx + 1][0]) - _to_month_index(merged[idx][1])
            if gap_months >= _EMPLOYMENT_GAP_MONTHS_THRESHOLD:
                gap_notes.append(
                    f"{gap_months}-month interval between {_format_ym(merged[idx][1])} "
                    f"and {_format_ym(merged[idx + 1][0])}"
                )
        if gap_notes:
            flags.append(
                VerificationFlag(
                    flag_type="UNEXPLAINED_EMPLOYMENT_GAP",
                    text=(
                        f"Chronological work history includes a {'; '.join(gap_notes[:2])}; "
                        "presented strictly neutrally for optional clarification without punitive scoring."
                    ),
                    evidence_refs=[],
                )
            )

    # 3. Keyword-only skills without contextual narrative.
    if parsed_cv.keyword_only_skills:
        skill_list = ", ".join(parsed_cv.keyword_only_skills[:6])
        flags.append(
            VerificationFlag(
                flag_type="KEYWORD_ONLY_SKILLS",
                text=(
                    f"Skills listed only as keywords without accompanying project context "
                    f"({skill_list}); verify hands-on depth during screening."
                ),
                evidence_refs=[],
            )
        )

    # 4. Sparse CV content (< 80 words, SRS §11.8).
    if parsed_cv.word_count < conf_cfg.sparse_cv_word_threshold:
        flags.append(
            VerificationFlag(
                flag_type="SPARSE_CV_CONTENT",
                text=(
                    f"Parsed CV snapshot contains {parsed_cv.word_count} words "
                    f"(below {conf_cfg.sparse_cv_word_threshold}-word richness threshold); "
                    "human review is recommended without penalizing candidate score."
                ),
                evidence_refs=[],
            )
        )

    # 5. High OCR noise (>= 0.250).
    if parsed_cv.ocr_noise_ratio >= _OCR_NOISE_THRESHOLD:
        flags.append(
            VerificationFlag(
                flag_type="HIGH_OCR_NOISE",
                text=(
                    f"Elevated OCR extraction noise ratio detected ({parsed_cv.ocr_noise_ratio}); "
                    "review original CV file manually before making screening decisions."
                ),
                evidence_refs=[],
            )
        )

    return flags
