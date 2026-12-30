import { z } from 'zod';
import { GENDERS } from '../users/users.types';

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(120, 'Name must be under 120 characters'),
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  phone: z
    .string()
    .trim()
    .min(7, 'Please enter a valid phone number')
    .max(20, 'Phone number is too long')
    .regex(/^[+\d\s()-]+$/, 'Phone number contains invalid characters'),
  gender: z.enum(GENDERS, {
    message: 'Please select Male or Female',
  }),
  birthday: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Birthday must be in YYYY-MM-DD format')
    .refine((val) => {
      const date = new Date(val);
      if (Number.isNaN(date.getTime())) return false;
      const now = new Date();
      return date < now && date.getFullYear() >= 1900;
    }, 'Please enter a valid past birthday'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long')
    .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
    .regex(/[a-z]/, 'Password must include at least one lowercase letter')
    .regex(/[0-9]/, 'Password must include at least one number'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const googleAuthSchema = z
  .object({
    idToken: z.string().trim().min(1).optional(),
    accessToken: z.string().trim().min(1).optional(),
    email: z.string().trim().email().toLowerCase().optional(),
    name: z.string().trim().min(1).max(120).optional(),
    googleId: z.string().trim().min(1).optional(),
    avatarUrl: z.string().trim().url().optional(),
  })
  .refine(
    (data) => Boolean(data.idToken || data.accessToken || (data.email && data.name)),
    'Google token or account details are required'
  );

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(1).optional(),
});
