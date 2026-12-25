import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '../config/env.js';
import type { AuthService } from '../services/auth.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

const REFRESH_COOKIE_NAME = 'kubo_refresh_token';

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cfg: AppEnv
  ) {}

  private getRefreshCookieBaseOptions(req?: Request) {
    const forwardedProto = req?.headers['x-forwarded-proto'];
    const isHttps =
      Boolean(req?.secure) ||
      (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim() === 'https') ||
      Boolean(process.env.VERCEL);
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: isHttps,
      path: '/api/v1/auth',
    };
  }

  private setRefreshCookie(res: Response, refreshToken: string, req?: Request): void {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...this.getRefreshCookieBaseOptions(req),
      maxAge: this.cfg.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
    });
  }

  private clearRefreshCookie(res: Response, req?: Request): void {
    res.clearCookie(REFRESH_COOKIE_NAME, this.getRefreshCookieBaseOptions(req));
  }

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password } = req.body;
      const session = await this.authService.login(email, password);
      this.setRefreshCookie(res, session.refreshToken, req);
      sendSuccess(
        res,
        { user: session.user, accessToken: session.accessToken },
        'Đăng nhập thành công'
      );
    } catch (err) {
      next(err);
    }
  };

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, password, fullName } = req.body;
      const session = await this.authService.register({ email, password, fullName });
      this.setRefreshCookie(res, session.refreshToken, req);
      sendSuccess(
        res,
        { user: session.user, accessToken: session.accessToken },
        'Đăng ký tài khoản thành công',
        201
      );
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const isSilent = req.headers['x-kubo-silent-refresh'] === '1';
    try {
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      const session = await this.authService.refresh(cookieToken);
      this.setRefreshCookie(res, session.refreshToken, req);
      sendSuccess(
        res,
        { authenticated: true, user: session.user, accessToken: session.accessToken },
        'Làm mới phiên đăng nhập thành công'
      );
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (isSilent && (status === 401 || status === 403)) {
        this.clearRefreshCookie(res, req);
        sendSuccess(
          res,
          { authenticated: false, user: null, accessToken: null },
          'Chưa có phiên đăng nhập hiệu lực'
        );
        return;
      }
      next(err);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
      await this.authService.logout(cookieToken);
      this.clearRefreshCookie(res, req);
      sendSuccess(res, null, 'Đã đăng xuất');
    } catch (err) {
      next(err);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.authService.getMe(req.authUser!.sub);
      sendSuccess(res, { user }, 'Lấy thông tin tài khoản thành công');
    } catch (err) {
      next(err);
    }
  };

  changePassword = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { currentPassword, newPassword } = req.body;
      await this.authService.changePassword(req.authUser!.sub, currentPassword, newPassword);
      this.clearRefreshCookie(res, req);
      sendSuccess(res, null, 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại.');
    } catch (err) {
      next(err);
    }
  };

  listUsers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const users = await this.authService.listOrgUsers(req.authUser!);
      sendSuccess(res, { users }, 'Danh sách nhân sự công ty');
    } catch (err) {
      next(err);
    }
  };

  createUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.authService.adminCreateUser(req.authUser!, req.body);
      sendSuccess(res, { user }, 'Đã tạo tài khoản nhân sự mới', 201);
    } catch (err) {
      next(err);
    }
  };

  updateUser = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const user = await this.authService.adminUpdateUser(
        req.authUser!,
        String(req.params.userId),
        req.body
      );
      sendSuccess(res, { user }, 'Đã cập nhật thông tin nhân sự');
    } catch (err) {
      next(err);
    }
  };
}
