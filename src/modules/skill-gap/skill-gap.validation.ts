import { z } from 'zod';
import { skillGapContractVersion } from './skill-gap.types';

const identifierSchema = z.string().trim().min(1).max(128);
const nonEmptyTextSchema = z.string().trim().min(1);

export const skillLevelSchema = z.enum([
  'BEGINNER',
  'INTERMEDIATE',
  'ADVANCED',
  'EXPERT',
]);

export const requirementTypeSchema = z.enum(['MANDATORY', 'PREFERRED']);
export const gapStatusSchema = z.enum([
  'FULLY_MET',
  'TRANSFERABLE_ADJACENT',
  'PROFICIENCY_DEFICIT',
  'MISSING',
]);
export const evidenceStateSchema = z.enum([
  'EVIDENCED',
  'NOT_EVIDENCED_IN_CV',
  'CONFIRMED_MISSING',
]);
export const gapSeveritySchema = z.enum(['CRITICAL', 'MODERATE', 'MINOR']);
export const rampUpSchema = z.enum(['SHORT', 'MEDIUM', 'LONG']);
export const readinessTierSchema = z.enum([
  'ROLE_READY',
  'NEAR_READY_TRAINABLE',
  'DEVELOPING_FIT',
  'SIGNIFICANT_GAP',
]);

export const evidenceReferenceSchema = z.object({
  source: z.enum([
    'VERIFIED_SKILL',
    'CV',
    'MATCH',
    'TAXONOMY',
    'HUMAN_REVIEW',
  ]),
  referenceId: identifierSchema.optional(),
  summary: z.string().trim().min(1).max(1000),
  confidence: z.number().finite().min(0).max(1).optional(),
}).strict();

export const candidateSkillSchema = z.object({
  candidateSkillId: identifierSchema,
  canonicalSkillId: identifierSchema.nullable(),
  skillName: z.string().trim().min(1).max(160),
  level: skillLevelSchema,
  verificationStatus: z.enum(['VERIFIED', 'CV_EVIDENCED']),
  evidence: z.array(evidenceReferenceSchema),
}).strict();

export const jobSkillRequirementSchema = z.object({
  canonicalSkillId: identifierSchema.nullable(),
  skillName: z.string().trim().min(1).max(160),
  requirementType: requirementTypeSchema,
  targetLevel: skillLevelSchema,
  importance: z.number().finite().positive(),
  isLicence: z.boolean().optional(),
}).strict();

export const matchEvidenceSchema = z.object({
  requiredSkillName: z.string().trim().min(1).max(160),
  candidateSkillId: identifierSchema.nullable(),
  relation: z.enum(['EXACT', 'ADJACENT', 'NONE']),
  source: z.enum(['TAXONOMY', 'SEMANTIC', 'HUMAN_REVIEW']),
  confirmedMissing: z.boolean().optional(),
  estimateLabel: z.literal('STANDARD_ESTIMATE').nullable().optional(),
  similarity: z.number().finite().min(0).max(1).optional(),
  ontologyDistance: z.number().finite().nonnegative().optional(),
}).strict().superRefine((match, context) => {
  if (
    (match.relation === 'EXACT' || match.relation === 'ADJACENT') &&
    match.candidateSkillId === null
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Exact and adjacent matches require a candidate skill ID.',
      path: ['candidateSkillId'],
    });
  }
  if (
    match.confirmedMissing &&
    (match.relation !== 'NONE' ||
      match.candidateSkillId !== null ||
      match.source !== 'HUMAN_REVIEW')
  ) {
    context.addIssue({
      code: 'custom',
      message: 'Confirmed missing requires human-reviewed NONE evidence.',
      path: ['confirmedMissing'],
    });
  }
});

export const customSkillSimilarityResultSchema = z.object({
  similarity: z.number().finite().min(0).max(1),
  label: z.literal('STANDARD_ESTIMATE'),
}).strict();

export const skillGapAnalysisRequestSchema = z.object({
  schemaVersion: z.literal(skillGapContractVersion),
  tenantId: identifierSchema,
  candidateId: identifierSchema,
  jobId: identifierSchema,
  applicationId: identifierSchema.nullable(),
  requirementVersion: identifierSchema,
  jobSkillMatrix: z.array(jobSkillRequirementSchema).min(1),
  candidateSkills: z.array(candidateSkillSchema),
  matchEvidence: z.array(matchEvidenceSchema),
}).strict().superRefine((request, context) => {
  const candidateSkillIds = new Set(
    request.candidateSkills.map((skill) => skill.candidateSkillId),
  );
  if (candidateSkillIds.size !== request.candidateSkills.length) {
    context.addIssue({
      code: 'custom',
      message: 'Candidate skill IDs must be unique.',
      path: ['candidateSkills'],
    });
  }
  request.matchEvidence.forEach((match, index) => {
    if (
      (match.relation === 'EXACT' || match.relation === 'ADJACENT') &&
      match.candidateSkillId !== null &&
      !candidateSkillIds.has(match.candidateSkillId)
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Exact and adjacent matches must reference a supplied candidate skill.',
        path: ['matchEvidence', index, 'candidateSkillId'],
      });
    }
  });
});

export const skillGapPreApplicationCheckRequestSchema = z.object({
  jobId: identifierSchema,
}).strict();

export const skillGapItemSchema = z.object({
  canonicalSkillId: identifierSchema.nullable(),
  skillName: z.string().trim().min(1).max(160),
  requirementType: requirementTypeSchema,
  gapStatus: gapStatusSchema,
  evidenceState: evidenceStateSchema,
  targetLevel: skillLevelSchema,
  actualLevel: skillLevelSchema.nullable(),
  severity: gapSeveritySchema.nullable(),
  rampUp: rampUpSchema.nullable(),
  evidence: z.array(evidenceReferenceSchema),
  rationale: z.string().trim().min(1).max(2000),
  verificationQuestion: z.string().trim().min(1).max(500).nullable(),
  estimateLabel: z.literal('STANDARD_ESTIMATE').nullable().optional(),
}).strict();

export const skillGapAnalysisResponseSchema = z.object({
  schemaVersion: z.literal(skillGapContractVersion),
  requirementVersion: identifierSchema,
  readinessScore: z.number().finite().min(0).max(100),
  readinessTier: readinessTierSchema,
  mandatoryCoveragePct: z.number().finite().min(0).max(100),
  preferredCoveragePct: z.number().finite().min(0).max(100),
  criticalCount: z.number().int().nonnegative(),
  moderateCount: z.number().int().nonnegative(),
  minorCount: z.number().int().nonnegative(),
  items: z.array(skillGapItemSchema),
  recruiterTrainabilityBrief: z.string().trim().min(1).max(4000).nullable().optional(),
  candidateGrowthReport: z.string().trim().min(1).max(4000).nullable().optional(),
}).strict();

const isoDateTimeSchema = z.string().datetime({ offset: true });

export const skillGapCorrectionSchema = z.object({
  correctionId: identifierSchema,
  itemSkillName: z.string().trim().min(1).max(160),
  field: z.enum([
    'gapStatus',
    'evidenceState',
    'targetLevel',
    'actualLevel',
  ]),
  previousValue: z.string().nullable(),
  correctedValue: z.string().nullable(),
  source: z.enum(['CANDIDATE', 'RECRUITER', 'HIRING_MANAGER', 'ADMIN']),
  reviewerId: identifierSchema,
  correctedAt: isoDateTimeSchema,
}).strict();

export const skillGapReportSchema = skillGapAnalysisResponseSchema.extend({
  items: z.array(
    skillGapItemSchema.extend({
      verificationQuestion: z.string().trim().min(1).max(500).nullable().optional(),
    }),
  ),
  recruiterTrainabilityBrief: z.string().trim().min(1).max(4000).nullable().optional(),
  candidateGrowthReport: z.string().trim().min(1).max(4000).nullable().optional(),
  reportId: identifierSchema,
  tenantId: identifierSchema,
  applicationId: identifierSchema.nullable(),
  candidateId: identifierSchema,
  jobId: identifierSchema,
  candidateVisibleAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  isOutdated: z.boolean(),
  corrections: z.array(skillGapCorrectionSchema).optional(),
}).strict();

export const skillGapVisibilityPolicySchema = z.object({
  candidateVisibilityMode: z.enum([
    'DISABLED',
    'AFTER_SCREENING',
    'ON_CLOSURE',
    'MANUAL_RELEASE',
    'ALWAYS',
  ]),
  blindScreening: z.boolean(),
}).strict();

export const skillGapAiConfigurationSchema = z.object({
  enabled: z.boolean(),
  provider: identifierSchema.nullable(),
  zeroRetention: z.boolean(),
  timeoutMs: z.number().int().min(1).max(15000),
}).strict();

export const skillGapErrorResponseSchema = z.object({
  error: z.object({
    code: identifierSchema,
    message: nonEmptyTextSchema.max(500),
    requestId: identifierSchema,
    details: z
      .array(
        z.object({
          field: nonEmptyTextSchema.max(160),
          issue: nonEmptyTextSchema.max(500),
        }),
      )
      .nullable()
      .optional(),
  }).strict(),
}).strict();

export const skillGapReportParamsSchema = z.object({
  id: identifierSchema,
}).strict();

export const skillGapApplicationParamsSchema = z.object({
  id: identifierSchema,
}).strict();

export const skillGapCorrectionInputSchema = z.discriminatedUnion('field', [
  z.object({
    itemSkillName: z.string().trim().min(1).max(160),
    field: z.literal('gapStatus'),
    correctedValue: gapStatusSchema,
  }).strict(),
  z.object({
    itemSkillName: z.string().trim().min(1).max(160),
    field: z.literal('evidenceState'),
    correctedValue: evidenceStateSchema,
  }).strict(),
  z.object({
    itemSkillName: z.string().trim().min(1).max(160),
    field: z.literal('targetLevel'),
    correctedValue: skillLevelSchema,
  }).strict(),
  z.object({
    itemSkillName: z.string().trim().min(1).max(160),
    field: z.literal('actualLevel'),
    correctedValue: skillLevelSchema.nullable(),
  }).strict(),
]);
