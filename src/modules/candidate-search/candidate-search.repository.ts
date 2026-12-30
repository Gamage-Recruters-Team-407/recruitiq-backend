// DEV-19 | candidate-search | repository
import {
  CandidateTag,
  CreateCandidateTagInput,
  UpdateCandidateTagInput,
  CreateSavedSearchInput,
  UpdateSavedSearchInput,
  SavedCandidateSearch,
} from "./candidate-search.types";

/* Candidate Tags Repository */

export interface CandidateTagsRepository {
  create(
    input: CreateCandidateTagInput,
    companyId: string,
    createdBy: string
  ): Promise<CandidateTag>;

  findById(
    tagId: string,
    companyId: string
  ): Promise<CandidateTag | null>;

  findByCompany(
    companyId: string
  ): Promise<CandidateTag[]>;

  update(
    tagId: string,
    companyId: string,
    input: UpdateCandidateTagInput
  ): Promise<CandidateTag | null>;

  delete(
    tagId: string,
    companyId: string
  ): Promise<boolean>;
}

/* Saved Candidate Search Repository */

export interface SavedSearchRepository {
  create(
    input: CreateSavedSearchInput,
    companyId: string,
    ownerUserId: string
  ): Promise<SavedCandidateSearch>;

  findById(
    searchId: string,
    companyId: string,
    ownerUserId: string
  ): Promise<SavedCandidateSearch | null>;

  findByOwner(
    companyId: string,
    ownerUserId: string
  ): Promise<SavedCandidateSearch[]>;

  update(
    searchId: string,
    companyId: string,
    ownerUserId: string,
    input: UpdateSavedSearchInput
  ): Promise<SavedCandidateSearch | null>;

  delete(
    searchId: string,
    companyId: string,
    ownerUserId: string
  ): Promise<boolean>;
}
