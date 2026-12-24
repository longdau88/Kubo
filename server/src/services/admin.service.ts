import { BadRequestError, NotFoundError } from '../utils/apiResponse.js';
import type { AccessTokenPayload } from '../utils/jwt.js';
import type {
  AdminProjectRow,
  AdminRepository,
  AdminStats,
  AdminUserRow,
  OrgAuditLogRow,
} from '../repositories/admin.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';

export class AdminService {
  constructor(
    private readonly adminRepo: AdminRepository,
    private readonly userRepo: UserRepository
  ) {}

  async getDashboardStats(actor: AccessTokenPayload): Promise<AdminStats> {
    return this.adminRepo.getStats(actor.orgId);
  }

  async listRegisteredUsers(actor: AccessTokenPayload): Promise<AdminUserRow[]> {
    // Super Admin sees every registered account across all organizations; Org Admin sees all accounts in their org
    const scopeOrgId = actor.systemRole === 'super_admin' ? null : actor.orgId;
    return this.adminRepo.listRegisteredUsers(scopeOrgId);
  }

  async listOrgProjects(
    actor: AccessTokenPayload,
    includeDeleted = true
  ): Promise<AdminProjectRow[]> {
    return this.adminRepo.listProjects(actor.orgId, includeDeleted);
  }

  async listOrgAuditLogs(actor: AccessTokenPayload, limit = 100): Promise<OrgAuditLogRow[]> {
    return this.adminRepo.listOrgAuditLogs(actor.orgId, Math.max(1, Math.min(200, limit)));
  }

  async revokeUserSessions(actor: AccessTokenPayload, targetUserId: string): Promise<void> {
    const target = await this.userRepo.findById(targetUserId);
    if (!target || target.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy tài khoản nhân sự trong tổ chức.');
    }
    await this.userRepo.revokeAllUserRefreshTokens(target.id);
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.revoke_sessions',
      diffMeta: { targetUserId: target.id, targetEmail: target.email },
    });
  }

  async permanentlyDeleteProject(actor: AccessTokenPayload, projectId: string): Promise<void> {
    const proj = await this.adminRepo.findProjectOrg(projectId);
    if (!proj || proj.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy dự án trong tổ chức.');
    }
    if (!proj.deleted_at) {
      throw new BadRequestError('Chỉ được xóa vĩnh viễn dự án đã chuyển vào thùng rác.');
    }
    await this.adminRepo.hardDeleteProject(projectId);
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.project_purge',
      diffMeta: { projectId, name: proj.name },
    });
  }
}
