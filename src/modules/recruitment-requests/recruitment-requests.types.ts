// DEV-11 | recruitment-requests | types
export type RecruitmentRequestStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'NEEDS_CLARIFICATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'CONVERTED';

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP';

export interface CreateRecruitmentRequestInput {
  title: string;
  departmentId: string;
  headcount: number;
  employmentType: EmploymentType;
  location?: string;
  justification: string;
  jobTemplateId?: string;
}

export interface UpdateRecruitmentRequestStatusInput {
  status: RecruitmentRequestStatus;
  note?: string;
}

export interface ListRecruitmentRequestsFilter {
  status?: RecruitmentRequestStatus;
  departmentId?: string;
}
