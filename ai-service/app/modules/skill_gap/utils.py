from decimal import Decimal

from .schemas import GapStatus, RampUp, SkillLevel

LEVEL_RANK: dict[SkillLevel, int] = {
    SkillLevel.BEGINNER: 1,
    SkillLevel.INTERMEDIATE: 2,
    SkillLevel.ADVANCED: 3,
    SkillLevel.EXPERT: 4,
}


def normalize_skill_name(value: str) -> str:
    return " ".join(value.casefold().split())


def level_rank(level: SkillLevel) -> int:
    return LEVEL_RANK[level]


def level_distance(actual_level: SkillLevel, target_level: SkillLevel) -> int:
    return max(0, level_rank(target_level) - level_rank(actual_level))


def ramp_up_from_distance(
    distance: Decimal,
    short_max_distance: Decimal,
    medium_max_distance: Decimal,
) -> RampUp:
    if distance <= short_max_distance:
        return RampUp.SHORT
    if distance <= medium_max_distance:
        return RampUp.MEDIUM
    return RampUp.LONG


def requirement_score(
    gap_status: GapStatus,
    actual_level: SkillLevel | None,
    target_level: SkillLevel,
) -> Decimal:
    if gap_status is GapStatus.FULLY_MET:
        return Decimal("1")
    if gap_status is GapStatus.TRANSFERABLE_ADJACENT:
        return Decimal("0.5")
    if gap_status is GapStatus.PROFICIENCY_DEFICIT and actual_level is not None:
        return Decimal(level_rank(actual_level)) / Decimal(level_rank(target_level))
    return Decimal("0")
