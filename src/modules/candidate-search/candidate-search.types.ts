// DEV-19 | candidate-search | types
export type SkillMatchMode = "AND" | "OR";

export type SortDirection = "asc" | "desc";

export type CandidateSearchSortBy =
  | "matchScore"
  | "experience"
  | "lastActivity";

export interface CandidateSearchFilters {
  /** Composite match score range: 0–100 */
  minMatchScore?: number;
  maxMatchScore?: number;

  matchTier?: string;
  roleReadinessTier?: string;

  /** Maximum permitted number of critical skill gaps */
  maxCriticalSkillGaps?: number;

  /** Canonical skill names or IDs, depending on the agreed skill contract */
  skills?: string[];
  skillsOperator?: SkillMatchMode;

  minExperienceYears?: number;
  maxExperienceYears?: number;

  minimumEducationLevel?: string;
  location?: string;
  remotePreference?: string;
  pipelineStage?: string;
  sourcingChannel?: string;
  aiConfidenceBand?: string;

  /** Tenant-scoped candidate tags */
  tags?: string[];
}

export interface CandidateSearchPagination {
  page: number;
  limit: number;
}

export interface CandidateSearchSorting {
  sortBy?: CandidateSearchSortBy;
  sortDirection?: SortDirection;
}

/**
 * Search applicants belonging to a particular job requisition.
 */
export interface RequisitionCandidateSearchInput {
  jobId: string;
  filters: CandidateSearchFilters;
  pagination: CandidateSearchPagination;
  sorting?: CandidateSearchSorting;
}

/**
 * Search the authorized talent pool using a natural-language query
 * and optional structured filters.
 */
export interface TalentPoolSearchInput {
  queryText: string;
  filters?: CandidateSearchFilters;
  pagination: CandidateSearchPagination;
  sorting?: CandidateSearchSorting;
}
