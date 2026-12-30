// DEV-13 | applications | repository
import { Types, type ClientSession, type Connection } from 'mongoose';
import { AppError } from '../../utils/errors';
import {
  ACTIVE_INDEX, ACTIVE_STAGES, JobApplicationModel, REFERENCE_INDEX,
} from './applications.model';
import type { ApplicationOwner, NewApplication, TransactionalApplications } from './applications.ports';

export function activeConflict() {
  return new AppError('An active application already exists', 409, 'ACTIVE_APPLICATION_EXISTS');
}

function translateDuplicate(error: unknown, applicationWrite = false): never {
  if (error && typeof error === 'object' && 'code' in error && error.code === 11000) {
    const { keyPattern, message } = error as { keyPattern?: Record<string, number>; message?: string };
    if ((applicationWrite && keyPattern?.candidateId && keyPattern.jobId) || message?.includes(ACTIVE_INDEX)) {
      throw activeConflict();
    }
    if ((applicationWrite && keyPattern?.applicationReference) || message?.includes(REFERENCE_INDEX)) {
      throw new AppError('Application reference already exists', 409, 'APPLICATION_REFERENCE_EXISTS');
    }
  }
  throw error;
}

export function applicationTransaction(connection: Connection) {
  return async <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => {
    try {
      return await connection.transaction(work, { writeConcern: { w: 'majority' } });
    } catch (error) {
      translateDuplicate(error);
    }
  };
}

function ownedBy({ userId, candidateId }: ApplicationOwner) {
  if (![userId, candidateId].every((id) => typeof id === 'string' && Types.ObjectId.isValid(id))) {
    throw new AppError('Invalid application owner', 403, 'INVALID_APPLICATION_OWNER');
  }
  return { userId, candidateId };
}

export class MongoApplicationRepository implements TransactionalApplications {
  async insert(input: NewApplication, session: ClientSession) {
    if (!session.inTransaction()) throw new Error('Application insert requires a transaction');
    const {
      applicationId, applicationReference, userId, candidateId, jobId, tenantId, cvDocumentId,
      cvSnapshotId, jobRequirementVersionId, jobRequisitionVersion, processingConsent,
      consentedAt, coverNote, screeningAnswers, submittedAt,
    } = input;
    try {
      const [created] = await JobApplicationModel.create([{
        _id: applicationId, applicationReference, userId, candidateId, jobId, tenantId,
        cvDocumentId, cvSnapshotId, jobRequirementVersionId, jobRequisitionVersion,
        processingConsent, consentedAt, coverNote, screeningAnswers, submittedAt,
        currentStage: 'APPLIED', stageEnteredAt: submittedAt,
      }], { session });
      if (!created || String(created._id) !== applicationId) throw new Error('Missing application write receipt');
      return applicationId;
    } catch (error) {
      translateDuplicate(error, true);
    }
  }

  findById(owner: ApplicationOwner, id: string, session?: ClientSession) {
    return JobApplicationModel.findOne({ ...ownedBy(owner), _id: id }, null, { session }).lean().exec();
  }

  findByReference(owner: ApplicationOwner, applicationReference: string, session?: ClientSession) {
    return JobApplicationModel.findOne({ ...ownedBy(owner), applicationReference }, null, { session }).lean().exec();
  }

  async findActiveOwned(owner: ApplicationOwner, jobId: string, session: ClientSession) {
    const row = await JobApplicationModel.findOne({
      ...ownedBy(owner), jobId, currentStage: { $in: [...ACTIVE_STAGES] },
    }, '_id', { session }).lean().exec();
    return row ? {
      applicationId: String(row._id), candidateId: owner.candidateId, jobId, active: true, terminal: false,
    } : null;
  }

  listOwned(owner: ApplicationOwner, page = 1, limit = 20, session?: ClientSession) {
    const skip = (page - 1) * limit;
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) ||
        limit < 1 || limit > 100 || !Number.isSafeInteger(skip)) {
      throw new AppError('Invalid application pagination', 400, 'INVALID_PAGINATION');
    }
    return JobApplicationModel.find(ownedBy(owner), null, { session })
      .sort({ submittedAt: -1, _id: -1 }).skip(skip).limit(limit).lean().exec();
  }

  // Internal only. DEV-14 history and interview work must join this same transaction.
  withdrawOwned(owner: ApplicationOwner, id: string, version: number, at: Date,
    session: ClientSession, reason?: string) {
    if (!session.inTransaction()) throw new Error('Withdrawal requires a transaction');
    if (!Number.isSafeInteger(version) || version < 1 || !Number.isFinite(at.getTime())) {
      throw new AppError('Invalid withdrawal precondition', 400, 'INVALID_WITHDRAWAL');
    }
    return JobApplicationModel.findOneAndUpdate({
      ...ownedBy(owner), _id: id, version, isLocked: false, currentStage: { $in: [...ACTIVE_STAGES] },
    }, {
      $set: {
        currentStage: 'WITHDRAWN', isLocked: true, stageEnteredAt: at, withdrawnAt: at,
        withdrawalReason: reason?.trim(),
      },
      $unset: { currentStageId: 1 },
      $inc: { version: 1 },
    }, { session, returnDocument: 'after', runValidators: true }).lean().exec();
  }
}
