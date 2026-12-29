// DEV-19 | candidate-search | types
export type SkillMatchMode = "AND" | "OR";

export type SortDirection = "asc" | "desc";

export type CandidateSearchSortBy =
  | "matchScore"
  | "experience"
  | "lastActivity";

export interface CandidateSearchFilters {
  minMatchScore?: number;
  maxMatchScore?: number;

  matchTier?: string;
  roleReadinessTier?: string;

  maxCriticalSkillGaps?: number;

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

export type SavedSearchScope = "requisition" | "talent-pool";

export interface CreateSavedSearchInput {
  name: string;
  scope: SavedSearchScope;
  jobId?: string;
  queryText?: string;
  filters: CandidateSearchFilters;
  sorting?: CandidateSearchSorting;
}

export interface UpdateSavedSearchInput {
  name?: string;
  queryText?: string;
  filters?: CandidateSearchFilters;
  sorting?: CandidateSearchSorting;
}

export interface SavedCandidateSearch {
  id: string;
  companyId: string;
  ownerUserId: string;
  name: string;
  scope: SavedSearchScope;
  jobId?: string;
  queryText?: string;
  filters: CandidateSearchFilters;
  sorting?: CandidateSearchSorting;
  createdAt: string;
  updatedAt: string;
}

/* Candidate Tags */

export interface CreateCandidateTagInput {
  label: string;
}

export interface UpdateCandidateTagInput {
  label: string;
}

export interface CandidateTag {
  id: string;
  companyId: string;
  label: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

