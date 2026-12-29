import { Gender, UserDTO, UserRole } from '../users/users.types';

export interface RegisterInput {
  name: string;
  email: string;
  phone: string;
  gender: Gender;
  birthday: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface GoogleAuthInput {
  idToken?: string;
  accessToken?: string;
  email?: string;
  name?: string;
  googleId?: string;
  avatarUrl?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse {
  user: UserDTO;
  accessToken: string;
  refreshToken: string;
  isNewUser?: boolean;
}

export interface JwtTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}
