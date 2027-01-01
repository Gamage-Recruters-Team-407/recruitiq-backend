import { expect, test } from 'vitest';
import { ZodError } from 'zod';
import type { ScreeningQuestion } from '../../src/modules/jobs/jobs.types';
import {
  submitApplicationSchema, validateScreeningAnswers,
} from '../../src/modules/applications/applications.validation';

const questions: ScreeningQuestion[] = [
  { questionId: 'why', question: 'Why this role?', required: true, type: 'TEXT' },
  { questionId: 'travel', question: 'Can you travel?', required: true, type: 'YES_NO' },
  { questionId: 'shift', question: 'Which shift?', required: false, type: 'MULTIPLE_CHOICE',
    options: ['Morning', 'Evening'] },
];
const answers = [
  { questionId: 'why', answer: 'Interested' },
  { questionId: 'travel', answer: false },
];

test('omits optional answers and accepts false for a required boolean', () => {
  expect(validateScreeningAnswers(questions, answers)).toEqual(answers);
  expect(validateScreeningAnswers([])).toEqual([]);
});

test('normalizes text and option whitespace without changing source data', () => {
  const input = [
    { questionId: ' why ', answer: ' Interested ' },
    { questionId: 'travel', answer: true },
    { questionId: 'shift', answer: ' Evening ' },
  ];
  const before = structuredClone({ questions, input });
  expect(validateScreeningAnswers(questions, input)).toEqual([
    answers[0], input[1], { questionId: 'shift', answer: 'Evening' },
  ]);
  expect({ questions, input }).toEqual(before);
});

test.each([
  { reason: 'omitted answers', input: undefined },
  { reason: 'missing text', input: answers.slice(1) },
  { reason: 'missing boolean', input: answers.slice(0, 1) },
  { reason: 'wrong text type', input: [{ questionId: 'why', answer: true }, answers[1]] },
  { reason: 'blank text', input: [{ questionId: 'why', answer: ' ' }, answers[1]] },
  { reason: 'string boolean', input: [answers[0], { questionId: 'travel', answer: 'false' }] },
  { reason: 'unknown question', input: [...answers, { questionId: 'unknown', answer: true }] },
  { reason: 'duplicate after trimming', input: [...answers, { questionId: ' why ', answer: 'Again' }] },
  { reason: 'option outside list', input: [...answers, { questionId: 'shift', answer: 'morning' }] },
  { reason: 'array of options', input: [...answers, { questionId: 'shift', answer: ['Morning'] }] },
  { reason: 'boolean option', input: [...answers, { questionId: 'shift', answer: false }] },
])('rejects $reason', ({ input }) => {
  expect(() => validateScreeningAnswers(questions, input)).toThrow(ZodError);
});

test('required choice needs a configured option and an answer', () => {
  const required = { ...questions[2], required: true };
  const response = [{ questionId: 'shift', answer: 'Morning' }];
  expect(() => validateScreeningAnswers([required])).toThrow(ZodError);
  expect(() => validateScreeningAnswers([{ ...required, options: undefined }], response)).toThrow(ZodError);
  expect(validateScreeningAnswers([required], response)).toEqual(response);
});

test('rejects ambiguous job question definitions', () => {
  expect(() => validateScreeningAnswers([...questions, questions[0]], answers)).toThrow(ZodError);
});

test('existing internal schema accepts screening answers and rejects duplicates', () => {
  const input = { candidateId: 'a', jobId: 'b', processingConsent: true, screeningAnswers: answers };
  expect(submitApplicationSchema.parse(input)).toEqual(input);
  expect(submitApplicationSchema.safeParse({ ...input, screeningAnswers: [...answers, answers[0]] }).success)
    .toBe(false);
});
