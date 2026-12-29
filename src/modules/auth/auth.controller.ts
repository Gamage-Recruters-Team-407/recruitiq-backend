import { NextFunction, Request, Response } from 'express';
import { AuthenticatedRequest } from '../../middlewares/auth.middleware';
import { AuthService } from './auth.service';
import {
  googleAuthSchema,
  loginSchema,
  refreshTokenSchema,
  registerSchema,
} from './auth.validation';

const REFRESH_COOKIE_NAME = 'recruitiq_refresh_token';

function setRefreshCookie(res: Response, refreshToken: string) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export class AuthController {
  constructor(private readonly service = new AuthService()) {}

  register = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const result = await this.service.register(parsed.data);
      setRefreshCookie(res, result.refreshToken);

      return res.status(201).json({
        data: {
          user: result.user,
          accessToken: result.accessToken,
          isNewUser: result.isNewUser,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const result = await this.service.login(parsed.data);
      setRefreshCookie(res, result.refreshToken);

      return res.json({
        data: {
          user: result.user,
          accessToken: result.accessToken,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  googleLogin = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = googleAuthSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const result = await this.service.googleLogin(parsed.data);
      setRefreshCookie(res, result.refreshToken);

      return res.status(result.isNewUser ? 201 : 200).json({
        data: {
          user: result.user,
          accessToken: result.accessToken,
          isNewUser: result.isNewUser,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = refreshTokenSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return res.status(400).json({
          message: 'Validation failed',
          errors: parsed.error.flatten(),
        });
      }

      const token =
        parsed.data.refreshToken ||
        (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) ||
        '';

      const result = await this.service.refresh(token);
      setRefreshCookie(res, result.refreshToken);

      return res.json({
        data: {
          user: result.user,
          accessToken: result.accessToken,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  logout = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (req.user?.id) {
        await this.service.logout(req.user.id);
      }
      res.clearCookie(REFRESH_COOKIE_NAME);
      return res.json({ message: 'Logged out successfully' });
    } catch (err) {
      next(err);
    }
  };

  me = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await this.service.getMe(req.user!.id);
      return res.json({ data: user });
    } catch (err) {
      next(err);
    }
  };
}
