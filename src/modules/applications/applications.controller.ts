// DEV-13 | applications | HTTP adapter (Phase B5)
import type { NextFunction, Response } from 'express';
import { ZodError } from 'zod';
import type { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { AppError } from '../../utils/errors';
import type { TransactionalSubmissionService } from './applications.submission';
import { documentSubmissionSchema } from './applications.validation';

// Structural dependency: production composition must use the transactional
// document-selection service, not the provisional snapshot-ID service.
export type ApplicationSubmissionPort = Pick<TransactionalSubmissionService, 'submit'>;

export function createApplicationController(
  submission: ApplicationSubmissionPort,
  clock: () => Date = () => new Date(),
) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const userId = req.user?.id;
      // Defensive check: the shared authentication middleware verifies the JWT,
      // but does not validate the type of its subject at runtime.
      if (typeof userId !== 'string' || !userId.trim()) {
        throw new AppError('Authentication required', 401, 'UNAUTHORIZED');
      }
      // The existing strict schema rejects candidateId, userId, cvSnapshotId,
      // tenantId, status, reference, and all other unknown request fields.
      const input = documentSubmissionSchema.parse(req.body);
      const receipt = await submission.submit(userId, input, clock());
      if (
        !receipt ||
        typeof receipt.applicationId !== 'string' ||
        !/^[a-fA-F0-9]{24}$/.test(receipt.applicationId) ||
        typeof receipt.applicationReference !== 'string' ||
        !receipt.applicationReference.trim()
      ) {
        throw new AppError('Application submission unavailable', 503, 'SUBMISSION_UNAVAILABLE');
      }

      // Do not serialize the service object directly: only expose the receipt.
      res.setHeader('Cache-Control', 'no-store');
      return res.status(201).json({
        data: {
          applicationId: receipt.applicationId,
          applicationReference: receipt.applicationReference,
        },
      });
    } catch (error) {
      if (error instanceof ZodError) {
        // The shared error middleware does not map ZodError to HTTP 400.
        // Translate here, without exposing raw input or validation internals.
        return next(new AppError('Invalid application submission', 400, 'VALIDATION_ERROR'));
      }
      if (error instanceof AppError) return next(error);
      // Avoid the shared middleware's account-specific DUPLICATE_EMAIL mapping
      // for unrelated raw MongoDB errors; only the repository may classify BR-006.
      // Also avoid exposing raw database diagnostics in development responses.
      return next(new AppError('Application submission failed', 500, 'INTERNAL_SERVER_ERROR'));
    }
  };
}
