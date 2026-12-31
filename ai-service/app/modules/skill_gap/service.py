import asyncio
from dataclasses import dataclass
import re
from typing import Literal, Protocol

from pydantic import ValidationError

from .engine import analyze_skill_gaps
from .schemas import (
    SanitizedSkillGapExplanationItem,
    SanitizedSkillGapExplanationRequest,
    SkillGapAIConfiguration,
    SkillGapAnalysisRequest,
    SkillGapAnalysisResponse,
    SkillGapGeneratedExplanationResponse,
)


class SkillGapAIConfigurationProvider(Protocol):
    async def get_configuration(self, tenant_id: str) -> SkillGapAIConfiguration:
        """Return the tenant's AI kill-switch and provider configuration."""


class SkillGapExplanationProvider(Protocol):
    @property
    def provider_name(self) -> str:
        """Return the provider identifier approved in AI configuration."""

    async def generate_explanations(
        self,
        context: SanitizedSkillGapExplanationRequest,
        *,
        timeout_seconds: float,
    ) -> SkillGapGeneratedExplanationResponse | dict[str, object]:
        """Generate explanations from the sanitized, structured analysis context."""


class MockSkillGapAIConfigurationProvider:
    async def get_configuration(self, _tenant_id: str) -> SkillGapAIConfiguration:
        if not _tenant_id.strip():
            raise ValueError("tenant ID must not be blank")
        return SkillGapAIConfiguration(
            enabled=False,
            provider_name=None,
            zero_retention_approved=False,
            timeout_seconds=15,
        )


class SkillGapAIProviderUnavailableError(RuntimeError):
    """Raised when configuration selects a provider with no matching adapter."""


@dataclass(frozen=True, slots=True)
class SkillGapAnalysisResult:
    analysis: SkillGapAnalysisResponse
    explanation_source: Literal["TEMPLATE", "EXTERNAL"]
    fallback_reason: str | None = None


class SkillGapAnalysisService:
    def __init__(
        self,
        configuration_provider: SkillGapAIConfigurationProvider | None = None,
        explanation_provider: SkillGapExplanationProvider | None = None,
    ) -> None:
        self._configuration_provider = (
            configuration_provider
            if configuration_provider is not None
            else MockSkillGapAIConfigurationProvider()
        )
        self._explanation_provider = explanation_provider

    async def analyze(
        self, request: SkillGapAnalysisRequest
    ) -> SkillGapAnalysisResult:
        analysis = SkillGapAnalysisResponse.model_validate(
            analyze_skill_gaps(request).model_dump()
        )
        analysis = _attach_template_reports(analysis)
        configuration = await self._configuration_provider.get_configuration(
            request.tenant_id
        )

        if not configuration.enabled:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_KILL_SWITCH_DISABLED"
            )
        if not configuration.zero_retention_approved:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "ZERO_RETENTION_NOT_APPROVED"
            )
        if configuration.provider_name is None:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_PROVIDER_NOT_SELECTED"
            )
        if (
            self._explanation_provider is None
            or self._explanation_provider.provider_name != configuration.provider_name
        ):
            raise SkillGapAIProviderUnavailableError(
                "The configured skill-gap explanation provider is unavailable."
            )

        safe_context = _create_sanitized_context(analysis)
        try:
            generated = await asyncio.wait_for(
                self._explanation_provider.generate_explanations(
                    safe_context,
                    timeout_seconds=configuration.timeout_seconds,
                ),
                timeout=configuration.timeout_seconds,
            )
            explanations = SkillGapGeneratedExplanationResponse.model_validate(
                generated
            )
        except asyncio.TimeoutError:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_PROVIDER_TIMEOUT"
            )
        except ValidationError:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_PROVIDER_INVALID_OUTPUT"
            )

        if not _generated_explanations_are_safe(explanations):
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_PROVIDER_UNSAFE_OUTPUT"
            )

        expected_keys = {item.skill_key for item in safe_context.items}
        actual_keys = {item.skill_key for item in explanations.items}
        if actual_keys != expected_keys:
            return SkillGapAnalysisResult(
                analysis, "TEMPLATE", "AI_PROVIDER_INVALID_OUTPUT"
            )

        explanation_by_key = {
            explanation.skill_key: explanation
            for explanation in explanations.items
        }
        explained_items = []
        for index, item in enumerate(analysis.items, start=1):
            explanation = explanation_by_key[f"skill_{index:04d}"]
            explained_items.append(
                item.model_copy(
                    update={
                        "rationale": explanation.rationale,
                        "verification_question": (
                            explanation.verification_question
                            or item.verification_question
                        ),
                    }
                )
            )

        validated_analysis = SkillGapAnalysisResponse.model_validate(
            analysis.model_copy(update={"items": explained_items}).model_dump()
        )
        return SkillGapAnalysisResult(validated_analysis, "EXTERNAL")


def _create_sanitized_context(
    analysis: SkillGapAnalysisResponse,
) -> SanitizedSkillGapExplanationRequest:
    return SanitizedSkillGapExplanationRequest(
        schema_version=analysis.schema_version,
        items=[
            SanitizedSkillGapExplanationItem(
                skill_key=f"skill_{index:04d}",
                requirement_type=item.requirement_type,
                gap_status=item.gap_status,
                evidence_state=item.evidence_state,
                target_level=item.target_level,
                actual_level=item.actual_level,
                severity=item.severity,
                ramp_up=item.ramp_up,
                estimate_label=item.estimate_label,
            )
            for index, item in enumerate(analysis.items, start=1)
        ],
    )


def _attach_template_reports(
    analysis: SkillGapAnalysisResponse,
) -> SkillGapAnalysisResponse:
    mandatory_gaps = [
        item.skill_name
        for item in analysis.items
        if item.requirement_type.value == "MANDATORY"
        and item.gap_status.value != "FULLY_MET"
    ]
    preferred_gaps = [
        item.skill_name
        for item in analysis.items
        if item.requirement_type.value == "PREFERRED"
        and item.gap_status.value != "FULLY_MET"
    ]
    demonstrated_strengths = [
        item.skill_name
        for item in analysis.items
        if item.gap_status.value == "FULLY_MET"
    ]
    mandatory_text = _format_skill_list(mandatory_gaps)
    preferred_text = _format_skill_list(preferred_gaps)
    strengths_text = _format_skill_list(demonstrated_strengths)

    return SkillGapAnalysisResponse.model_validate(
        analysis.model_copy(
            update={
                "recruiter_trainability_brief": (
                    f"Readiness tier: {analysis.readiness_tier.value}. "
                    f"Mandatory coverage: {analysis.mandatory_coverage_pct:g}%. "
                    f"Mandatory development areas: {mandatory_text}. "
                    f"Preferred development areas: {preferred_text}. "
                    f"The engine reports {analysis.critical_count} critical, "
                    f"{analysis.moderate_count} moderate, and "
                    f"{analysis.minor_count} minor gaps. Use the reported "
                    "evidence and proficiency levels for structured follow-up; "
                    "this brief is not a hiring recommendation."
                ),
                "candidate_growth_report": (
                    f"Your profile shows {analysis.mandatory_coverage_pct:g}% "
                    f"coverage of mandatory skills and "
                    f"{analysis.preferred_coverage_pct:g}% coverage of preferred "
                    f"skills. Demonstrated strengths: {strengths_text}. "
                    f"Growth areas in this comparison: "
                    f"{_format_skill_list(mandatory_gaps + preferred_gaps)}. "
                    "If you have experience with a skill marked not evidenced, "
                    "you can add a relevant project or work example to your "
                    "profile. This report is advisory and does not determine "
                    "your suitability."
                ),
            }
        ).model_dump()
    )


def _format_skill_list(skill_names: list[str]) -> str:
    if not skill_names:
        return "none identified"
    display_names = skill_names[:8]
    formatted = (
        display_names[0]
        if len(display_names) == 1
        else f"{', '.join(display_names[:-1])}, and {display_names[-1]}"
    )
    remaining = len(skill_names) - len(display_names)
    if remaining:
        return f"{formatted}, and {remaining} more"
    return formatted


_UNSAFE_EXPLANATION_PATTERNS = (
    re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b"),
    re.compile(r"\b(?:https?://|www\.)\S+", re.IGNORECASE),
    re.compile(r"(?<!\w)\+?\d[\d\s().-]{7,}\d(?!\w)"),
    re.compile(
        r"\b(?:hire|hiring|reject|ranking|ranked|best candidate|"
        r"race|religion|ethnicity|disability|sexual orientation|"
        r"marital status|pregnancy)\b",
        re.IGNORECASE,
    ),
)
_ALLOWED_SENTENCE_STARTS = {
    "a",
    "an",
    "based",
    "because",
    "can",
    "could",
    "for",
    "if",
    "it",
    "please",
    "the",
    "this",
    "use",
    "we",
    "when",
    "you",
    "your",
}


def _generated_explanations_are_safe(
    explanations: SkillGapGeneratedExplanationResponse,
) -> bool:
    generated_text = [
        text
        for item in explanations.items
        for text in (item.rationale, item.verification_question)
        if text is not None
    ]
    return all(
        not any(pattern.search(text) for pattern in _UNSAFE_EXPLANATION_PATTERNS)
        and not re.search(r"\d", text)
        and _uses_only_anonymous_sentence_starts(text)
        for text in generated_text
    )


def _uses_only_anonymous_sentence_starts(text: str) -> bool:
    for match in re.finditer(r"\b[A-Z][A-Za-z]{2,}\b", text):
        prefix = text[: match.start()].rstrip()
        if prefix and prefix[-1] not in ".!?":
            return False
        if match.group().casefold() not in _ALLOWED_SENTENCE_STARTS:
            return False
    return True


_default_service = SkillGapAnalysisService()


def get_skill_gap_analysis_service() -> SkillGapAnalysisService:
    return _default_service
