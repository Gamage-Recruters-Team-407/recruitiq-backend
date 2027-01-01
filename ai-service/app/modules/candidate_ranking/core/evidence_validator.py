"""Phase 3 Evidence Grounding Validator (SRS §11.8, §12.2 FR-EVL-001, BR-011).

Verifies that every `evidence_refs` citation on an AI-generated `CandidateEvaluation`
maps to a real `EvidenceItem` whose `verbatim_snippet` exists inside the candidate's
`ParsedCVSummary`. Strips fabricated citations and drops any `StrengthItem` left
with zero valid citations after fabricated refs are stripped.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re

from ..schemas import (
    CandidateEvaluation,
    DimensionScore,
    ParsedCVSummary,
    RiskItem,
    RisksAndFlags,
    SemanticMatchResult,
    StrengthItem,
    VerificationFlag,
)

_WS_RE = re.compile(r"\s+")


@dataclass(frozen=True)
class EvidenceValidationResult:
    """Result of validating all `evidence_refs` citations against the CV snapshot."""

    evaluation: CandidateEvaluation
    valid_evidence_ids: frozenset[str]
    dropped_refs: list[str] = field(default_factory=list)
    dropped_strengths_count: int = 0
    ungrounded_claim_count: int = 0
    warnings: list[str] = field(default_factory=list)


def _normalize_text(text: str) -> str:
    return _WS_RE.sub(" ", text).strip().lower()


def _build_cv_grounding_corpus(parsed_cv: ParsedCVSummary) -> str:
    parts: list[str] = []
    for section_text in parsed_cv.raw_text_sections.values():
        if section_text:
            parts.append(section_text)

    for entry in parsed_cv.employment_timeline:
        if isinstance(entry, dict):
            for value in entry.values():
                if isinstance(value, str) and value.strip():
                    parts.append(value)

    for entry in parsed_cv.education_entries:
        if isinstance(entry, dict):
            for value in entry.values():
                if isinstance(value, str) and value.strip():
                    parts.append(value)
                elif isinstance(value, int):
                    parts.append(str(value))

    for cert in parsed_cv.certifications:
        if cert:
            parts.append(cert)

    return _normalize_text(" ".join(parts))


def _resolve_verified_evidence_map(
    match_result: SemanticMatchResult,
    parsed_cv: ParsedCVSummary,
) -> tuple[frozenset[str], dict[str, str], list[str]]:
    """Return `(valid_evidence_ids, chunk_alias_to_id, warnings)`."""
    corpus = _build_cv_grounding_corpus(parsed_cv)
    valid_ids: set[str] = set()
    chunk_aliases: dict[str, str] = {}
    warnings: list[str] = []

    for idx, item in enumerate(match_result.evidence_items_json, start=1):
        evidence_id = item.evidence_id
        if not evidence_id:
            continue
        snippet_norm = _normalize_text(item.verbatim_snippet)
        if snippet_norm and snippet_norm in corpus:
            valid_ids.add(evidence_id)
            chunk_aliases[f"CHUNK-{idx}"] = evidence_id
            chunk_aliases[f"[CHUNK-{idx}]"] = evidence_id
        else:
            warnings.append(
                f"Evidence item '{evidence_id}' snippet was not found verbatim in parsed CV snapshot."
            )

    return frozenset(valid_ids), chunk_aliases, warnings


def _filter_refs(
    refs: list[str],
    valid_ids: frozenset[str],
    chunk_aliases: dict[str, str],
) -> tuple[list[str], list[str]]:
    kept: list[str] = []
    dropped: list[str] = []
    seen_kept: set[str] = set()

    for raw_ref in refs:
        normalized_ref = raw_ref.strip()
        resolved = chunk_aliases.get(normalized_ref, normalized_ref)
        if resolved in valid_ids:
            if resolved not in seen_kept:
                kept.append(resolved)
                seen_kept.add(resolved)
        else:
            dropped.append(raw_ref)

    return kept, dropped


def validate_evidence_grounding(
    evaluation: CandidateEvaluation,
    match_result: SemanticMatchResult,
    parsed_cv: ParsedCVSummary,
) -> EvidenceValidationResult:
    """Validate and clean all evidence citations on `CandidateEvaluation` (pure function)."""
    valid_ids, chunk_aliases, warnings = _resolve_verified_evidence_map(
        match_result, parsed_cv
    )

    dropped_refs: list[str] = []
    dropped_strengths_count = 0
    ungrounded_claim_count = 0

    # 1. Clean dimension_scores_json (keep all dimensions; strip fabricated refs).
    cleaned_dimensions: list[DimensionScore] = []
    for dim in evaluation.dimension_scores_json:
        kept, dropped = _filter_refs(dim.evidence_refs, valid_ids, chunk_aliases)
        if dropped:
            dropped_refs.extend(dropped)
            ungrounded_claim_count += len(dropped)
        cleaned_dimensions.append(dim.model_copy(update={"evidence_refs": kept}))

    # 2. Clean strengths_json; drop any strength whose cited refs were all fabricated (BR-011).
    cleaned_strengths: list[StrengthItem] = []
    for strength in evaluation.strengths_json:
        kept, dropped = _filter_refs(strength.evidence_refs, valid_ids, chunk_aliases)
        if dropped:
            dropped_refs.extend(dropped)
            ungrounded_claim_count += len(dropped)
            if not kept:
                dropped_strengths_count += 1
                warnings.append(
                    f"Dropped ungrounded strength claim after stripping fabricated refs: {dropped}"
                )
                continue
        cleaned_strengths.append(strength.model_copy(update={"evidence_refs": kept}))

    # 3. Clean risks_and_flags_json.risks and verification_flags.
    cleaned_risks: list[RiskItem] = []
    for risk in evaluation.risks_and_flags_json.risks:
        kept, dropped = _filter_refs(risk.evidence_refs, valid_ids, chunk_aliases)
        if dropped:
            dropped_refs.extend(dropped)
            ungrounded_claim_count += len(dropped)
        cleaned_risks.append(risk.model_copy(update={"evidence_refs": kept}))

    cleaned_flags: list[VerificationFlag] = []
    for flag in evaluation.risks_and_flags_json.verification_flags:
        kept, dropped = _filter_refs(flag.evidence_refs, valid_ids, chunk_aliases)
        if dropped:
            dropped_refs.extend(dropped)
            ungrounded_claim_count += len(dropped)
        cleaned_flags.append(flag.model_copy(update={"evidence_refs": kept}))

    if dropped_refs:
        warnings.append(
            f"Stripped {len(dropped_refs)} unverified evidence citation(s) (BR-011)."
        )

    cleaned_evaluation = evaluation.model_copy(
        update={
            "dimension_scores_json": cleaned_dimensions,
            "strengths_json": cleaned_strengths,
            "risks_and_flags_json": RisksAndFlags(
                risks=cleaned_risks,
                verification_flags=cleaned_flags,
            ),
        },
        deep=True,
    )

    return EvidenceValidationResult(
        evaluation=cleaned_evaluation,
        valid_evidence_ids=valid_ids,
        dropped_refs=dropped_refs,
        dropped_strengths_count=dropped_strengths_count,
        ungrounded_claim_count=ungrounded_claim_count,
        warnings=warnings,
    )
