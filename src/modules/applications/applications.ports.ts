import type { ClientSession } from 'mongoose';
import type { ScreeningQuestion } from '../jobs/jobs.types';
import type { ApplicationState, JobEligibility, SubmitApplicationInput } from './applications.types';

export interface SubmissionJob extends JobEligibility {
  tenantId: string;
  jobRequirementVersionId?: string;
  screeningQuestions?: readonly ScreeningQuestion[];
}

export interface CandidateIdentityResolver {
  resolveCandidateId(authenticatedUserId: string): Promise<string | null>;
}

export interface SnapshotResolver {
  resolveOwnedSnapshot(candidateId: string, snapshotId: string): Promise<{
    candidateId: string;
    cvSnapshotId: string;
  } | null>;
}

export interface PublishedJobReader {
  findPublishedJob(jobId: string): Promise<SubmissionJob | null>;
}

export interface RequirementVersion {
  tenantId: string;
  jobId: string;
  jobRequirementVersionId: string;
}

export interface RequirementVersionResolver {
  resolveExactVersion(expected: RequirementVersion): Promise<RequirementVersion | null>;
}

export interface InitialLifecycle {
  status: string;
  active: boolean;
  terminal: boolean;
}

export interface LifecycleInitializer {
  initialize(job: Readonly<SubmissionJob>): Promise<InitialLifecycle | null>;
}

export interface ApplicationCreation extends SubmitApplicationInput, RequirementVersion {
  cvSnapshotId: string;
  lifecycle: InitialLifecycle;
  submittedAt: Date;
  consentedAt: Date;
}

export interface ApplicationRepository {
  findActive(candidateId: string, jobId: string): Promise<ApplicationState | null>;
  // Must enforce uniqueness at write time, even after a successful preflight check.
  createAtomic(input: ApplicationCreation): Promise<
    { outcome: 'created'; applicationId: string } | { outcome: 'duplicate' }
  >;
}

export interface SubmissionDependencies {
  identity: CandidateIdentityResolver;
  snapshots: SnapshotResolver;
  jobs: PublishedJobReader;
  versions: RequirementVersionResolver;
  lifecycle: LifecycleInitializer;
  applications: ApplicationRepository;
}

// B2B uses a selected document, never an existing snapshot supplied by a client.
export interface ApplicationOwner {
  userId: string;
  candidateId: string;
}

export interface SnapshotCreator {
  createForApplication(input: {
    cvDocumentId: string;
    userId: string;
    applicationId: string;
    session: ClientSession;
  }): Promise<(ApplicationOwner & { cvSnapshotId: string; cvDocumentId: string }) | null>;
}

export interface JobVersionReader {
  findExact(expected: RequirementVersion, session: ClientSession):
    Promise<(RequirementVersion & { version: number }) | null>;
}

export interface NewApplication extends SubmitApplicationInput, RequirementVersion, ApplicationOwner {
  applicationId: string;
  applicationReference: string;
  cvDocumentId: string;
  cvSnapshotId: string;
  jobRequisitionVersion: number;
  submittedAt: Date;
  consentedAt: Date;
}

export interface TransactionalApplications {
  findActiveOwned(owner: ApplicationOwner, jobId: string, session: ClientSession): Promise<ApplicationState | null>;
  insert(input: NewApplication, session: ClientSession): Promise<string>;
}

export interface TransactionalDependencies {
  identity: CandidateIdentityResolver;
  jobs: PublishedJobReader;
  snapshots: SnapshotCreator;
  versions: JobVersionReader;
  applications: TransactionalApplications;
  nextReference(): string;
  transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T>;
}
