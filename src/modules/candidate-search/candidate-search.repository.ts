// DEV-19 | candidate-search | repository
import {
  CandidateTag,
  CreateCandidateTagInput,
  UpdateCandidateTagInput,
} from "./candidate-search.types";

/* Candidate Tags Respository */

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
