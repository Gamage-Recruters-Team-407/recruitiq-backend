// DEV-08 | cv-management | parsed profile shape + validation (SRS FR-CND-003, FR-CND-004, FR-CND-005)
// Same shape the frontend review page uses (parser's CandidateParsedProfile v1, camelCase).
import { z } from "zod";
import { AppError } from "../../utils/errors";

const str = (max: number) => z.string().trim().max(max);
const confidence = z.number().min(0).max(1).nullable();
const source = z.object({ page: z.number().int().min(1).max(50), section: str(60) }).nullable().optional();
const flags = z.array(z.enum(["AMBIGUOUS_DATE", "MISSING_DATA", "LOW_CONFIDENCE"])).max(5).default([]);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the format YYYY-MM").nullable();
const year = z.number().int().min(1950).max(2100).nullable();
const id = str(64).min(1);

const parsedValue = z.object({ value: str(300), confidence, source });

export const parsedProfileSchema = z.object({
  personalInfo: z.object({
    fullName: parsedValue,
    email: parsedValue,
    phone: parsedValue,
    location: parsedValue,
    links: z.array(str(300)).max(10).transform((l) => l.filter(Boolean)),
  }),
  professionalSummary: z.object({ value: str(1000), confidence, source }),
  workExperience: z
    .array(
      z.object({
        id,
        company: str(150),
        roleTitle: str(150),
        startDate: month,
        endDate: month,
        isCurrent: z.boolean(),
        responsibilities: str(3000),
        rawDateText: str(100).nullable().optional(),
        confidence,
        source,
        flags,
      })
    )
    .max(30),
  education: z
    .array(z.object({ id, institution: str(200), degree: str(150), major: str(150), gradYear: year, confidence, source, flags }))
    .max(20),
  certifications: z
    .array(z.object({ id, name: str(200), issuer: str(200), year, confidence, source, flags }))
    .max(30),
  skills: z
    .array(
      z.object({
        id,
        skillId: str(64).nullable(),
        name: str(100).min(1),
        rawText: str(100).nullable().optional(),
        origin: z.enum(["AI_PARSED", "SELF_DECLARED"]),
        sourceSection: str(60).nullable().optional(),
        proficiency: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"]).nullable(),
        yearsUsed: z.number().min(0).max(50).nullable(),
        confidence,
      })
    )
    .max(100),
  unmappedSkills: z
    .array(z.object({ id, rawText: str(100), suggestion: z.object({ skillId: str(64), name: str(100) }).nullable().optional() }))
    .max(50),
});

export type ParsedProfile = z.infer<typeof parsedProfileSchema>;

export const saveReviewSchema = z.object({
  profile: parsedProfileSchema,
  reviewedFields: z.array(str(120)).max(500).default([]),
});

export type SaveReviewBody = z.infer<typeof saveReviewSchema>;

export function parseSaveReviewBody(body: unknown): SaveReviewBody {
  const parsed = saveReviewSchema.safeParse(body ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new AppError(
      `Some details aren't valid (${first?.path.join(".") || "profile"}): ${first?.message || "invalid value"}`,
      400,
      "VALIDATION_ERROR"
    );
  }
  return parsed.data;
}

/**
 * Required data before a CV can be verified. Mirrors the "blocking" checks on the
 * review page, so the rules hold even if someone calls the API directly.
 */
export function findBlockingProblems(p: ParsedProfile): string[] {
  const problems: string[] = [];
  if (!p.personalInfo.fullName.value) problems.push("Full name is required.");
  if (!z.email().safeParse(p.personalInfo.email.value).success) problems.push("A valid email is required.");
  p.workExperience.forEach((e, i) => {
    const label = e.roleTitle || e.company || `Job ${i + 1}`;
    if (!e.company || !e.roleTitle) problems.push(`${label}: company and job title are required.`);
    else if (!e.startDate) problems.push(`${label}: start month is required.`);
    else if (!e.isCurrent && !e.endDate) problems.push(`${label}: add an end month or mark it as current.`);
    else if (!e.isCurrent && e.endDate && e.endDate < e.startDate) problems.push(`${label}: end date is before start date.`);
  });
  p.education.forEach((e, i) => {
    if (!e.institution) problems.push(`Education ${i + 1}: institution is required.`);
  });
  p.certifications.forEach((c, i) => {
    if (!c.name) problems.push(`Certification ${i + 1}: name is required.`);
  });
  if (p.unmappedSkills.length) problems.push("Decide what to do with the skills we couldn't match.");
  return problems;
}

/** Empty profile so a candidate can fill in details by hand when AI couldn't read the CV. */
export function emptyProfile(): ParsedProfile {
  const blank = { value: "", confidence: null, source: null };
  return {
    personalInfo: { fullName: { ...blank }, email: { ...blank }, phone: { ...blank }, location: { ...blank }, links: [] },
    professionalSummary: { ...blank },
    workExperience: [],
    education: [],
    certifications: [],
    skills: [],
    unmappedSkills: [],
  };
}