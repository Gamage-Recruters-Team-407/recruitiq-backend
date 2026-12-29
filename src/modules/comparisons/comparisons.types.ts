// DEV-19 | comparisons | types
export interface CreateComparisonInput {
    jobId: string;
    candidateIds: string[];
}

export interface UpdateComparisonSharingInput {
    sharedWithUserIds: string[];
}

export interface ComparisonSetParams {
    comparisonId: string;
}

export interface ComparisonCandidateSelection {
    candidateID: string;
    jobId: string;
}

export interface ComparisonSetResponse {
    id: string;
    jobId: string;
    requirementVersion: number | string;
    candidateIds: string[];
    sharedWithUserIds: string[];
    createdAt: string;
    updatedAt: string;
}
