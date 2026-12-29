"""Deterministic synthetic fixture suite for DEV-16 Candidate Ranking & Evaluation.

Generates 3 jobs x 30 candidates = 90 candidates spanning 2 tenants, including
the exact SRS Page 87 / Page 107 Candidate #C-1042 worked example and all 15
mandatory edge-case scenarios.
"""

from .dataset import (
    clear_fixture_cache,
    export_fixtures_json,
    get_fixture_dataset,
)
from .generator import (
    DEFAULT_SEED,
    CandidateFixtureRecord,
    FixtureDataset,
    JobFixtureSpec,
    classify_confidence_band,
    classify_readiness_tier,
    classify_tier,
    compute_exact_composite,
    generate_fixture_dataset,
)

__all__ = [
    "DEFAULT_SEED",
    "JobFixtureSpec",
    "CandidateFixtureRecord",
    "FixtureDataset",
    "compute_exact_composite",
    "classify_tier",
    "classify_confidence_band",
    "classify_readiness_tier",
    "generate_fixture_dataset",
    "get_fixture_dataset",
    "clear_fixture_cache",
    "export_fixtures_json",
]
