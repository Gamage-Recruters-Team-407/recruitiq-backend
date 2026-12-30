// DEV-16 | evaluations | Server-side Blind Screening Filter & PII Scrubbing (FR-EVL-006, AC-015, SRS §12.6)
import type {
  ActorRole,
  AssessmentSummaryResponse,
  CandidateEvaluation,
  ComparativeDeltaAttributes,
  DimensionScore,
  EvaluationHistoryResponse,
  EvidenceRefItem,
  ProficiencyInference,
  RankedCandidate,
  RiskItem,
  StrengthItem,
  SuggestedQuestion,
  TenantPolicyConfig,
  VerificationFlag,
} from './evaluations.types';

export const STAGE_PROGRESSION = [
  'APPLIED',
  'SCREENING',
  'AI_REVIEW',
  'SHORTLISTED',
  'INTERVIEW',
  'INTERVIEW_PANEL',
  'FINAL_INTERVIEW',
  'OFFER',
  'HIRED',
] as const;

export type PipelineStageName = (typeof STAGE_PROGRESSION)[number];

export interface CandidateIdentityMetadata {
  displayName?: string;
  email?: string;
  phone?: string;
  academicInstitutions?: readonly string[];
  graduationYears?: readonly (string | number)[];
}

export interface BlindVisibilityDecision {
  blindActive: boolean;
  academicMasked: boolean;
  canViewUnmaskedPii: boolean;
  unmaskStage: string | null;
}

export interface BlindFilterContext {
  actorRole: ActorRole;
  currentStage?: string | null;
  policy: TenantPolicyConfig;
  candidateIdentity?: CandidateIdentityMetadata;
}

export interface SanitizeBlindTextOptions {
  blindActive: boolean;
  academicMasked: boolean;
  candidateIdentity?: CandidateIdentityMetadata;
}

const REDACTED_TOKEN = '[REDACTED]';
const HIDDEN_BY_POLICY = 'Hidden by policy';

const STAGE_INDEX_MAP = new Map<string, number>(
  STAGE_PROGRESSION.map((stage, idx) => [stage, idx]),
);

const HONORIFIC_TOKENS = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'dr',
  'prof',
  'sir',
  'madam',
  'mx',
]);

const GENERIC_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const GENERIC_PHONE_RE =
  /(?<!\w)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\w)/g;

const GENERIC_UNIVERSITY_OF_RE =
  /\bUniversity\s+of\s+[A-Z][A-Za-z&.-]*(?:\s+(?:of\s+)?[A-Z][A-Za-z&.-]*){0,5}\b/g;
const GENERIC_ACADEMIC_SUFFIX_RE =
  /\b[A-Z][A-Za-z&.-]*(?:\s+[A-Z][A-Za-z&.-]*){0,4}\s+(?:University|Institute\s+of\s+Technology|Polytechnic|College(?:\s+of\s+[A-Z][A-Za-z&.-]*)?)\b/g;
const CONTEXTUAL_GRAD_YEAR_RE = /\b(graduated\s+in|class\s+of)\s+(?:19|20)\d{2}\b/gi;
const PAREN_GRAD_YEAR_RE = /\(\s*(?:19|20)\d{2}\s*\)/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeStage(stage: string | null | undefined): string | null {
  if (typeof stage !== 'string') return null;
  const trimmed = stage.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Returns `true` iff both stages are recognized in `STAGE_PROGRESSION` and
 * `currentStage` is at or past `unmaskStage`. Fails closed (`false`) on unknown/missing stages.
 */
export function isUnmaskStageReached(
  currentStage: string | null | undefined,
  unmaskStage: string | null | undefined,
): boolean {
  const currNorm = normalizeStage(currentStage);
  const unmaskNorm = normalizeStage(unmaskStage);
  if (!currNorm || !unmaskNorm) return false;

  const currIdx = STAGE_INDEX_MAP.get(currNorm);
  const unmaskIdx = STAGE_INDEX_MAP.get(unmaskNorm);
  if (currIdx === undefined || unmaskIdx === undefined) return false;

  return currIdx >= unmaskIdx;
}

/**
 * Single authoritative decision function governing blind-mode visibility by role,
 * pipeline stage, and tenant policy (SRS §12.6 & AC-015).
 */
export function resolveBlindVisibility(
  actorRole: ActorRole,
  currentStage: string | null | undefined,
  policy: TenantPolicyConfig,
): BlindVisibilityDecision {
  const neverUnmaskedRole = actorRole === 'CANDIDATE' || actorRole === 'SUPER_ADMIN';

  if (!policy.blind_mode_enabled) {
    return {
      blindActive: false,
      academicMasked: false,
      canViewUnmaskedPii: !neverUnmaskedRole,
      unmaskStage: null,
    };
  }

  const reached = isUnmaskStageReached(currentStage, policy.unmask_stage);
  const canViewUnmaskedPii = reached && !neverUnmaskedRole;
  const blindActive = !canViewUnmaskedPii;
  const academicMasked = blindActive && policy.strict_academic_anonymization === true;

  return {
    blindActive,
    academicMasked,
    canViewUnmaskedPii,
    unmaskStage: policy.unmask_stage,
  };
}

/**
 * Deeply scrubs PII (email, phone, candidate name) and optionally academic institutions /
 * graduation years from narrative text before responses leave the server.
 */
export function sanitizeBlindFreeText(
  text: string,
  options: SanitizeBlindTextOptions,
): string {
  if (!text || (!options.blindActive && !options.academicMasked)) {
    return text;
  }

  let working = text;
  const identity = options.candidateIdentity;

  if (options.blindActive) {
    // Scrub structured contact PII first so name-based emails cannot leak domains.
    if (identity?.email && identity.email.trim().length > 0) {
      const explicitEmailRe = new RegExp(escapeRegExp(identity.email.trim()), 'gi');
      working = working.replace(explicitEmailRe, REDACTED_TOKEN);
    }
    working = working.replace(GENERIC_EMAIL_RE, REDACTED_TOKEN);

    if (identity?.phone && identity.phone.trim().length > 0) {
      const explicitPhoneRe = new RegExp(escapeRegExp(identity.phone.trim()), 'gi');
      working = working.replace(explicitPhoneRe, REDACTED_TOKEN);
    }
    working = working.replace(GENERIC_PHONE_RE, REDACTED_TOKEN);

    if (identity?.displayName && identity.displayName.trim().length > 0) {
      const normalizedName = identity.displayName.trim().replace(/\s+/g, ' ');
      const fullNameRe = new RegExp(`(?<!\\w)${escapeRegExp(normalizedName)}(?!\\w)`, 'gi');
      working = working.replace(fullNameRe, REDACTED_TOKEN);

      const parts = (normalizedName.match(/[A-Za-z]{3,}/g) ?? [])
        .filter((part) => !HONORIFIC_TOKENS.has(part.toLowerCase()))
        .sort((a, b) => b.length - a.length);

      for (const part of new Set(parts)) {
        const tokenRe = new RegExp(`\\b${escapeRegExp(part)}\\b`, 'gi');
        working = working.replace(tokenRe, REDACTED_TOKEN);
      }
    }
  }

  if (options.academicMasked) {
    const institutions = [...new Set(
      (identity?.academicInstitutions ?? [])
        .map((inst) => inst.trim())
        .filter((inst) => inst.length > 0),
    )].sort((a, b) => b.length - a.length);

    for (const inst of institutions) {
      const instRe = new RegExp(`(?<!\\w)${escapeRegExp(inst)}(?!\\w)`, 'gi');
      working = working.replace(instRe, HIDDEN_BY_POLICY);
    }

    working = working.replace(GENERIC_UNIVERSITY_OF_RE, (matched) =>
      matched.toLowerCase().includes(HIDDEN_BY_POLICY.toLowerCase()) ? matched : HIDDEN_BY_POLICY,
    );
    working = working.replace(GENERIC_ACADEMIC_SUFFIX_RE, (matched) =>
      matched.toLowerCase().includes(HIDDEN_BY_POLICY.toLowerCase()) ? matched : HIDDEN_BY_POLICY,
    );

    for (const rawYear of identity?.graduationYears ?? []) {
      const yearStr = String(rawYear).trim();
      if (/^(?:19|20)\d{2}$/.test(yearStr)) {
        const yearRe = new RegExp(`\\b${escapeRegExp(yearStr)}\\b`, 'g');
        working = working.replace(yearRe, HIDDEN_BY_POLICY);
      }
    }

    working = working.replace(CONTEXTUAL_GRAD_YEAR_RE, `$1 ${HIDDEN_BY_POLICY}`);
    working = working.replace(PAREN_GRAD_YEAR_RE, `(${HIDDEN_BY_POLICY})`);
  }

  return working;
}

function scrubEvidenceRefs(
  refs: readonly EvidenceRefItem[],
  opts: SanitizeBlindTextOptions,
): EvidenceRefItem[] {
  return refs.map((ref) => {
    if (typeof ref === 'string') return ref;
    return {
      ...ref,
      verbatim_snippet: sanitizeBlindFreeText(ref.verbatim_snippet, opts),
      ...(ref.source_label !== undefined
        ? { source_label: sanitizeBlindFreeText(ref.source_label, opts) }
        : {}),
    };
  });
}

function scrubDimensionScores(
  dims: readonly DimensionScore[],
  opts: SanitizeBlindTextOptions,
): DimensionScore[] {
  return dims.map((dim) => ({
    ...dim,
    explanation: sanitizeBlindFreeText(dim.explanation, opts),
    evidence_refs: scrubEvidenceRefs(dim.evidence_refs, opts),
  }));
}

function scrubStrengths(
  strengths: readonly StrengthItem[],
  opts: SanitizeBlindTextOptions,
): StrengthItem[] {
  return strengths.map((item) => ({
    ...item,
    text: sanitizeBlindFreeText(item.text, opts),
    evidence_refs: scrubEvidenceRefs(item.evidence_refs, opts),
  }));
}

function scrubRisks(
  risks: readonly RiskItem[],
  opts: SanitizeBlindTextOptions,
): RiskItem[] {
  return risks.map((item) => ({
    ...item,
    text: sanitizeBlindFreeText(item.text, opts),
    evidence_refs: scrubEvidenceRefs(item.evidence_refs, opts),
  }));
}

function scrubFlags(
  flags: readonly VerificationFlag[],
  opts: SanitizeBlindTextOptions,
): VerificationFlag[] {
  return flags.map((item) => ({
    ...item,
    text: sanitizeBlindFreeText(item.text, opts),
    evidence_refs: scrubEvidenceRefs(item.evidence_refs, opts),
  }));
}

function scrubProficiencies(
  items: readonly ProficiencyInference[],
  opts: SanitizeBlindTextOptions,
): ProficiencyInference[] {
  return items.map((item) => ({
    ...item,
    justification: sanitizeBlindFreeText(item.justification, opts),
    ...(item.evidence_refs !== undefined
      ? { evidence_refs: scrubEvidenceRefs(item.evidence_refs, opts) }
      : {}),
  }));
}

function scrubQuestions(
  items: readonly SuggestedQuestion[],
  opts: SanitizeBlindTextOptions,
): SuggestedQuestion[] {
  return items.map((q) => ({
    ...q,
    question: sanitizeBlindFreeText(q.question, opts),
    rationale: sanitizeBlindFreeText(q.rationale, opts),
    strong_answer_indicators: q.strong_answer_indicators.map((ind) =>
      sanitizeBlindFreeText(ind, opts),
    ),
  }));
}

function scrubComparativeDeltas(
  deltas: ComparativeDeltaAttributes,
  opts: SanitizeBlindTextOptions,
): ComparativeDeltaAttributes {
  return {
    ...deltas,
    top_differentiators: deltas.top_differentiators.map((d) =>
      sanitizeBlindFreeText(d, opts),
    ),
    key_tradeoffs: deltas.key_tradeoffs.map((t) => sanitizeBlindFreeText(t, opts)),
  };
}

function resolveDisplayNameIfAllowed(
  visibility: BlindVisibilityDecision,
  candidateIdentity?: CandidateIdentityMetadata,
): string | undefined {
  if (visibility.blindActive || !visibility.canViewUnmaskedPii) {
    return undefined;
  }
  const raw = candidateIdentity?.displayName?.trim();
  return raw && raw.length > 0 ? raw : undefined;
}

/**
 * Applies role- and stage-aware blind filtering to a `CandidateEvaluation`.
 * Physically omits `candidate_display_name` whenever blind mode is active or
 * the actor role cannot view unmasked PII (AC-015), and strips suggested questions
 * for `SUPER_ADMIN` (SRS §12.6).
 */
export function applyBlindFilterToEvaluation(
  evaluation: CandidateEvaluation,
  ctx: BlindFilterContext,
): CandidateEvaluation {
  const visibility = resolveBlindVisibility(ctx.actorRole, ctx.currentStage, ctx.policy);
  const sanitizeOpts: SanitizeBlindTextOptions = {
    blindActive: visibility.blindActive,
    academicMasked: visibility.academicMasked,
    candidateIdentity: ctx.candidateIdentity,
  };

  const { candidate_display_name: _strippedName, ...baseEvaluation } = evaluation;
  const allowedDisplayName = resolveDisplayNameIfAllowed(visibility, ctx.candidateIdentity);

  const filteredQuestions: SuggestedQuestion[] =
    ctx.actorRole === 'SUPER_ADMIN'
      ? []
      : visibility.blindActive
        ? scrubQuestions(baseEvaluation.suggested_questions_json, sanitizeOpts)
        : baseEvaluation.suggested_questions_json.map((q) => ({
            ...q,
            strong_answer_indicators: [...q.strong_answer_indicators],
          }));

  const latestOverride =
    baseEvaluation.latest_override === undefined
      ? undefined
      : baseEvaluation.latest_override === null
        ? null
        : {
            ...baseEvaluation.latest_override,
            commentary:
              visibility.blindActive && baseEvaluation.latest_override.commentary !== null
                ? sanitizeBlindFreeText(baseEvaluation.latest_override.commentary, sanitizeOpts)
                : baseEvaluation.latest_override.commentary,
          };

  return {
    ...baseEvaluation,
    ...(allowedDisplayName !== undefined ? { candidate_display_name: allowedDisplayName } : {}),
    blind_mode_applied: visibility.blindActive,
    unmask_stage: visibility.unmaskStage,
    academic_masked: visibility.academicMasked,
    executive_summary: visibility.blindActive
      ? sanitizeBlindFreeText(baseEvaluation.executive_summary, sanitizeOpts)
      : baseEvaluation.executive_summary,
    dimension_scores_json: visibility.blindActive
      ? scrubDimensionScores(baseEvaluation.dimension_scores_json, sanitizeOpts)
      : baseEvaluation.dimension_scores_json.map((d) => ({ ...d, evidence_refs: [...d.evidence_refs] })),
    strengths_json: visibility.blindActive
      ? scrubStrengths(baseEvaluation.strengths_json, sanitizeOpts)
      : baseEvaluation.strengths_json.map((s) => ({ ...s, evidence_refs: [...s.evidence_refs] })),
    risks_and_flags_json: visibility.blindActive
      ? {
          risks: scrubRisks(baseEvaluation.risks_and_flags_json.risks, sanitizeOpts),
          verification_flags: scrubFlags(
            baseEvaluation.risks_and_flags_json.verification_flags,
            sanitizeOpts,
          ),
        }
      : {
          risks: baseEvaluation.risks_and_flags_json.risks.map((r) => ({
            ...r,
            evidence_refs: [...r.evidence_refs],
          })),
          verification_flags: baseEvaluation.risks_and_flags_json.verification_flags.map((f) => ({
            ...f,
            evidence_refs: [...f.evidence_refs],
          })),
        },
    proficiency_inferences_json: visibility.blindActive
      ? scrubProficiencies(baseEvaluation.proficiency_inferences_json, sanitizeOpts)
      : baseEvaluation.proficiency_inferences_json.map((p) => ({ ...p })),
    suggested_questions_json: filteredQuestions,
    comparative_delta_attributes: visibility.blindActive
      ? scrubComparativeDeltas(baseEvaluation.comparative_delta_attributes, sanitizeOpts)
      : {
          ...baseEvaluation.comparative_delta_attributes,
          top_differentiators: [...baseEvaluation.comparative_delta_attributes.top_differentiators],
          key_tradeoffs: [...baseEvaluation.comparative_delta_attributes.key_tradeoffs],
        },
    ...(latestOverride !== undefined ? { latest_override: latestOverride } : {}),
  };
}

/**
 * Applies blind filtering to a single `RankedCandidate` leaderboard row.
 * Physically omits `candidate_display_name` when blind mode is active or role is restricted.
 */
export function applyBlindFilterToLeaderboardItem(
  item: RankedCandidate,
  ctx: BlindFilterContext,
): RankedCandidate {
  const effectiveStage = ctx.currentStage ?? item.current_stage;
  const visibility = resolveBlindVisibility(ctx.actorRole, effectiveStage, ctx.policy);
  const sanitizeOpts: SanitizeBlindTextOptions = {
    blindActive: visibility.blindActive,
    academicMasked: visibility.academicMasked,
    candidateIdentity: ctx.candidateIdentity,
  };

  const { candidate_display_name: _strippedName, ...baseItem } = item;
  const allowedDisplayName = resolveDisplayNameIfAllowed(visibility, ctx.candidateIdentity);

  return {
    ...baseItem,
    ...(allowedDisplayName !== undefined ? { candidate_display_name: allowedDisplayName } : {}),
    blind_mode_applied: visibility.blindActive,
    ...(baseItem.comparative_delta_attributes !== undefined
      ? {
          comparative_delta_attributes: visibility.blindActive
            ? scrubComparativeDeltas(baseItem.comparative_delta_attributes, sanitizeOpts)
            : {
                ...baseItem.comparative_delta_attributes,
                top_differentiators: [...baseItem.comparative_delta_attributes.top_differentiators],
                key_tradeoffs: [...baseItem.comparative_delta_attributes.key_tradeoffs],
              },
        }
      : {}),
  };
}

/**
 * Applies blind filtering to an `EvaluationHistoryResponse`.
 * Scrubs free-text override commentary when blind mode is active.
 */
export function applyBlindFilterToHistory(
  history: EvaluationHistoryResponse,
  ctx: BlindFilterContext,
): EvaluationHistoryResponse {
  const visibility = resolveBlindVisibility(ctx.actorRole, ctx.currentStage, ctx.policy);
  const sanitizeOpts: SanitizeBlindTextOptions = {
    blindActive: visibility.blindActive,
    academicMasked: visibility.academicMasked,
    candidateIdentity: ctx.candidateIdentity,
  };

  return {
    ...history,
    versions: history.versions.map((v) => ({ ...v })),
    overrides: history.overrides.map((ov) => ({
      ...ov,
      commentary:
        visibility.blindActive && ov.commentary !== null
          ? sanitizeBlindFreeText(ov.commentary, sanitizeOpts)
          : ov.commentary,
    })),
  };
}

/**
 * Applies blind filtering to a consolidated Decision Profile (`AssessmentSummaryResponse`, FR-EVL-008).
 * Physically omits `candidate_display_name` when blind mode is active and scrubs free-text narratives.
 */
export function applyBlindFilterToAssessmentSummary(
  summary: AssessmentSummaryResponse,
  ctx: BlindFilterContext,
): AssessmentSummaryResponse {
  const effectiveStage = ctx.currentStage ?? summary.current_stage;
  const visibility = resolveBlindVisibility(ctx.actorRole, effectiveStage, ctx.policy);
  const sanitizeOpts: SanitizeBlindTextOptions = {
    blindActive: visibility.blindActive,
    academicMasked: visibility.academicMasked,
    candidateIdentity: ctx.candidateIdentity,
  };

  const { candidate_display_name: _strippedName, ...baseSummary } = summary;
  const allowedDisplayName = resolveDisplayNameIfAllowed(visibility, ctx.candidateIdentity);

  const aiEvalSummary =
    baseSummary.ai_evaluation_summary === null
      ? null
      : {
          ...baseSummary.ai_evaluation_summary,
          executive_summary: visibility.blindActive
            ? sanitizeBlindFreeText(baseSummary.ai_evaluation_summary.executive_summary, sanitizeOpts)
            : baseSummary.ai_evaluation_summary.executive_summary,
          dimension_scores_json: visibility.blindActive
            ? scrubDimensionScores(baseSummary.ai_evaluation_summary.dimension_scores_json, sanitizeOpts)
            : baseSummary.ai_evaluation_summary.dimension_scores_json.map((d) => ({
                ...d,
                evidence_refs: [...d.evidence_refs],
              })),
          latest_override:
            baseSummary.ai_evaluation_summary.latest_override === null
              ? null
              : {
                  ...baseSummary.ai_evaluation_summary.latest_override,
                  commentary:
                    visibility.blindActive &&
                    baseSummary.ai_evaluation_summary.latest_override.commentary !== null
                      ? sanitizeBlindFreeText(
                          baseSummary.ai_evaluation_summary.latest_override.commentary,
                          sanitizeOpts,
                        )
                      : baseSummary.ai_evaluation_summary.latest_override.commentary,
                },
        };

  const humanPanel =
    baseSummary.human_panel_assessment === null
      ? null
      : {
          ...baseSummary.human_panel_assessment,
          dimension_averages: { ...baseSummary.human_panel_assessment.dimension_averages },
          ...(baseSummary.human_panel_assessment.recommendation_summary !== undefined
            ? {
                recommendation_summary:
                  visibility.blindActive &&
                  baseSummary.human_panel_assessment.recommendation_summary !== null
                    ? sanitizeBlindFreeText(
                        baseSummary.human_panel_assessment.recommendation_summary,
                        sanitizeOpts,
                      )
                    : baseSummary.human_panel_assessment.recommendation_summary,
              }
            : {}),
        };

  return {
    ...baseSummary,
    ...(allowedDisplayName !== undefined ? { candidate_display_name: allowedDisplayName } : {}),
    blind_mode_applied: visibility.blindActive,
    unmask_stage: visibility.unmaskStage,
    ai_semantic_match: baseSummary.ai_semantic_match ? { ...baseSummary.ai_semantic_match } : null,
    ai_evaluation_summary: aiEvalSummary,
    ai_skill_gap_readiness: baseSummary.ai_skill_gap_readiness
      ? { ...baseSummary.ai_skill_gap_readiness }
      : null,
    human_panel_assessment: humanPanel,
  };
}
