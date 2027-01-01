"""Structured Gemini LLM adapter implementing `EvaluationLLMPort` (AI-SPEC-05).

Uses Python stdlib `urllib.request` with `responseMimeType: "application/json"` so
it runs cleanly with zero external SDK dependencies in `ai-service/.venv`.
NEVER makes live network calls unless explicitly configured with `api_key` and
`LLM_PROVIDER=gemini` (or an injected `http_opener` in unit tests).
"""

from __future__ import annotations

import json
import os
import socket
from typing import Any, Callable, Optional
import urllib.error
import urllib.parse
import urllib.request

from pydantic import ValidationError

from app.modules.candidate_ranking.core.proficiency import (
    detect_verification_flags,
    infer_skill_proficiencies,
)
from app.modules.candidate_ranking.core.sanitizer import (
    extract_academic_identifiers,
    sanitize_cv_summary,
    sanitize_evidence_items,
)
from app.modules.candidate_ranking.ports.llm import (
    EvaluationLLMError,
    EvaluationLLMSchemaError,
    EvaluationLLMTimeoutError,
)
from app.modules.candidate_ranking.prompts import build_evaluation_prompt
from app.modules.candidate_ranking.schemas import (
    CandidateEvaluation,
    EvaluationGenerateRequest,
)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
SUPPORTED_GEMINI_MODELS: frozenset[str] = frozenset(
    {"gemini-2.5-flash", "gemini-2.5-pro"}
)
_DEFAULT_ENDPOINT_BASE = "https://generativelanguage.googleapis.com/v1beta"


class GeminiLLMAdapter:
    """Zero-dependency stdlib HTTP implementation of `EvaluationLLMPort` for Gemini."""

    def __init__(
        self,
        *,
        api_key: Optional[str] = None,
        model_name: str = DEFAULT_GEMINI_MODEL,
        endpoint_base: str = _DEFAULT_ENDPOINT_BASE,
        reranker_version: str = "BAAI/bge-reranker-v2-m3",
        schema_version: str = "1.0.0",
        http_opener: Optional[Callable[..., Any]] = None,
        allow_live_network: Optional[bool] = None,
    ) -> None:
        normalized_model = model_name.strip()
        if normalized_model not in SUPPORTED_GEMINI_MODELS:
            raise ValueError(
                f"Unsupported Gemini model {model_name!r}. "
                f"Supported: {sorted(SUPPORTED_GEMINI_MODELS)}."
            )
        self._api_key = (api_key or "").strip()
        self._model_name = normalized_model
        self._endpoint_base = endpoint_base.rstrip("/")
        self._reranker_version = reranker_version
        self._schema_version = schema_version
        self._http_opener = http_opener
        self._allow_live_network = allow_live_network

    @property
    def provider_name(self) -> str:
        return "gemini"

    @property
    def model_version(self) -> str:
        return self._model_name

    def _ensure_network_permitted(self) -> None:
        if not self._api_key:
            raise EvaluationLLMError(
                "GeminiLLMAdapter cannot invoke API: GEMINI_API_KEY is not configured."
            )
        if self._http_opener is not None:
            return
        env_enabled = os.getenv("LLM_PROVIDER", "fake").strip().lower() == "gemini"
        live_ok = (
            self._allow_live_network
            if self._allow_live_network is not None
            else env_enabled
        )
        if not live_ok:
            raise EvaluationLLMError(
                "Live Gemini network calls are disabled unless LLM_PROVIDER='gemini'."
            )

    def _build_request_body(
        self,
        request: EvaluationGenerateRequest,
        *,
        temperature: float,
    ) -> tuple[dict[str, Any], str, str]:
        sanitized_cv_res = sanitize_cv_summary(request.parsed_cv, request.tenant_policy)
        institutions, grad_years = extract_academic_identifiers(request.parsed_cv)
        sanitized_evidence, _, _ = sanitize_evidence_items(
            request.match_result.evidence_items_json,
            candidate_name=request.parsed_cv.candidate_name,
            strict_academic=request.tenant_policy.strict_academic_anonymization,
            institutions=institutions,
            graduation_years=grad_years,
        )
        sanitized_match = request.match_result.model_copy(
            update={"evidence_items_json": sanitized_evidence}
        )
        rule_proficiencies = infer_skill_proficiencies(
            sanitized_cv_res.sanitized_cv,
            sanitized_match,
            request.skill_gap_report,
        )
        rule_flags = detect_verification_flags(
            sanitized_cv_res.sanitized_cv,
            sanitized_match,
        )
        built_prompt = build_evaluation_prompt(
            sanitized_cv_res.sanitized_cv,
            sanitized_match,
            request.skill_gap_report,
            request.tenant_policy,
            rule_proficiencies,
            rule_flags,
        )

        payload: dict[str, Any] = {
            "systemInstruction": {
                "parts": [{"text": built_prompt.system_prompt}],
            },
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": built_prompt.user_prompt}],
                }
            ],
            "generationConfig": {
                "temperature": float(temperature),
                "responseMimeType": "application/json",
            },
        }
        return payload, built_prompt.template_version, built_prompt.prompt_hash

    @staticmethod
    def _extract_response_text(envelope: dict[str, Any]) -> str:
        candidates = envelope.get("candidates")
        if not isinstance(candidates, list) or not candidates:
            raise EvaluationLLMSchemaError(
                "Gemini API response contained no candidate completions."
            )
        first = candidates[0]
        content = first.get("content") if isinstance(first, dict) else None
        parts = content.get("parts") if isinstance(content, dict) else None
        if not isinstance(parts, list) or not parts:
            raise EvaluationLLMSchemaError(
                "Gemini API response candidate contained no text parts."
            )
        text = parts[0].get("text") if isinstance(parts[0], dict) else None
        if not isinstance(text, str) or not text.strip():
            raise EvaluationLLMSchemaError(
                "Gemini API response text part was empty."
            )
        return text.strip()

    def generate_evaluation(
        self,
        request: EvaluationGenerateRequest,
        *,
        prompt_template_version: str = "1.0.0",
        prompt_hash: Optional[str] = None,
        temperature: float = 0.0,
        timeout_seconds: float = 15.0,
    ) -> CandidateEvaluation:
        self._ensure_network_permitted()

        body_dict, built_version, built_hash = self._build_request_body(
            request,
            temperature=temperature,
        )
        effective_version = prompt_template_version or built_version
        effective_hash = prompt_hash or built_hash

        query = urllib.parse.urlencode({"key": self._api_key})
        url = f"{self._endpoint_base}/models/{self._model_name}:generateContent?{query}"
        encoded_body = json.dumps(body_dict).encode("utf-8")

        http_request = urllib.request.Request(
            url=url,
            data=encoded_body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )

        opener = self._http_opener or urllib.request.urlopen
        try:
            with opener(http_request, timeout=timeout_seconds) as response:
                raw_bytes = response.read()
        except (TimeoutError, socket.timeout) as exc:
            raise EvaluationLLMTimeoutError(
                f"Gemini API request timed out after {timeout_seconds:.1f}s."
            ) from exc
        except urllib.error.HTTPError as exc:
            raise EvaluationLLMError(
                f"Gemini API returned HTTP {exc.code}."
            ) from exc
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if isinstance(reason, (TimeoutError, socket.timeout)):
                raise EvaluationLLMTimeoutError(
                    f"Gemini API request timed out after {timeout_seconds:.1f}s."
                ) from exc
            raise EvaluationLLMError(
                "Gemini API network error occurred."
            ) from exc
        except Exception as exc:
            raise EvaluationLLMError(
                f"Unexpected Gemini adapter error: {type(exc).__name__}."
            ) from exc

        try:
            envelope = json.loads(raw_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise EvaluationLLMSchemaError(
                "Gemini API returned non-JSON HTTP payload."
            ) from exc

        if not isinstance(envelope, dict):
            raise EvaluationLLMSchemaError(
                "Gemini API response root must be a JSON object."
            )

        raw_json_text = self._extract_response_text(envelope)
        try:
            parsed_eval_payload = json.loads(raw_json_text)
        except json.JSONDecodeError as exc:
            raise EvaluationLLMSchemaError(
                "Gemini completion text was not valid JSON."
            ) from exc

        if not isinstance(parsed_eval_payload, dict):
            raise EvaluationLLMSchemaError(
                "Gemini completion JSON must be an object matching CandidateEvaluation."
            )

        parsed_eval_payload.setdefault(
            "prompt_model_version", f"{self._model_name}@{effective_version}"
        )
        parsed_eval_payload["prompt_hash"] = effective_hash
        parsed_eval_payload.setdefault("reranker_version", self._reranker_version)
        parsed_eval_payload.setdefault("schema_version", self._schema_version)

        try:
            return CandidateEvaluation.model_validate(parsed_eval_payload)
        except ValidationError as exc:
            raise EvaluationLLMSchemaError(
                f"Gemini output failed CandidateEvaluation Pydantic validation: {exc.error_count()} error(s)."
            ) from exc
