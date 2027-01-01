// DEV-16 | evaluations | TypeScript DTOs & shared contract types
// Strictly derived from Zod v4 schemas in evaluations.validation.ts for zero contract drift.
import type { z } from 'zod';
import type {
  ActorRoleSchema,
  ApiErrorBodySchema,
  ApiErrorResponseSchema,
  ApplicationIdParamsSchema,
  ApplicationStageContextSchema,
  AppliedWeightsSchema,
  AssessmentEvaluationSummaryBlockSchema,
  AssessmentHumanPanelBlockSchema,
  AssessmentSemanticMatchBlockSchema,
  AssessmentSkillGapReadinessBlockSchema,
  AssessmentSummaryResponseSchema,
  CandidateEvaluationSchema,
  ComparativeDeltaAttributesSchema,
  ConfidenceBandSchema,
  Dev16DomainEventSchema,
  DimensionKeySchema,
  DimensionScoreSchema,
  EngineModeSchema,
  EvaluationCompletedEventSchema,
  EvaluationHistoryResponseSchema,
  EvaluationIdParamsSchema,
  EvaluationLowConfidenceEventSchema,
  EvaluationOverriddenEventSchema,
  EvaluationOverrideSchema,
  EvaluationStatusSchema,
  EvaluationTriggerSchema,
  EvaluationVersionSummarySchema,
  EvidenceItemSchema,
  EvidenceMatchTypeSchema,
  EvidenceRefItemSchema,
  EvidenceReferenceSchema,
  EvidenceStatusSchema,
  GapSeverityTierSchema,
  GapStatusSchema,
  GetAssessmentSummaryRequestSchema,
  GetEvaluationHistoryRequestSchema,
  GetEvaluationRequestSchema,
  GetJobRankingsRequestSchema,
  GetReasonCodesQuerySchema,
  GetReasonCodesRequestSchema,
  InternalEvaluationResultAckSchema,
  InternalEvaluationResultBodySchema,
  InternalRankJobResponseSchema,
  InternalRankedLeaderboardSchema,
  JobRankingsParamsSchema,
  JobRankingsQuerySchema,
  LeaderboardAppliedFiltersSchema,
  LeaderboardPaginationSchema,
  LeaderboardSortFieldSchema,
  MatchStatusSchema,
  MatchTierSchema,
  ModelRegistryConfigSchema,
  OverrideEvaluationBodySchema,
  OverrideRatingSchema,
  PanelScorecardSummarySchema,
  PatchEvaluationQuestionRequestSchema,
  PatchQuestionBodySchema,
  PatchQuestionParamsSchema,
  PostEvaluationOverrideRequestSchema,
  PostInternalEvaluationResultRequestSchema,
  PostJobRankingsRescoreRequestSchema,
  ProficiencyInferenceSchema,
  ProficiencyLevelSchema,
  QuestionPatchStatusSchema,
  QuestionStatusSchema,
  RampUpEstimateSchema,
  RankComponentsSchema,
  RankedCandidateSchema,
  RankedLeaderboardSchema,
  ReadinessTierSchema,
  ReasonCodeItemSchema,
  ReasonCodesResponseSchema,
  RescoreJobRankingsBodySchema,
  RescoreJobRankingsResponseSchema,
  RiskItemSchema,
  RisksAndFlagsSchema,
  RoleCapabilitiesSchema,
  ScoreScaleSchema,
  SemanticMatchResultSchema,
  SkillGapCompletedEventSchema,
  SkillGapItemSchema,
  SkillGapReportSchema,
  SortOrderSchema,
  StandardReasonCodeSchema,
  StrengthItemSchema,
  SuggestedQuestionSchema,
  TenantPolicyConfigSchema,
  UpskillingPlanSchema,
  VerificationFlagSchema,
} from './evaluations.validation';

export {
  ACTOR_ROLES,
  CONFIDENCE_BANDS,
  DIMENSION_KEYS,
  ENGINE_MODES,
  EVALUATION_STATUSES,
  EVALUATION_TRIGGERS,
  EVIDENCE_MATCH_TYPES,
  EVIDENCE_STATUSES,
  GAP_SEVERITY_TIERS,
  GAP_STATUSES,
  LEADERBOARD_SORT_FIELDS,
  MATCH_STATUSES,
  MATCH_TIERS,
  OVERRIDE_RATINGS,
  PROFICIENCY_LEVELS,
  QUESTION_PATCH_STATUSES,
  QUESTION_STATUSES,
  RAMP_UP_ESTIMATES,
  READINESS_TIERS,
  SCORE_SCALES,
  SORT_ORDERS,
  STANDARD_REASON_CODES,
} from './evaluations.validation';

// ============================================================================
// Enum Types
// ============================================================================

export type MatchTier = z.infer<typeof MatchTierSchema>;
export type MatchStatus = z.infer<typeof MatchStatusSchema>;
export type EvaluationStatus = z.infer<typeof EvaluationStatusSchema>;
export type EngineMode = z.infer<typeof EngineModeSchema>;
export type EvidenceMatchType = z.infer<typeof EvidenceMatchTypeSchema>;
export type ReadinessTier = z.infer<typeof ReadinessTierSchema>;
export type GapStatus = z.infer<typeof GapStatusSchema>;
export type GapSeverityTier = z.infer<typeof GapSeverityTierSchema>;
export type RampUpEstimate = z.infer<typeof RampUpEstimateSchema>;
export type ProficiencyLevel = z.infer<typeof ProficiencyLevelSchema>;
export type EvidenceStatus = z.infer<typeof EvidenceStatusSchema>;
export type ConfidenceBand = z.infer<typeof ConfidenceBandSchema>;
export type OverrideRating = z.infer<typeof OverrideRatingSchema>;
export type QuestionStatus = z.infer<typeof QuestionStatusSchema>;
export type QuestionPatchStatus = z.infer<typeof QuestionPatchStatusSchema>;
export type DimensionKey = z.infer<typeof DimensionKeySchema>;
export type ScoreScale = z.infer<typeof ScoreScaleSchema>;
export type ActorRole = z.infer<typeof ActorRoleSchema>;
export type LeaderboardSortField = z.infer<typeof LeaderboardSortFieldSchema>;
export type SortOrder = z.infer<typeof SortOrderSchema>;
export type EvaluationTrigger = z.infer<typeof EvaluationTriggerSchema>;
export type StandardReasonCode = z.infer<typeof StandardReasonCodeSchema>;

// ============================================================================
// Upstream DTO Types (DEV-15, DEV-17, DEV-06, DEV-14, DEV-21)
// ============================================================================

export type AppliedWeights = z.infer<typeof AppliedWeightsSchema>;
export type EvidenceItem = z.infer<typeof EvidenceItemSchema>;
export type SemanticMatchResult = z.infer<typeof SemanticMatchResultSchema>;
export type UpskillingPlan = z.infer<typeof UpskillingPlanSchema>;
export type SkillGapItem = z.infer<typeof SkillGapItemSchema>;
export type SkillGapReport = z.infer<typeof SkillGapReportSchema>;
export type ModelRegistryConfig = z.infer<typeof ModelRegistryConfigSchema>;
export type TenantPolicyConfig = z.infer<typeof TenantPolicyConfigSchema>;
export type ApplicationStageContext = z.infer<typeof ApplicationStageContextSchema>;
export type PanelScorecardSummary = z.infer<typeof PanelScorecardSummarySchema>;

// ============================================================================
// DEV-16 Core DTO Types
// ============================================================================

export type RoleCapabilities = z.infer<typeof RoleCapabilitiesSchema>;
export type EvidenceReference = z.infer<typeof EvidenceReferenceSchema>;
export type EvidenceRefItem = z.infer<typeof EvidenceRefItemSchema>;
export type RankComponents = z.infer<typeof RankComponentsSchema>;
export type DimensionScore = z.infer<typeof DimensionScoreSchema>;
export type StrengthItem = z.infer<typeof StrengthItemSchema>;
export type RiskItem = z.infer<typeof RiskItemSchema>;
export type VerificationFlag = z.infer<typeof VerificationFlagSchema>;
export type RisksAndFlags = z.infer<typeof RisksAndFlagsSchema>;
export type ProficiencyInference = z.infer<typeof ProficiencyInferenceSchema>;
export type SuggestedQuestion = z.infer<typeof SuggestedQuestionSchema>;
export type ComparativeDeltaAttributes = z.infer<typeof ComparativeDeltaAttributesSchema>;
export type EvaluationOverride = z.infer<typeof EvaluationOverrideSchema>;
export type CandidateEvaluation = z.infer<typeof CandidateEvaluationSchema>;

// ============================================================================
// Response DTO Types
// ============================================================================

export type RankedCandidate = z.infer<typeof RankedCandidateSchema>;
export type LeaderboardPagination = z.infer<typeof LeaderboardPaginationSchema>;
export type LeaderboardAppliedFilters = z.infer<typeof LeaderboardAppliedFiltersSchema>;
export type RankedLeaderboard = z.infer<typeof RankedLeaderboardSchema>;
export type InternalRankedLeaderboard = z.infer<typeof InternalRankedLeaderboardSchema>;
export type InternalRankJobResponse = z.infer<typeof InternalRankJobResponseSchema>;
export type EvaluationVersionSummary = z.infer<typeof EvaluationVersionSummarySchema>;
export type EvaluationHistoryResponse = z.infer<typeof EvaluationHistoryResponseSchema>;
export type AssessmentSemanticMatchBlock = z.infer<typeof AssessmentSemanticMatchBlockSchema>;
export type AssessmentEvaluationSummaryBlock = z.infer<typeof AssessmentEvaluationSummaryBlockSchema>;
export type AssessmentSkillGapReadinessBlock = z.infer<typeof AssessmentSkillGapReadinessBlockSchema>;
export type AssessmentHumanPanelBlock = z.infer<typeof AssessmentHumanPanelBlockSchema>;
export type AssessmentSummaryResponse = z.infer<typeof AssessmentSummaryResponseSchema>;
export type ReasonCodeItem = z.infer<typeof ReasonCodeItemSchema>;
export type ReasonCodesResponse = z.infer<typeof ReasonCodesResponseSchema>;
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;
export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;
export type RescoreJobRankingsResponse = z.infer<typeof RescoreJobRankingsResponseSchema>;
export type InternalEvaluationResultAck = z.infer<typeof InternalEvaluationResultAckSchema>;

// ============================================================================
// Request DTO Types
// ============================================================================

export type JobRankingsParams = z.infer<typeof JobRankingsParamsSchema>;
export type JobRankingsQuery = z.infer<typeof JobRankingsQuerySchema>;
export type JobRankingsQueryInput = z.input<typeof JobRankingsQuerySchema>;
export type GetJobRankingsRequest = z.infer<typeof GetJobRankingsRequestSchema>;

export type EvaluationIdParams = z.infer<typeof EvaluationIdParamsSchema>;
export type GetEvaluationRequest = z.infer<typeof GetEvaluationRequestSchema>;
export type GetEvaluationHistoryRequest = z.infer<typeof GetEvaluationHistoryRequestSchema>;

export type OverrideEvaluationBody = z.infer<typeof OverrideEvaluationBodySchema>;
export type PostEvaluationOverrideRequest = z.infer<typeof PostEvaluationOverrideRequestSchema>;

export type PatchQuestionParams = z.infer<typeof PatchQuestionParamsSchema>;
export type PatchQuestionBody = z.infer<typeof PatchQuestionBodySchema>;
export type PatchEvaluationQuestionRequest = z.infer<typeof PatchEvaluationQuestionRequestSchema>;

export type ApplicationIdParams = z.infer<typeof ApplicationIdParamsSchema>;
export type GetAssessmentSummaryRequest = z.infer<typeof GetAssessmentSummaryRequestSchema>;

export type RescoreJobRankingsBody = z.infer<typeof RescoreJobRankingsBodySchema>;
export type PostJobRankingsRescoreRequest = z.infer<typeof PostJobRankingsRescoreRequestSchema>;

export type GetReasonCodesQuery = z.infer<typeof GetReasonCodesQuerySchema>;
export type GetReasonCodesRequest = z.infer<typeof GetReasonCodesRequestSchema>;

export type InternalEvaluationResultBody = z.infer<typeof InternalEvaluationResultBodySchema>;
export type PostInternalEvaluationResultRequest = z.infer<
  typeof PostInternalEvaluationResultRequestSchema
>;

// ============================================================================
// Domain Event Types (IDs and versions ONLY — ZERO PII)
// ============================================================================

export type SkillGapCompletedEvent = z.infer<typeof SkillGapCompletedEventSchema>;
export type EvaluationCompletedEvent = z.infer<typeof EvaluationCompletedEventSchema>;
export type EvaluationLowConfidenceEvent = z.infer<typeof EvaluationLowConfidenceEventSchema>;
export type EvaluationOverriddenEvent = z.infer<typeof EvaluationOverriddenEventSchema>;
export type Dev16DomainEvent = z.infer<typeof Dev16DomainEventSchema>;
