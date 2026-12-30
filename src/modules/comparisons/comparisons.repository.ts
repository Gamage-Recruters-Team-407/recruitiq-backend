// DEV-19 | comparisons | repository

import {
  CreateComparisonInput,
  UpdateComparisonSharingInput,
} from "./comparisons.types";

export interface ComparisonsRepository {
  create(
    input: CreateComparisonInput,
    ownerUserId: string,
  ): Promise<unknown>;

  findById(
    comparisonId: string,
  ): Promise<unknown | null>;

  findByJobId(
    jobId: string,
    ownerUserId: string,
  ): Promise<unknown[]>;

  updateSharing(
    comparisonId: string,
    input: UpdateComparisonSharingInput,
  ): Promise<unknown | null>;

  delete(
    comparisonId: string,
  ): Promise<boolean>;
}

