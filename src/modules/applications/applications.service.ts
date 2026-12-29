// DEV-13 | applications | service
import type {
  ApplicationState,
  JobEligibility,
  SubmitApplicationInput,
  WithdrawApplicationInput,
} from './applications.types';

function isActive(application: ApplicationState) {
  return application.active && !application.terminal;
}

// FR-PIP-001. Terminal history alone does not settle the future reapplication policy.
export function canSubmitApplication(
  input: SubmitApplicationInput,
  job: JobEligibility,
  existing: readonly ApplicationState[],
  now: Date
): boolean {
  if (!input.processingConsent || input.jobId !== job.jobId || !job.published || !job.open) {
    return false;
  }
  if (job.closesAt !== undefined && !(now < job.closesAt)) return false;

  return !existing.some(
    (application) =>
      application.candidateId === input.candidateId &&
      application.jobId === input.jobId &&
      isActive(application)
  );
}

// FR-PIP-006
export function canWithdrawApplication(
  input: WithdrawApplicationInput,
  application: ApplicationState
): boolean {
  return (
    input.applicationId === application.applicationId &&
    input.candidateId === application.candidateId &&
    isActive(application)
  );
}
