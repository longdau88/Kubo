import crypto from 'node:crypto';
import type { AppEnv } from '../config/env.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/apiResponse.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  type AccessTokenPayload,
  type SystemRole,
} from '../utils/jwt.js';
import { hashPassword, sha256Hex, verifyPassword } from '../utils/password.js';
import { toPublicUser, type PublicUser, type UserRepository } from '../repositories/user.repository.js';
import type { AdminRepository } from '../repositories/admin.repository.js';

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

export class AuthService {
  constructor(
    private readonly userRepo: UserRepository,
    private readonly cfg: AppEnv,
    private readonly adminRepo?: AdminRepository
  ) {}

  private async issueSession(userRow: {
    id: string;
    org_id: string;
    email: string;
    full_name: string;
    system_role: SystemRole;
    is_active: boolean | number;
    created_at: string;
    password_hash: string;
  }): Promise<AuthSessionResult> {
    const tokenPayload: AccessTokenPayload = {
      sub: userRow.id,
      orgId: userRow.org_id,
      email: userRow.email,
      systemRole: userRow.system_role,
      fullName: userRow.full_name,
    };
    const accessToken = signAccessToken(tokenPayload, this.cfg);
    const jti = crypto.randomUUID();
    const refreshToken = signRefreshToken({ sub: userRow.id, jti }, this.cfg);
    const expiresAt = new Date(
      Date.now() + this.cfg.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    await this.userRepo.saveRefreshToken({
      id: jti,
      userId: userRow.id,
      tokenHash: sha256Hex(refreshToken),
      expiresAt,
    });

    return {
      user: toPublicUser(userRow),
      accessToken,
      refreshToken,
    };
  }

  async login(email: string, password: string): Promise<AuthSessionResult> {
    const user = await this.userRepo.findByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new UnauthorizedError('Email hoặc mật khẩu không chính xác.');
    }
    if (!user.is_active) {
      throw new ForbiddenError('Tài khoản đã bị khóa. Vui lòng liên hệ Quản trị viên.');
    }
    return this.issueSession(user);
  }

  async register(input: {
    email: string;
    password: string;
    fullName: string;
  }): Promise<AuthSessionResult> {
    const existing = await this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('Email này đã được đăng ký trong hệ thống.');
    }
    const orgId = await this.userRepo.getDefaultOrganizationId();
    if (!orgId) {
      throw new BadRequestError('Chưa khởi tạo tổ chức mặc định.');
    }
    if (this.adminRepo) {
      const settings = await this.adminRepo.getOrgSettings(orgId);
      if (!settings.allowSelfRegister) {
        throw new ForbiddenError(
          'Tổ chức hiện đang tắt chức năng tự đăng ký. Vui lòng liên hệ Quản trị viên để cấp tài khoản.'
        );
      }
      if (input.password.length < settings.minPasswordLength) {
        throw new BadRequestError(
          `Mật khẩu phải có tối thiểu ${settings.minPasswordLength} ký tự theo chính sách tổ chức.`
        );
      }
    }
    const created = await this.userRepo.create({
      orgId,
      email: input.email,
      passwordHash: hashPassword(input.password),
      fullName: input.fullName,
      systemRole: 'member',
    });
    await this.userRepo.recordAuthAudit(created.id, 'auth.register', {
      email: created.email,
      fullName: created.full_name,
    });
    return this.issueSession(created);
  }

  async refresh(rawRefreshToken: string | undefined): Promise<AuthSessionResult> {
    if (!rawRefreshToken) {
      throw new UnauthorizedError('Thiếu refresh token.');
    }
    const decoded = verifyRefreshToken(rawRefreshToken, this.cfg);
    const hash = sha256Hex(rawRefreshToken);
    const stored = await this.userRepo.findRefreshTokenByHash(hash);

    if (!stored || stored.revoked_at || new Date(stored.expires_at).getTime() <= Date.now()) {
      // Token reuse defense: only revoke all user sessions if the revoked token is replayed
      // after a 10s concurrency grace window (avoids accidental self-logout from multi-tab F5 or StrictMode double-mount)
      if (stored?.revoked_at) {
        const revokedAgoMs = Date.now() - new Date(stored.revoked_at).getTime();
        if (Number.isFinite(revokedAgoMs) && revokedAgoMs > 10_000) {
          await this.userRepo.revokeAllUserRefreshTokens(decoded.sub);
        }
      }
      throw new UnauthorizedError('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.');
    }

    const user = await this.userRepo.findById(decoded.sub);
    if (!user || !user.is_active) {
      throw new UnauthorizedError('Tài khoản không còn hoạt động.');
    }

    // Rotate refresh token
    await this.userRepo.revokeRefreshTokenByHash(hash);
    return this.issueSession(user);
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) return;
    await this.userRepo.revokeRefreshTokenByHash(sha256Hex(rawRefreshToken));
  }

  async getMe(userId: string): Promise<PublicUser> {
    const user = await this.userRepo.findById(userId);
    if (!user || !user.is_active) {
      throw new UnauthorizedError('Tài khoản không tồn tại hoặc đã bị khóa.');
    }
    return toPublicUser(user);
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.userRepo.findById(userId);
    if (!user) throw new NotFoundError('Không tìm thấy tài khoản.');
    if (!verifyPassword(currentPassword, user.password_hash)) {
      throw new BadRequestError('Mật khẩu hiện tại không đúng.');
    }
    await this.userRepo.update(userId, { passwordHash: hashPassword(newPassword) });
    await this.userRepo.revokeAllUserRefreshTokens(userId);
  }

  // --- ADMIN USER MANAGEMENT ---
  async listOrgUsers(actor: AccessTokenPayload): Promise<PublicUser[]> {
    return this.userRepo.listByOrg(actor.orgId);
  }

  async adminCreateUser(
    actor: AccessTokenPayload,
    input: { email: string; password: string; fullName: string; systemRole: SystemRole }
  ): Promise<PublicUser> {
    if (input.systemRole === 'super_admin' && actor.systemRole !== 'super_admin') {
      throw new ForbiddenError('Chỉ Super Admin mới được cấp quyền Super Admin.');
    }
    const existing = await this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new ConflictError('Email này đã tồn tại trong hệ thống.');
    }
    const created = await this.userRepo.create({
      orgId: actor.orgId,
      email: input.email,
      passwordHash: hashPassword(input.password),
      fullName: input.fullName,
      systemRole: input.systemRole,
    });
    return toPublicUser(created);
  }

  async adminUpdateUser(
    actor: AccessTokenPayload,
    targetUserId: string,
    patch: { fullName?: string; systemRole?: SystemRole; isActive?: boolean; password?: string }
  ): Promise<PublicUser> {
    const target = await this.userRepo.findById(targetUserId);
    if (!target || target.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy nhân sự trong tổ chức.');
    }
    if (target.id === actor.sub && patch.isActive === false) {
      throw new BadRequestError('Không thể tự khóa tài khoản của chính mình.');
    }
    if (patch.systemRole === 'super_admin' && actor.systemRole !== 'super_admin') {
      throw new ForbiddenError('Chỉ Super Admin mới được cấp quyền Super Admin.');
    }
    const updated = await this.userRepo.update(targetUserId, {
      fullName: patch.fullName,
      systemRole: patch.systemRole,
      isActive: patch.isActive,
      passwordHash: patch.password ? hashPassword(patch.password) : undefined,
    });
    if (patch.isActive === false || patch.password) {
      await this.userRepo.revokeAllUserRefreshTokens(targetUserId);
    }
    if (!updated) throw new NotFoundError('Không tìm thấy nhân sự.');
    return toPublicUser(updated);
  }
}
