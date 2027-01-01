"""Cached loader and JSON export helper for DEV-16 synthetic fixtures.

`export_fixtures_json(path)` serializes the full deterministic 90-candidate
dataset (plus job specs, tenant policies, and scenario lookup index) into
strict JSON so Express/TypeScript Vitest parity suites can validate the exact
same SRS payloads with Zod v4.
"""

from functools import lru_cache
import json
from pathlib import Path
from typing import Any

from .generator import DEFAULT_SEED, FixtureDataset, generate_fixture_dataset


@lru_cache(maxsize=4)
def get_fixture_dataset(seed: int = DEFAULT_SEED) -> FixtureDataset:
    """Return a cached deterministic FixtureDataset for the given seed."""
    return generate_fixture_dataset(seed=seed)


def clear_fixture_cache() -> None:
    """Clear the cached fixture dataset (useful for test isolation)."""
    get_fixture_dataset.cache_clear()


def serialize_dataset(dataset: FixtureDataset) -> dict[str, Any]:
    """Convert FixtureDataset into JSON-safe wire dicts using Pydantic mode='json'."""
    jobs_payload: dict[str, Any] = {}
    for job_id, spec in dataset.jobs.items():
        jobs_payload[job_id] = {
            "job_id": spec.job_id,
            "tenant_id": spec.tenant_id,
            "title": spec.title,
            "domain_name": spec.domain_name,
            "target_experience_years": str(spec.target_experience_years),
            "weights": spec.weights.model_dump(mode="json"),
            "requirement_version": spec.requirement_version,
            "blind_mode_enabled": spec.blind_mode_enabled,
            "strict_academic_anonymization": spec.strict_academic_anonymization,
            "recruiter_ids": list(spec.recruiter_ids),
            "hiring_manager_ids": list(spec.hiring_manager_ids),
            "interviewer_ids": list(spec.interviewer_ids),
        }

    candidates_payload: list[dict[str, Any]] = []
    for rec in dataset.candidates:
        candidates_payload.append(
            {
                "application_id": rec.application_id,
                "candidate_id": rec.candidate_id,
                "job_id": rec.job_id,
                "tenant_id": rec.tenant_id,
                "scenario_tag": rec.scenario_tag,
                "semantic_match": rec.semantic_match.model_dump(mode="json"),
                "skill_gap": rec.skill_gap.model_dump(mode="json"),
                "parsed_cv": rec.parsed_cv.model_dump(mode="json"),
                "stage_context": rec.stage_context.model_dump(mode="json"),
                "panel_scorecard": (
                    rec.panel_scorecard.model_dump(mode="json")
                    if rec.panel_scorecard is not None
                    else None
                ),
                "reference_evaluation": rec.reference_evaluation.model_dump(mode="json"),
            }
        )

    return {
        "seed": dataset.seed,
        "schema_version": "1.0.0",
        "counts": {
            "jobs": len(dataset.jobs),
            "candidates": len(dataset.candidates),
            "scenarios": len(dataset.scenario_index),
        },
        "scenario_index": dict(sorted(dataset.scenario_index.items())),
        "tenant_policies": {
            tenant_id: policy.model_dump(mode="json")
            for tenant_id, policy in sorted(dataset.tenant_policies.items())
        },
        "jobs": jobs_payload,
        "candidates": candidates_payload,
    }


def export_fixtures_json(
    path: str | Path,
    *,
    seed: int = DEFAULT_SEED,
    indent: int = 2,
) -> Path:
    """Export the deterministic fixture dataset to a JSON file for cross-language parity tests."""
    output_path = Path(path)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    dataset = get_fixture_dataset(seed=seed)
    payload = serialize_dataset(dataset)
    output_path.write_text(
        json.dumps(payload, indent=indent, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return output_path
