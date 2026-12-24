import jwt from 'jsonwebtoken';
import type { AppEnv } from '../config/env.js';
import { UnauthorizedError } from './apiResponse.js';

export type SystemRole = 'super_admin' | 'org_admin' | 'member';
export type ProjectRole = 'owner' | 'editor' | 'field_inspector' | 'viewer';

export interface AccessTokenPayload {
  sub: string;
  orgId: string;
  email: string;
  systemRole: SystemRole;
  fullName: string;
}

export interface RefreshTokenPayload {
  sub: string;
  jti: string;
}

export function signAccessToken(payload: AccessTokenPayload, cfg: AppEnv): string {
  return jwt.sign(payload, cfg.JWT_ACCESS_SECRET, {
    expiresIn: cfg.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
}

export function verifyAccessToken(token: string, cfg: AppEnv): AccessTokenPayload {
  try {
    return jwt.verify(token, cfg.JWT_ACCESS_SECRET) as AccessTokenPayload;
  } catch {
    throw new UnauthorizedError('Access token không hợp lệ hoặc đã hết hạn.');
  }
}

export function signRefreshToken(payload: RefreshTokenPayload, cfg: AppEnv): string {
  return jwt.sign(payload, cfg.JWT_REFRESH_SECRET, {
    expiresIn: `${cfg.JWT_REFRESH_EXPIRES_DAYS}d`,
  });
}

export function verifyRefreshToken(token: string, cfg: AppEnv): RefreshTokenPayload {
  try {
    return jwt.verify(token, cfg.JWT_REFRESH_SECRET) as RefreshTokenPayload;
  } catch {
    throw new UnauthorizedError('Refresh token không hợp lệ hoặc đã hết hạn.');
  }
}
