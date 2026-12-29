// DEV-11 | jobs | types
export type JobStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'CLOSED';

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP';

export type ScreeningQuestionType = 'TEXT' | 'YES_NO' | 'MULTIPLE_CHOICE';

export interface ScreeningQuestion {
  question: string;
  type: ScreeningQuestionType;
  required: boolean;
  options?: string[];
}

export interface HiringTeamMember {
  userId: string;
  role: 'HIRING_MANAGER' | 'RECRUITER' | 'INTERVIEWER';
}

export interface CreateJobInput {
  companyName?: string;
  title: string;
  departmentId: string;
  category?: string;
  headcount: number;
  employmentType: EmploymentType;
  location?: string;
  isRemote?: boolean;
  description: string;
  requiredSkills?: string[];
  responsibilities?: string[];
  qualifications?: string[];
  screeningQuestions?: ScreeningQuestion[];
  hiringTeam?: HiringTeamMember[];
  recruitmentRequestId?: string;
  jobRequirementVersionId?: string;
  isPublic?: boolean;
  closingDate?: string | Date;
}

export interface ListJobsFilter {
  status?: JobStatus;
  departmentId?: string;
  category?: string;
  employmentType?: EmploymentType;
}