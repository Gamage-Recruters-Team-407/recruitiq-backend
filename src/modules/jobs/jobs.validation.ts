// DEV-11 | jobs | validation
import { randomUUID } from 'crypto';
import { z } from 'zod';

const screeningQuestionSchema = z.object({
  questionId: z.string().trim().min(1).optional().default(() => randomUUID()),
  question: z.string().trim().min(3).max(500),
  type: z.enum(['TEXT', 'YES_NO', 'MULTIPLE_CHOICE']),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1)).optional(),
});

const hiringTeamMemberSchema = z.object({
  userId: z.string().trim().min(1),
  role: z.enum(['HIRING_MANAGER', 'RECRUITER', 'INTERVIEWER']),
});

const baseJobFields = {
  companyName: z.string().trim().max(160).optional(),
  title: z.string().trim().min(2).max(160),
  departmentId: z.string().trim().min(1),
  category: z.string().trim().max(100).optional(),
  headcount: z.number().int().min(1).max(500),
  employmentType: z.enum(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP']),
  workArrangement: z.enum(['ON_SITE', 'HYBRID', 'REMOTE']).optional(),
  seniorityLevel: z
    .enum(['INTERN', 'JUNIOR', 'MID', 'SENIOR', 'LEAD', 'MANAGER', 'DIRECTOR'])
    .optional(),
  minExperienceYears: z.number().min(0).max(50).optional(),
  maxExperienceYears: z.number().min(0).max(50).optional(),
  salaryMin: z.number().min(0).optional(),
  salaryMax: z.number().min(0).optional(),
  salaryCurrency: z.string().trim().min(3).max(10).optional(),
  salaryPeriod: z.enum(['HOURLY', 'MONTHLY', 'YEARLY']).optional(),
  referenceNumber: z.string().trim().max(80).optional(),
  location: z.string().trim().max(160).optional(),
  isRemote: z.boolean().optional(),
  description: z.string().trim().min(10).max(5000),
  requiredSkills: z.array(z.string().trim().min(1)).optional(),
  niceToHaveSkills: z.array(z.string().trim().min(1)).optional(),
  benefits: z.array(z.string().trim().min(1)).optional(),
  responsibilities: z.array(z.string().trim().min(1)).optional(),
  qualifications: z.array(z.string().trim().min(1)).optional(),
  screeningQuestions: z.array(screeningQuestionSchema).optional(),
};

export const createJobSchema = z.object({
  ...baseJobFields,
  hiringTeam: z.array(hiringTeamMemberSchema).optional(),
  recruitmentRequestId: z.string().trim().optional(),
  jobRequirementVersionId: z.string().trim().optional(),
  isPublic: z.boolean().optional(),
  closingDate: z.coerce.date().optional(),
});

export const updateJobSchema = createJobSchema.partial();

export const assignHiringTeamSchema = z.object({
  members: z.array(hiringTeamMemberSchema).min(1),
});

export const createJobTemplateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  ...baseJobFields,
});