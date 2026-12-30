export type UserRole =
  | 'SUPER_ADMIN'
  | 'COMPANY_ADMIN'
  | 'HR_RECRUITER'
  | 'HIRING_MANAGER'
  | 'CANDIDATE'
  | 'INTERVIEWER';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  companyId: string | null;
  accountStatus: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED' | 'DEACTIVATED';
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, message: string, code = 'APP_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.name = 'AppError';
  }
}

// Well-known deterministic IDs for standalone local dev & testing until DEV-04 is merged.
export const DEV_SEED_IDS = {
  companyA: '11111111-1111-4111-8111-111111111111',
  companyB: '22222222-2222-4222-8222-222222222222',
  recruiter1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  hiringManager1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  companyAdmin1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
  superAdmin1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
  candidate1: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
  candidate2: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
  candidate3: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
  app1: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1',
  app2: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2',
  app3: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3',
  job1: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1',
  job2: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd2',
  thread1: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
  thread2: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
  thread3: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3',
} as const;
