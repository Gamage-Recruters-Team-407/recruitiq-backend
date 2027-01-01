import { AppError } from '../../utils/errors';
import {
  cvSnapshotService, type CreateSnapshotInput, type CreatedSnapshot,
} from '../cv-management/cv-management.snapshot.service';
import type { SnapshotCreator } from './applications.ports';

type SnapshotService = {
  createForApplication(input: CreateSnapshotInput): Promise<CreatedSnapshot>;
};

function translateSnapshotError(error: unknown): never {
  // Preserve driver error labels for transaction retries. The controller masks raw errors.
  if (!(error instanceof AppError)) throw error;
  switch (error.code) {
    case 'CV_NOT_FOUND':
      throw new AppError('CV not found', 404, error.code);
    case 'CV_NOT_VERIFIED':
      throw new AppError('Verify your CV before applying', 409, error.code);
    case 'CV_ARCHIVED':
      throw new AppError('Restore your CV before applying', 409, error.code);
    case 'SNAPSHOT_EXISTS':
      throw new AppError('Application already has a different CV', 409, error.code);
    default:
      throw new AppError('Application submission unavailable', 503, 'SUBMISSION_UNAVAILABLE');
  }
}

export class Dev08SnapshotCreator implements SnapshotCreator {
  constructor(private readonly service: SnapshotService = cvSnapshotService) {}

  async createForApplication(input: Parameters<SnapshotCreator['createForApplication']>[0]) {
    const { userId, candidateId, applicationId, cvDocumentId, session } = input;
    if (!session?.inTransaction()) {
      throw new AppError('Application submission unavailable', 503, 'SUBMISSION_UNAVAILABLE');
    }

    // DEV-08 compares retry document IDs against the stored ObjectId's lowercase hex.
    const documentId = cvDocumentId.toLowerCase();
    let snapshot: CreatedSnapshot;
    try {
      snapshot = await this.service.createForApplication({
        userId, applicationId, cvDocumentId: documentId, session,
      });
    } catch (error) {
      translateSnapshotError(error);
    }
    if (typeof snapshot?.snapshotId !== 'string' || !/^[a-f0-9]{24}$/i.test(snapshot.snapshotId) ||
        typeof snapshot.cvDocumentId !== 'string' || snapshot.cvDocumentId.toLowerCase() !== documentId) {
      throw new AppError('CV snapshot unavailable', 403, 'SNAPSHOT_UNAVAILABLE');
    }
    // DEV-08 enforces user ownership. The profile ID comes only from DEV-13's identity resolver.
    return { userId, candidateId, cvDocumentId, cvSnapshotId: snapshot.snapshotId };
  }
}
