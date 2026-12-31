export const skillGapContractVersion = '1.0' as const;

export type SkillLevel = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | 'EXPERT';
export type RequirementType = 'MANDATORY' | 'PREFERRED';
export type GapStatus =
  | 'FULLY_MET'
  | 'TRANSFERABLE_ADJACENT'
  | 'PROFICIENCY_DEFICIT'
  | 'MISSING';
export type EvidenceState =
  | 'EVIDENCED'
  | 'NOT_EVIDENCED_IN_CV'
  | 'CONFIRMED_MISSING';
export type GapSeverity = 'CRITICAL' | 'MODERATE' | 'MINOR';
export type RampUp = 'SHORT' | 'MEDIUM' | 'LONG';
export type ReadinessTier =
  | 'ROLE_READY'
  | 'NEAR_READY_TRAINABLE'
  | 'DEVELOPING_FIT'
  | 'SIGNIFICANT_GAP';

export type EvidenceSource =
  | 'VERIFIED_SKILL'
  | 'CV'
  | 'MATCH'
  | 'TAXONOMY'
  | 'HUMAN_REVIEW';

export interface EvidenceReference {
  source: EvidenceSource;
  referenceId?: string;
  summary: string;
  confidence?: number;
}

export interface CandidateSkill {
  candidateSkillId: string;
  canonicalSkillId: string | null;
  skillName: string;
  level: SkillLevel;
  verificationStatus: 'VERIFIED' | 'CV_EVIDENCED';
  evidence: EvidenceReference[];
}

export interface JobSkillRequirement {
  canonicalSkillId: string | null;
  skillName: string;
  requirementType: RequirementType;
  targetLevel: SkillLevel;
  importance: number;
  isLicence?: boolean;
}

export interface MatchEvidence {
  requiredSkillName: string;
  candidateSkillId: string | null;
  relation: 'EXACT' | 'ADJACENT' | 'NONE';
  source: 'TAXONOMY' | 'SEMANTIC' | 'HUMAN_REVIEW';
  confirmedMissing?: boolean;
  estimateLabel?: 'STANDARD_ESTIMATE' | null;
  similarity?: number;
  ontologyDistance?: number;
}

export interface CustomSkillSimilarityResult {
  similarity: number;
  label: 'STANDARD_ESTIMATE';
}

export interface SkillGapAnalysisRequest {
  schemaVersion: typeof skillGapContractVersion;
  tenantId: string;
  candidateId: string;
  jobId: string;
  applicationId: string | null;
  requirementVersion: string;
  jobSkillMatrix: JobSkillRequirement[];
  candidateSkills: CandidateSkill[];
  matchEvidence: MatchEvidence[];
}

export interface SkillGapPreApplicationCheckRequest {
  jobId: string;
}

export interface SkillGapItem {
  canonicalSkillId: string | null;
  skillName: string;
  requirementType: RequirementType;
  gapStatus: GapStatus;
  evidenceState: EvidenceState;
  targetLevel: SkillLevel;
  actualLevel: SkillLevel | null;
  severity: GapSeverity | null;
  rampUp: RampUp | null;
  evidence: EvidenceReference[];
  rationale: string;
  verificationQuestion: string | null;
  estimateLabel?: 'STANDARD_ESTIMATE' | null;
}

export interface SkillGapAnalysisResponse {
  schemaVersion: typeof skillGapContractVersion;
  requirementVersion: string;
  readinessScore: number;
  readinessTier: ReadinessTier;
  mandatoryCoveragePct: number;
  preferredCoveragePct: number;
  criticalCount: number;
  moderateCount: number;
  minorCount: number;
  items: SkillGapItem[];
  recruiterTrainabilityBrief?: string | null;
  candidateGrowthReport?: string | null;
}

export type SkillGapPreApplicationCheckResponse = SkillGapAnalysisResponse;

export type SkillGapReportItem = Omit<SkillGapItem, 'verificationQuestion'> & {
  verificationQuestion?: string | null;
};

export interface SkillGapReport extends Omit<SkillGapAnalysisResponse, 'items'> {
  items: SkillGapReportItem[];
  reportId: string;
  tenantId: string;
  applicationId: string | null;
  candidateId: string;
  jobId: string;
  candidateVisibleAt: string | null;
  createdAt: string;
  isOutdated: boolean;
  corrections?: SkillGapCorrection[];
}

export interface ApplicantAverageComparisonProvider<TComparison = unknown> {
  getComparison(input: {
    tenantId: string;
    jobId: string;
    requirementVersion: string;
    reportId: string;
  }): Promise<TComparison | null>;
}

export interface SkillGapErrorResponse {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: Array<{
      field: string;
      issue: string;
    }>;
  };
}

export type SkillGapCorrectionSource =
  | 'CANDIDATE'
  | 'RECRUITER'
  | 'HIRING_MANAGER'
  | 'ADMIN';

export interface SkillGapCorrection {
  correctionId: string;
  itemSkillName: string;
  field: 'gapStatus' | 'evidenceState' | 'targetLevel' | 'actualLevel';
  previousValue: string | null;
  correctedValue: string | null;
  source: SkillGapCorrectionSource;
  reviewerId: string;
  correctedAt: string;
}

export type SkillGapCorrectionInput =
  | {
      itemSkillName: string;
      field: 'gapStatus';
      correctedValue: GapStatus;
    }
  | {
      itemSkillName: string;
      field: 'evidenceState';
      correctedValue: EvidenceState;
    }
  | {
      itemSkillName: string;
      field: 'targetLevel';
      correctedValue: SkillLevel;
    }
  | {
      itemSkillName: string;
      field: 'actualLevel';
      correctedValue: SkillLevel | null;
    };

export type SkillGapRole =
  | 'SUPER_ADMIN'
  | 'COMPANY_ADMIN'
  | 'RECRUITER'
  | 'HIRING_MANAGER'
  | 'INTERVIEWER'
  | 'CANDIDATE';

export interface SkillGapAuthContext {
  userId: string;
  role: SkillGapRole;
  tenantId: string | null;
  candidateId: string | null;
  assignedJobIds: string[];
  assignedApplicationIds: string[];
}

export interface SkillGapVerifiedIdentity {
  userId: string;
  role: SkillGapRole;
  tenantId: string | null;
  tenantSource?: 'jwt' | 'header';
}

export interface SkillGapJobContext {
  tenantId: string;
  requirementVersion: string;
  isPublished: boolean;
  isOpen: boolean;
}

export type CandidateVisibilityMode =
  | 'DISABLED'
  | 'AFTER_SCREENING'
  | 'ON_CLOSURE'
  | 'MANUAL_RELEASE'
  | 'ALWAYS';

export interface SkillGapVisibilityPolicy {
  candidateVisibilityMode: CandidateVisibilityMode;
  blindScreening: boolean;
}

export interface SkillGapAiConfiguration {
  enabled: boolean;
  provider: string | null;
  zeroRetention: boolean;
  timeoutMs: number;
}

export interface RelatedSkill {
  canonicalSkillId: string;
  skillName: string;
  ontologyDistance: number;
}

export interface SkillTaxonomyProvider {
  getRelatedSkills(canonicalSkillId: string): Promise<RelatedSkill[]>;
}

export interface SkillGapProviders<TRecommendation = unknown> {
  authContext: {
    getContext(identity?: SkillGapVerifiedIdentity): Promise<SkillGapAuthContext>;
  };
  visibilityPolicy: {
    getPolicy(input: {
      tenantId: string;
      jobId: string;
      candidateId: string;
    }): Promise<SkillGapVisibilityPolicy>;
  };
  aiConfiguration: {
    getConfiguration(tenantId: string): Promise<SkillGapAiConfiguration>;
  };
  candidateSkills: {
    getSkills(input: {
      tenantId: string;
      candidateId: string;
      cvSnapshotId?: string;
    }): Promise<CandidateSkill[]>;
  };
  jobSkillMatrix: {
    getRequirements(input: {
      tenantId: string;
      jobId: string;
      requirementVersion?: string;
    }): Promise<JobSkillRequirement[]>;
    getJobContext?(input: {
      jobId: string;
      tenantId?: string;
    }): Promise<SkillGapJobContext | null>;
  };
  taxonomy: SkillTaxonomyProvider;
  customSkillSimilarity: {
    compare(input: {
      requiredSkillName: string;
      candidateSkillName: string;
    }): Promise<CustomSkillSimilarityResult>;
  };
  matchEvidence: {
    getEvidence(input: {
      tenantId: string;
      candidateId: string;
      jobId: string;
      matchId?: string;
      cvSnapshotId?: string;
    }): Promise<MatchEvidence[]>;
  };
  recommendations?: {
    getRecommendations(input: {
      candidateId: string;
      jobId: string;
      reportId: string;
    }): Promise<readonly TRecommendation[]>;
  };
  // Keep this unconfigured until the population, metric, and source are approved.
  applicantAverageComparison?: ApplicantAverageComparisonProvider;
}
