// DEV-06 | ai-governance | types

export type AIFeatureKey =
  | 'CV_PARSING'
  | 'JD_ANALYSIS'
  | 'SEMANTIC_MATCHING'
  | 'CANDIDATE_RANKING'
  | 'SKILL_GAP'
  | 'RECOMMENDATIONS'
  | 'INTERVIEW_QUESTIONS';

export interface IAIModelConfig {
  id: string;
  featureKey: AIFeatureKey;
  provider: string;
  modelId: string;
  promptVersionHash: string;
  confidenceThreshold: number;
  killSwitchFlag: boolean;
  isActive: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface UpsertAIModelConfigInput {
  provider: string;
  modelId: string;
  promptVersionHash: string;
  confidenceThreshold?: number;
  killSwitchFlag?: boolean;
  isActive?: boolean;
  updatedBy?: string;
}

export type AIIssueType =
  | 'BIAS'
  | 'HALLUCINATION'
  | 'INACCURATE_OUTPUT'
  | 'LOW_CONFIDENCE'
  | 'OTHER';

export type AITicketStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';

export interface IAIGovernanceTicket {
  id: string;
  companyId?: string;
  reporterId: string;
  affectedEntityType: string;
  affectedEntityId: string;
  featureKey?: AIFeatureKey;
  modelVersion?: string;
  issueType: AIIssueType;
  description: string;
  anonymizedPayload?: Record<string, unknown>;
  resolutionStatus: AITicketStatus;
  investigationNotes?: string;
  resolvedBy?: string;
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateAIGovernanceTicketInput {
  companyId?: string;
  reporterId: string;
  affectedEntityType: string;
  affectedEntityId: string;
  featureKey?: AIFeatureKey;
  modelVersion?: string;
  issueType: AIIssueType;
  description: string;
  anonymizedPayload?: Record<string, unknown>;
}

export interface UpdateAIGovernanceTicketInput {
  resolutionStatus?: AITicketStatus;
  investigationNotes?: string;
  resolvedBy?: string;
  resolvedAt?: Date;
}

export interface AIGovernanceTicketQuery {
  companyId?: string;
  resolutionStatus?: AITicketStatus;
  issueType?: AIIssueType;
}
