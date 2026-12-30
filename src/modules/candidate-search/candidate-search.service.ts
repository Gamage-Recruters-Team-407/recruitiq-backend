// DEV-19 | candidate-search | service

import {
  RequisitionCandidateSearchInput,
  TalentPoolSearchInput,
  CreateSavedSearchInput,
  UpdateSavedSearchInput,
} from "./candidate-search.types";

import {
  SavedSearchRepository 
} from "./candidate-search.repository";

/**
 * Search candidates within a specific job requisition.
 *
 * Database implementation will be added after the Candidate
 * and AI Matching data contracts are confirmed.
 */
export const searchRequisitionCandidates = async (
  input: RequisitionCandidateSearchInput,
) => {
  // TODO: Implement repository integration.
  // TODO: Apply tenant and permission restrictions.
  // TODO: Apply filters, sorting and pagination.

  return {
    items: [],
    total: 0,
    page: input.pagination.page,
    limit: input.pagination.limit,
    totalPages: 0,
  };
};

/**
 * Search the authorized talent pool.
 *
 * Semantic search integration will be added after the AI
 * Matching service contract is confirmed.
 */
export const searchTalentPool = async (
  input: TalentPoolSearchInput,
) => {
  // TODO: Enforce tenant scope and active retention consent.
  // TODO: Integrate semantic search.
  // TODO: Apply structured filters.

  return {
    items: [],
    total: 0,
    page: input.pagination.page,
    limit: input.pagination.limit,
    totalPages: 0,
  };
};

// Candidate Tag Management

import {
  CreateCandidateTagInput,
  UpdateCandidateTagInput,
} from "./candidate-search.types";

import { CandidateTagsRepository } from "./candidate-search.repository";

/* Create a candidate tag */

export const createCandidateTag = async (
  input: CreateCandidateTagInput,
  companyId: string,
  createdBy: string,
  repository: CandidateTagsRepository,
) => {
  return repository.create(input, companyId, createdBy);
};


/* Get all candidate tags belonging to a company */
 
export const getCandidateTags = async (
  companyId: string,
  repository: CandidateTagsRepository,
) => {
  return repository.findByCompany(companyId);
};


/* Update an existing candidate tag */

export const updateCandidateTag = async (
  tagId: string,
  companyId: string,
  input: UpdateCandidateTagInput,
  repository: CandidateTagsRepository,
) => {
  const existingTag = await repository.findById(tagId, companyId);

  if (!existingTag) {
    throw new Error("Candidate tag not found");
  }

  return repository.update(tagId, companyId, input);
};


/* Delete an existing candidate tag */

export const deleteCandidateTag = async (
  tagId: string,
  companyId: string,
  repository: CandidateTagsRepository,
) => {
  const existingTag = await repository.findById(tagId, companyId);

  if (!existingTag) {
    throw new Error("Candidate tag not found");
  }

  return repository.delete(tagId, companyId);
};

// Saved Search Management

export const createSavedSearch = async (
  input: CreateSavedSearchInput,
  companyId: string,
  ownerUserId: string,
  repository: SavedSearchRepository,
) => {
  return repository.create(input, companyId, ownerUserId);
};

export const getSavedSearches = async (
  companyId: string,
  ownerUserId: string,
  repository: SavedSearchRepository,
) => {
  return repository.findByOwner(companyId, ownerUserId);
};

export const updateSavedSearch = async (
  searchId: string,
  companyId: string,
  ownerUserId: string,
  input: UpdateSavedSearchInput,
  repository: SavedSearchRepository,
) => {
  const existingSearch = await repository.findById(
    searchId,
    companyId,
    ownerUserId,
  );

  if (!existingSearch) {
    throw new Error("Saved search not found");
  }

  return repository.update(
    searchId,
    companyId,
    ownerUserId,
    input,
  );
};

export const deleteSavedSearch = async (
  searchId: string,
  companyId: string,
  ownerUserId: string,
  repository: SavedSearchRepository,
) => {
  const existingSearch = await repository.findById(
    searchId,
    companyId,
    ownerUserId,
  );

  if (!existingSearch) {
    throw new Error("Saved search not found");
  }

  return repository.delete(searchId, companyId, ownerUserId);
};

