export const USER_ROLES = [
  'JOB_SEEKER',
  'ADMIN',
  'HR_MANAGER',
  'HIRING_MANAGER',
  'INTERVIEWER',
  'SUPER_ADMIN',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  JOB_SEEKER: 'Job Seeker',
  ADMIN: 'Admin',
  HR_MANAGER: 'HR Manager',
  HIRING_MANAGER: 'Hiring Manager',
  INTERVIEWER: 'Interviewer',
  SUPER_ADMIN: 'Super Admin',
};

export const GENDERS = ['MALE', 'FEMALE'] as const;
export type Gender = (typeof GENDERS)[number];

export const AUTH_PROVIDERS = ['LOCAL', 'GOOGLE'] as const;
export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  phone?: string;
  gender?: Gender;
  birthday?: string;
  role: UserRole;
  authProvider: AuthProvider;
  avatarUrl?: string;
  isActive: boolean;
  isEmailVerified: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLocalUserInput {
  name: string;
  email: string;
  phone: string;
  gender: Gender;
  birthday: Date;
  passwordHash: string;
  role?: UserRole;
}

export interface CreateGoogleUserInput {
  name: string;
  email: string;
  googleId: string;
  avatarUrl?: string;
  role?: UserRole;
}
