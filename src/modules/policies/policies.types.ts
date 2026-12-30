// DEV-06 | policies | types

export type PolicyCategory =
  | 'RECRUITMENT'
  | 'PRIVACY'
  | 'AI_USAGE'
  | 'DATA_RETENTION'
  | 'COMPLIANCE';

export interface IPolicy {
  id: string;
  companyId: string;
  title: string;
  category: PolicyCategory;
  content: string;
  version: string;
  isActive: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreatePolicyInput {
  companyId: string;
  title: string;
  category: PolicyCategory;
  content: string;
  version?: string;
  isActive?: boolean;
  updatedBy?: string;
}

export interface UpdatePolicyInput {
  title?: string;
  category?: PolicyCategory;
  content?: string;
  version?: string;
  isActive?: boolean;
  updatedBy?: string;
}

export interface PolicyListQuery {
  companyId?: string;
  category?: PolicyCategory;
  isActive?: boolean;
  search?: string;
}

export type CandidateSkillGapVisibility =
  | 'DISABLED'
  | 'AFTER_SCREENING'
  | 'UPON_REJECTION'
  | 'ALWAYS_VISIBLE';

export interface EvaluationWeights {
  skills: number;
  experience: number;
  education: number;
  domainFit: number;
}

export interface ITenantPolicyConfig {
  id: string;
  companyId: string;
  blindScreeningEnabled: boolean;
  blindUnmaskStage: string;
  candidateSkillGapVisibility: CandidateSkillGapVisibility;
  retentionWindowMonths: number;
  defaultEvaluationWeights: EvaluationWeights;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertTenantPolicyConfigInput {
  blindScreeningEnabled?: boolean;
  blindUnmaskStage?: string;
  candidateSkillGapVisibility?: CandidateSkillGapVisibility;
  retentionWindowMonths?: number;
  defaultEvaluationWeights?: EvaluationWeights;
  updatedBy?: string;
}
