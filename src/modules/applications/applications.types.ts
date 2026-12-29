// DEV-13 | applications | types
import type { z } from 'zod';
import type { submitApplicationSchema, withdrawApplicationSchema } from './applications.validation';

// Provisional internal inputs. Adapters must normalize IDs and map the approved
// DEV-11 job and DEV-14 pipeline contracts to these facts.
export type SubmitApplicationInput = z.infer<typeof submitApplicationSchema>;
export type WithdrawApplicationInput = z.infer<typeof withdrawApplicationSchema>;

export interface JobEligibility {
  jobId: string;
  published: boolean;
  open: boolean;
  closesAt?: Date;
}

export interface ApplicationState {
  applicationId: string;
  candidateId: string;
  jobId: string;
  active: boolean;
  terminal: boolean;
}
