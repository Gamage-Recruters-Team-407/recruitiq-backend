// DEV-13 | applications | validation
import { z } from 'zod';
import type { ScreeningQuestion } from '../jobs/jobs.types';

// Internal commands only. A trusted adapter must supply candidateId from authenticated context.
const identifier = z.string().trim().min(1);

const screeningAnswersSchema = z.array(z.strictObject({
  questionId: identifier,
  answer: z.union([z.string().trim().min(1), z.boolean()]),
})).superRefine((answers, ctx) => {
  const seen = new Set<string>();
  answers.forEach(({ questionId }, index) => {
    if (seen.has(questionId)) {
      ctx.addIssue({ code: 'custom', path: [index, 'questionId'], message: 'Duplicate answer' });
    }
    seen.add(questionId);
  });
});

export function validateScreeningAnswers(questions: readonly ScreeningQuestion[], input: unknown = []) {
  return screeningAnswersSchema.superRefine((answers, ctx) => {
    const byId = new Map(questions.map((question) => [question.questionId, question]));
    if (byId.size !== questions.length) {
      ctx.addIssue({ code: 'custom', message: 'Ambiguous screening question IDs' });
      return;
    }
    const answered = new Set(answers.map(({ questionId }) => questionId));
    for (const question of questions) {
      if (question.required && !answered.has(question.questionId)) {
        ctx.addIssue({ code: 'custom', message: 'Missing required answer for ' + question.questionId });
      }
    }
    answers.forEach(({ questionId, answer }, index) => {
      const question = byId.get(questionId);
      if (!question) {
        ctx.addIssue({ code: 'custom', path: [index, 'questionId'], message: 'Unknown question' });
        return;
      }
      const valid =
        (question.type === 'TEXT' && typeof answer === 'string') ||
        (question.type === 'YES_NO' && typeof answer === 'boolean') ||
        (question.type === 'MULTIPLE_CHOICE' && typeof answer === 'string' &&
          question.options?.includes(answer));
      if (!valid) {
        ctx.addIssue({ code: 'custom', path: [index, 'answer'], message: 'Invalid screening answer' });
      }
    });
  }).parse(input);
}

export const submitApplicationSchema = z.object({
  candidateId: identifier,
  jobId: identifier,
  processingConsent: z.literal(true),
  coverNote: z.string().trim().optional(),
  screeningAnswers: screeningAnswersSchema.optional(),
});

// Candidate identity is never accepted from the submission payload.
export const submissionRequestSchema = submitApplicationSchema.omit({ candidateId: true })
  .extend({ cvSnapshotId: identifier }).strict();

export const documentSubmissionSchema = submitApplicationSchema.omit({ candidateId: true })
  .extend({ cvDocumentId: identifier.regex(/^[a-fA-F0-9]{24}$/) }).strict();

export const withdrawApplicationSchema = z.object({
  candidateId: identifier,
  applicationId: identifier,
  reason: z.string().trim().optional(),
});
