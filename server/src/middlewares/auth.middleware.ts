import type { NextFunction, Request, Response } from 'express';
import type { AppEnv } from '../config/env.js';
import { ForbiddenError, UnauthorizedError } from '../utils/apiResponse.js';
import { verifyAccessToken, type AccessTokenPayload, type SystemRole } from '../utils/jwt.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AccessTokenPayload;
    }
  }
}

export function createRequireAuth(cfg: AppEnv) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      next(new UnauthorizedError('Thiếu Bearer token xác thực.'));
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new UnauthorizedError('Access token rỗng.'));
      return;
    }
    try {
      req.authUser = verifyAccessToken(token, cfg);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireSystemRole(allowedRoles: SystemRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.authUser.systemRole)) {
      next(new ForbiddenError('Chỉ Quản trị viên hệ thống mới có quyền thực hiện thao tác này.'));
      return;
    }
    next();
  };
}
