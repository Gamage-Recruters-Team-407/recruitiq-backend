import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthService } from '../../src/modules/auth/auth.service';
import { AuthRepository } from '../../src/modules/auth/auth.repository';
import { UserDocument } from '../../src/modules/users/users.repository';

function makeMockUser(overrides: Partial<UserDocument> = {}): UserDocument {
  const now = new Date();
  return {
    _id: '507f1f77bcf86cd799439011',
    name: 'Test User',
    email: 'test@example.com',
    phone: '+94771234567',
    gender: 'FEMALE',
    birthday: new Date('1999-05-14'),
    role: 'JOB_SEEKER',
    authProvider: 'LOCAL',
    isActive: true,
    isEmailVerified: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  } as unknown as UserDocument;
}

describe('AuthService', () => {
  let store: Map<string, UserDocument>;
  let repo: AuthRepository;
  let service: AuthService;

  beforeEach(() => {
    store = new Map();

    repo = {
      findByEmail: vi.fn(async (email: string) => store.get(email.toLowerCase()) ?? null),
      findByEmailWithPassword: vi.fn(
        async (email: string) => store.get(email.toLowerCase()) ?? null
      ),
      findByGoogleIdOrEmail: vi.fn(async (googleId: string, email: string) => {
        for (const u of store.values()) {
          if (u.googleId === googleId || u.email === email.toLowerCase()) return u;
        }
        return null;
      }),
      createLocalUser: vi.fn(async (input) => {
        const user = makeMockUser({
          name: input.name,
          email: input.email.toLowerCase(),
          phone: input.phone,
          gender: input.gender,
          birthday: input.birthday,
          passwordHash: input.passwordHash,
          role: input.role ?? 'JOB_SEEKER',
          authProvider: 'LOCAL',
        });
        store.set(user.email, user);
        return user;
      }),
      createGoogleUser: vi.fn(async (input) => {
        const user = makeMockUser({
          name: input.name,
          email: input.email.toLowerCase(),
          googleId: input.googleId,
          avatarUrl: input.avatarUrl,
          role: input.role ?? 'JOB_SEEKER',
          authProvider: 'GOOGLE',
          isEmailVerified: true,
        });
        store.set(user.email, user);
        return user;
      }),
      linkGoogleAndUpdateLogin: vi.fn(async (userId: string, googleId: string) => {
        for (const u of store.values()) {
          if (String(u._id) === userId) {
            u.googleId = googleId;
            u.lastLoginAt = new Date();
            return u;
          }
        }
        return null;
      }),
      updateLastLogin: vi.fn(async () => undefined),
      setRefreshTokenHash: vi.fn(async (userId: string, hash: string | null) => {
        for (const u of store.values()) {
          if (String(u._id) === userId) {
            u.refreshTokenHash = hash ?? undefined;
          }
        }
      }),
      findById: vi.fn(async () => null),
      findByIdWithRefreshToken: vi.fn(async () => null),
    } as unknown as AuthRepository;

    service = new AuthService(repo);
  });

  test('register always assigns JOB_SEEKER role and hashes password', async () => {
    const result = await service.register({
      name: 'Nimali Perera',
      email: 'nimali@example.com',
      phone: '+94771234567',
      gender: 'FEMALE',
      birthday: '1999-05-14',
      password: 'Password123',
    });

    expect(result.user.role).toBe('JOB_SEEKER');
    expect(result.user.gender).toBe('FEMALE');
    expect(result.user.birthday).toBe('1999-05-14');
    expect(result.accessToken).toBeTruthy();
    expect(result.isNewUser).toBe(true);

    const loginResult = await service.login({
      email: 'nimali@example.com',
      password: 'Password123',
    });
    expect(loginResult.user.email).toBe('nimali@example.com');
  });

  test('googleLogin creates JOB_SEEKER on first login and reuses saved account after logout', async () => {
    const first = await service.googleLogin({
      email: 'kasun@gmail.com',
      name: 'Kasun Silva',
      googleId: 'google-123',
    });

    expect(first.isNewUser).toBe(true);
    expect(first.user.role).toBe('JOB_SEEKER');
    expect(first.user.authProvider).toBe('GOOGLE');

    await service.logout(first.user.id);

    const second = await service.googleLogin({
      email: 'kasun@gmail.com',
      name: 'Kasun Silva',
      googleId: 'google-123',
    });

    expect(second.isNewUser).toBe(false);
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.role).toBe('JOB_SEEKER');
  });
});
