import axios from 'axios';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { AppError } from '../../utils/errors';
import { toUserDTO, UserDocument } from '../users/users.repository';
import { AuthRepository } from './auth.repository';
import {
  AuthResponse,
  AuthTokens,
  GoogleAuthInput,
  JwtTokenPayload,
  LoginInput,
  RegisterInput,
} from './auth.types';

const SALT_ROUNDS = 10;

function getAccessSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (secret && secret.trim().length > 0) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is required in production');
  }
  return 'recruitiq-dev-access-secret';
}

function getRefreshSecret(): string {
  const secret = process.env.JWT_REFRESH_SECRET;
  if (secret && secret.trim().length > 0) return secret;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_REFRESH_SECRET is required in production');
  }
  return 'recruitiq-dev-refresh-secret';
}

interface VerifiedGoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export class AuthService {
  constructor(private readonly repository = new AuthRepository()) {}

  private signTokens(user: UserDocument): AuthTokens {
    const payload: JwtTokenPayload = {
      sub: String(user._id),
      email: user.email,
      role: user.role,
    };

    const accessToken = jwt.sign(payload, getAccessSecret(), {
      expiresIn: '1h',
    });

    const refreshToken = jwt.sign(payload, getRefreshSecret(), {
      expiresIn: '7d',
    });

    return { accessToken, refreshToken };
  }

  private async issueSession(
    user: UserDocument,
    isNewUser?: boolean
  ): Promise<AuthResponse> {
    const tokens = this.signTokens(user);
    const refreshTokenHash = await bcrypt.hash(tokens.refreshToken, SALT_ROUNDS);
    await this.repository.setRefreshTokenHash(String(user._id), refreshTokenHash);

    return {
      user: toUserDTO(user),
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      ...(isNewUser !== undefined ? { isNewUser } : {}),
    };
  }

  private async verifyGoogleProfile(
    input: GoogleAuthInput
  ): Promise<VerifiedGoogleProfile> {
    if (input.idToken) {
      const { data } = await axios.get<{
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
        aud?: string;
      }>('https://oauth2.googleapis.com/tokeninfo', {
        params: { id_token: input.idToken },
        timeout: 8000,
      });

      const configuredClientId = process.env.GOOGLE_CLIENT_ID;
      if (configuredClientId && data.aud !== configuredClientId) {
        throw new AppError('Google token audience mismatch', 401, 'INVALID_GOOGLE_TOKEN');
      }

      if (!data.sub || !data.email) {
        throw new AppError('Invalid Google ID token', 401, 'INVALID_GOOGLE_TOKEN');
      }

      return {
        googleId: data.sub,
        email: data.email.toLowerCase().trim(),
        name: data.name?.trim() || data.email.split('@')[0],
        avatarUrl: data.picture,
      };
    }

    if (input.accessToken) {
      const { data } = await axios.get<{
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      }>('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${input.accessToken}` },
        timeout: 8000,
      });

      if (!data.sub || !data.email) {
        throw new AppError('Invalid Google access token', 401, 'INVALID_GOOGLE_TOKEN');
      }

      return {
        googleId: data.sub,
        email: data.email.toLowerCase().trim(),
        name: data.name?.trim() || data.email.split('@')[0],
        avatarUrl: data.picture,
      };
    }

    // Local development fallback when Google OAuth Client ID is not configured
    if (
      process.env.NODE_ENV !== 'production' &&
      !process.env.GOOGLE_CLIENT_ID &&
      input.email &&
      input.name
    ) {
      const normalizedEmail = input.email.toLowerCase().trim();
      return {
        googleId: input.googleId || `google-dev-${normalizedEmail}`,
        email: normalizedEmail,
        name: input.name.trim(),
        avatarUrl: input.avatarUrl,
      };
    }

    throw new AppError('Google authentication token is required', 400, 'GOOGLE_TOKEN_REQUIRED');
  }

  async register(input: RegisterInput): Promise<AuthResponse> {
    const existing = await this.repository.findByEmail(input.email);
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(input.password, SALT_ROUNDS);

    // Registration always assigns the JOB_SEEKER role
    const user = await this.repository.createLocalUser({
      name: input.name,
      email: input.email,
      phone: input.phone,
      gender: input.gender,
      birthday: new Date(input.birthday),
      passwordHash,
      role: 'JOB_SEEKER',
    });

    return this.issueSession(user, true);
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const user = await this.repository.findByEmailWithPassword(input.email);
    if (!user) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    if (!user.passwordHash) {
      throw new AppError(
        'This account uses Google Sign-In. Please continue with Google.',
        400,
        'USE_GOOGLE_LOGIN'
      );
    }

    const valid = await bcrypt.compare(input.password, user.passwordHash);
    if (!valid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    if (!user.isActive) {
      throw new AppError('Your account is deactivated', 403, 'ACCOUNT_INACTIVE');
    }

    await this.repository.updateLastLogin(String(user._id));
    return this.issueSession(user, false);
  }

  async googleLogin(input: GoogleAuthInput): Promise<AuthResponse> {
    const profile = await this.verifyGoogleProfile(input);

    let user = await this.repository.findByGoogleIdOrEmail(profile.googleId, profile.email);
    let isNewUser = false;

    if (!user) {
      // First-time Google login: save account as JOB_SEEKER
      user = await this.repository.createGoogleUser({
        name: profile.name,
        email: profile.email,
        googleId: profile.googleId,
        avatarUrl: profile.avatarUrl,
        role: 'JOB_SEEKER',
      });
      isNewUser = true;
    } else {
      if (!user.isActive) {
        throw new AppError('Your account is deactivated', 403, 'ACCOUNT_INACTIVE');
      }
      user =
        (await this.repository.linkGoogleAndUpdateLogin(
          String(user._id),
          profile.googleId,
          profile.avatarUrl
        )) || user;
    }

    return this.issueSession(user, isNewUser);
  }

  async refresh(refreshToken: string): Promise<AuthResponse> {
    if (!refreshToken) {
      throw new AppError('Refresh token is required', 401, 'MISSING_REFRESH_TOKEN');
    }

    let decoded: JwtTokenPayload;
    try {
      decoded = jwt.verify(refreshToken, getRefreshSecret()) as JwtTokenPayload;
    } catch {
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    const user = await this.repository.findByIdWithRefreshToken(decoded.sub);
    if (!user || !user.refreshTokenHash) {
      throw new AppError('Session not found. Please log in again.', 401, 'SESSION_NOT_FOUND');
    }

    const matches = await bcrypt.compare(refreshToken, user.refreshTokenHash);
    if (!matches) {
      throw new AppError('Invalid refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    return this.issueSession(user);
  }

  async logout(userId: string): Promise<void> {
    await this.repository.setRefreshTokenHash(userId, null);
  }

  async getMe(userId: string) {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return toUserDTO(user);
  }
}
