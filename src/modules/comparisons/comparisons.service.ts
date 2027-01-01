// DEV-19 | comparisons | service

import { CreateComparisonInput } from "./comparisons.types";

export class ComparisonServiceError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
  ) {
    super(message);
    this.name = "ComparisonServiceError";
  }
}

export const validateComparisonSelection = (
  input: CreateComparisonInput,
): void => {
  if (!input.jobId.trim()) {
    throw new ComparisonServiceError(
      "Job ID is required.",
      400,
    );
  }

  if (input.candidateIds.length < 2) {
    throw new ComparisonServiceError(
      "At least 2 candidates are required.",
      400,
    );
  }

  if (input.candidateIds.length > 5) {
    throw new ComparisonServiceError(
      "A maximum of 5 candidates can be compared.",
      400,
    );
  }

  const uniqueIds = new Set(input.candidateIds);

  if (uniqueIds.size !== input.candidateIds.length) {
    throw new ComparisonServiceError(
      "Duplicate candidate IDs are not allowed.",
      400,
    );
  }
};

export const validateSameRequisition = (
  jobIds: string[],
): void => {
  if (jobIds.length < 2) {
    throw new ComparisonServiceError(
      "At least 2 candidates are required.",
      400,
    );
  }

  const uniqueJobIds = new Set(jobIds);

  if (uniqueJobIds.size !== 1) {
    throw new ComparisonServiceError(
      "All candidates must belong to the same job requisition.",
      400,
    );
  }
};

export const checkRequirementVersions = (
  versions: (string | number)[],
): boolean => {
  if (versions.length === 0) {
    return false;
  }

  return new Set(versions).size === 1;
};

