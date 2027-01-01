import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  AUTH_PROVIDERS,
  AuthProvider,
  CreateGoogleUserInput,
  CreateLocalUserInput,
  GENDERS,
  Gender,
  USER_ROLES,
  UserDTO,
  UserRole,
} from './users.types';

export interface UserDocument extends Document {
  name: string;
  email: string;
  phone?: string;
  gender?: Gender;
  birthday?: Date;
  passwordHash?: string;
  role: UserRole;
  authProvider: AuthProvider;
  googleId?: string;
  avatarUrl?: string;
  isActive: boolean;
  isEmailVerified: boolean;
  refreshTokenHash?: string;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<UserDocument>(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    phone: { type: String, trim: true, maxlength: 30 },
    gender: { type: String, enum: GENDERS },
    birthday: { type: Date },
    passwordHash: { type: String, select: false },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
      default: 'JOB_SEEKER',
      index: true,
    },
    authProvider: {
      type: String,
      required: true,
      enum: AUTH_PROVIDERS,
      default: 'LOCAL',
    },
    googleId: { type: String, unique: true, sparse: true, index: true },
    avatarUrl: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: false },
    refreshTokenHash: { type: String, select: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true }
);

export const UserModel: Model<UserDocument> =
  mongoose.models.User || mongoose.model<UserDocument>('User', UserSchema);

export function toUserDTO(user: UserDocument): UserDTO {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone,
    gender: user.gender,
    birthday: user.birthday ? user.birthday.toISOString().split('T')[0] : undefined,
    role: user.role,
    authProvider: user.authProvider,
    avatarUrl: user.avatarUrl,
    isActive: user.isActive,
    isEmailVerified: user.isEmailVerified,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : undefined,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export class UsersRepository {
  async findById(id: string): Promise<UserDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return UserModel.findById(id).exec();
  }

  async findByIdWithRefreshToken(id: string): Promise<UserDocument | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    return UserModel.findById(id).select('+refreshTokenHash').exec();
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return UserModel.findOne({ email: email.toLowerCase().trim() }).exec();
  }

  async findByEmailWithPassword(email: string): Promise<UserDocument | null> {
    return UserModel.findOne({ email: email.toLowerCase().trim() })
      .select('+passwordHash')
      .exec();
  }

  async findByGoogleIdOrEmail(googleId: string, email: string): Promise<UserDocument | null> {
    return UserModel.findOne({
      $or: [{ googleId }, { email: email.toLowerCase().trim() }],
    }).exec();
  }

  async createLocalUser(input: CreateLocalUserInput): Promise<UserDocument> {
    return UserModel.create({
      name: input.name,
      email: input.email.toLowerCase().trim(),
      phone: input.phone,
      gender: input.gender,
      birthday: input.birthday,
      passwordHash: input.passwordHash,
      role: input.role ?? 'JOB_SEEKER',
      authProvider: 'LOCAL',
      isEmailVerified: false,
      lastLoginAt: new Date(),
    });
  }

  async createGoogleUser(input: CreateGoogleUserInput): Promise<UserDocument> {
    return UserModel.create({
      name: input.name,
      email: input.email.toLowerCase().trim(),
      googleId: input.googleId,
      avatarUrl: input.avatarUrl,
      role: input.role ?? 'JOB_SEEKER',
      authProvider: 'GOOGLE',
      isEmailVerified: true,
      lastLoginAt: new Date(),
    });
  }

  async linkGoogleAndUpdateLogin(
    userId: string,
    googleId: string,
    avatarUrl?: string
  ): Promise<UserDocument | null> {
    return UserModel.findByIdAndUpdate(
      userId,
      {
        $set: {
          googleId,
          isEmailVerified: true,
          lastLoginAt: new Date(),
          ...(avatarUrl ? { avatarUrl } : {}),
        },
      },
      { new: true }
    ).exec();
  }

  async updateLastLogin(userId: string): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      $set: { lastLoginAt: new Date() },
    }).exec();
  }

  async setRefreshTokenHash(userId: string, refreshTokenHash: string | null): Promise<void> {
    await UserModel.findByIdAndUpdate(userId, {
      $set: { refreshTokenHash },
    }).exec();
  }
}
