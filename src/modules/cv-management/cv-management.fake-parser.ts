// DEV-08 | cv-management | fake parser (LOCAL TESTING ONLY)
// DEV-09's AI parser isn't connected yet. With CV_FAKE_PARSER=true this fills in a
// sample result so the review page can be tested end to end. It never runs in production.
import type { ParsedProfile } from "./cv-management.profile";

export function sampleParsedProfile(): ParsedProfile {
  const src = (section: string) => ({ page: 1, section });
  return {
    personalInfo: {
      fullName: { value: "Kasun Perera", confidence: 0.98, source: src("Contact") },
      email: { value: "kasun.perera@example.com", confidence: 0.97, source: src("Contact") },
      phone: { value: "+94 77 123 4567", confidence: 0.62, source: src("Contact") },
      location: { value: "Colombo, Sri Lanka", confidence: 0.91, source: src("Contact") },
      links: ["linkedin.com/in/kasun-example"],
    },
    professionalSummary: {
      value: "Software engineer with 3 years of experience building web apps with React and Node.js.",
      confidence: 0.88,
      source: src("Summary"),
    },
    workExperience: [
      {
        id: "exp-1", company: "Example Tech (Pvt) Ltd", roleTitle: "Associate Software Engineer",
        startDate: null, endDate: null, isCurrent: true,
        responsibilities: "Built React dashboards and Node.js APIs. Worked in an Agile team of 6.",
        rawDateText: "2022 - Present", confidence: 0.66, source: src("Experience"), flags: ["AMBIGUOUS_DATE"],
      },
      {
        id: "exp-2", company: "Sample Labs", roleTitle: "Software Engineering Intern",
        startDate: "2021-06", endDate: "2021-12", isCurrent: false,
        responsibilities: "Wrote unit tests and fixed UI bugs.",
        rawDateText: "Jun 2021 - Dec 2021", confidence: 0.93, source: src("Experience"), flags: [],
      },
    ],
    education: [
      { id: "edu-1", institution: "Sample University", degree: "BSc (Hons)", major: "Software Engineering", gradYear: null, confidence: 0.81, source: src("Education"), flags: ["MISSING_DATA"] },
    ],
    certifications: [
      { id: "cert-1", name: "AWS Cloud Practitioner", issuer: "Amazon Web Services", year: 2023, confidence: 0.9, source: src("Certifications"), flags: [] },
    ],
    skills: [
      { id: "s-1", skillId: "sample-react", name: "React", rawText: "ReactJS", origin: "AI_PARSED", sourceSection: "Experience", proficiency: "ADVANCED", yearsUsed: 3, confidence: 0.95 },
      { id: "s-2", skillId: "sample-node", name: "Node.js", rawText: "NodeJS", origin: "AI_PARSED", sourceSection: "Experience", proficiency: "INTERMEDIATE", yearsUsed: 2, confidence: 0.93 },
      { id: "s-3", skillId: "sample-ts", name: "TypeScript", rawText: "TS", origin: "AI_PARSED", sourceSection: "Skills", proficiency: null, yearsUsed: null, confidence: 0.64 },
      { id: "s-4", skillId: "sample-mongodb", name: "MongoDB", rawText: "MongoDB", origin: "AI_PARSED", sourceSection: "Skills", proficiency: null, yearsUsed: null, confidence: 0.9 },
    ],
    unmappedSkills: [
      { id: "u-1", rawText: "Dockr", suggestion: { skillId: "sample-docker", name: "Docker" } },
      { id: "u-2", rawText: "LangGraph", suggestion: null },
    ],
  };
}