// DEV-11 | jobs | types
export type JobStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'CLOSED';

export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP';

export type WorkArrangement = 'ON_SITE' | 'HYBRID' | 'REMOTE';

export type SeniorityLevel =
  | 'INTERN'
  | 'JUNIOR'
  | 'MID'
  | 'SENIOR'
  | 'LEAD'
  | 'MANAGER'
  | 'DIRECTOR';

export type SalaryPeriod = 'HOURLY' | 'MONTHLY' | 'YEARLY';

export type ScreeningQuestionType = 'TEXT' | 'YES_NO' | 'MULTIPLE_CHOICE';

export interface ScreeningQuestion {
  questionId: string;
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
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  referenceNumber?: string;
  location?: string;
  isRemote?: boolean;
  description: string;
  requiredSkills?: string[];
  niceToHaveSkills?: string[];
  benefits?: string[];
  responsibilities?: string[];
  qualifications?: string[];
  screeningQuestions?: ScreeningQuestion[];
  hiringTeam?: HiringTeamMember[];
  recruitmentRequestId?: string;
  jobRequirementVersionId?: string;
  isPublic?: boolean;
  closingDate?: string | Date;
}

export type UpdateJobInput = Partial<CreateJobInput>;

export interface ListJobsFilter {
  status?: JobStatus;
  departmentId?: string;
  category?: string;
  employmentType?: EmploymentType;
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  location?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export type PublicJobsFilter = Omit<ListJobsFilter, 'status'>;

export interface CreateJobTemplateInput {
  name: string;
  title: string;
  departmentId: string;
  category?: string;
  employmentType: EmploymentType;
  workArrangement?: WorkArrangement;
  seniorityLevel?: SeniorityLevel;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryPeriod?: SalaryPeriod;
  referenceNumber?: string;
  location?: string;
  isRemote?: boolean;
  description: string;
  requiredSkills?: string[];
  niceToHaveSkills?: string[];
  benefits?: string[];
  responsibilities?: string[];
  qualifications?: string[];
  screeningQuestions?: ScreeningQuestion[];
}