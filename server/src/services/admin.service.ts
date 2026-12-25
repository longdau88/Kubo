import { BadRequestError, NotFoundError } from '../utils/apiResponse.js';
import type { AccessTokenPayload } from '../utils/jwt.js';
import type {
  AdminLivePresenceRow,
  AdminProjectRow,
  AdminRepository,
  AdminShareLinkRow,
  AdminStats,
  AdminStorageProjectRow,
  AdminUserRow,
  AuditLogFilter,
  OrgAuditLogRow,
  OrgSettingsRecord,
} from '../repositories/admin.repository.js';
import type { CollaborationRepository } from '../repositories/collaboration.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import { serverCache } from '../utils/ttlCache.js';

const VALID_PROJECT_STATUSES = new Set(['draft', 'survey', 'design', 'approved', 'archived']);

export class AdminService {
  constructor(
    private readonly adminRepo: AdminRepository,
    private readonly userRepo: UserRepository,
    private readonly collabRepo?: CollaborationRepository
  ) {}

  private invalidateOrgCache(orgId: string): void {
    serverCache.invalidatePrefix(`org:${orgId}:`);
  }

  async getDashboardStats(actor: AccessTokenPayload): Promise<AdminStats> {
    return serverCache.getOrLoad(`org:${actor.orgId}:stats`, 8_000, () =>
      this.adminRepo.getStats(actor.orgId)
    );
  }

  async listRegisteredUsers(actor: AccessTokenPayload): Promise<AdminUserRow[]> {
    const scopeOrgId = actor.systemRole === 'super_admin' ? null : actor.orgId;
    return this.adminRepo.listRegisteredUsers(scopeOrgId);
  }

  async listOrgProjects(
    actor: AccessTokenPayload,
    includeDeleted = true
  ): Promise<AdminProjectRow[]> {
    return this.adminRepo.listProjects(actor.orgId, includeDeleted);
  }

  async listOrgAuditLogs(
    actor: AccessTokenPayload,
    filter: AuditLogFilter = {}
  ): Promise<OrgAuditLogRow[]> {
    return this.adminRepo.listOrgAuditLogs(actor.orgId, filter);
  }

  async listOrgShareLinks(actor: AccessTokenPayload): Promise<AdminShareLinkRow[]> {
    return this.adminRepo.listOrgShareLinks(actor.orgId);
  }

  async revokeOrgShareLink(actor: AccessTokenPayload, linkId: string): Promise<void> {
    const ok = await this.adminRepo.revokeOrgShareLink(actor.orgId, linkId);
    if (!ok) throw new NotFoundError('Không tìm thấy link chia sẻ trong tổ chức.');
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.share_revoke',
      diffMeta: { linkId },
    });
    this.invalidateOrgCache(actor.orgId);
  }

  async listOrgLivePresence(actor: AccessTokenPayload): Promise<AdminLivePresenceRow[]> {
    return this.adminRepo.listOrgLivePresence(actor.orgId);
  }

  async getStorageBreakdown(actor: AccessTokenPayload): Promise<AdminStorageProjectRow[]> {
    return this.adminRepo.getStorageBreakdown(actor.orgId);
  }

  async cleanupStorage(
    actor: AccessTokenPayload,
    opts: { purgeTrashOlderThanDays?: number; keepRevisionsPerProject?: number }
  ): Promise<{ purgedProjects: number; trimmedRevisions: number }> {
    const result = await this.adminRepo.cleanupOrgStorage(actor.orgId, opts);
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.storage_cleanup',
      diffMeta: { ...opts, ...result },
    });
    this.invalidateOrgCache(actor.orgId);
    return result;
  }

  async getOrgSettings(orgId: string): Promise<OrgSettingsRecord> {
    return serverCache.getOrLoad(`org:${orgId}:settings`, 15_000, () =>
      this.adminRepo.getOrgSettings(orgId)
    );
  }

  async updateOrgSettings(
    actor: AccessTokenPayload,
    patch: Partial<Omit<OrgSettingsRecord, 'orgId' | 'updatedAt'>>
  ): Promise<OrgSettingsRecord> {
    const updated = await this.adminRepo.upsertOrgSettings(actor.orgId, patch);
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.settings_update',
      diffMeta: {
        companyName: updated.companyName,
        allowSelfRegister: updated.allowSelfRegister,
        broadcastActive: updated.broadcastActive,
      },
    });
    this.invalidateOrgCache(actor.orgId);
    return updated;
  }

  async transferProjectOwnership(
    actor: AccessTokenPayload,
    projectId: string,
    newOwnerUserId: string
  ): Promise<void> {
    const [proj, targetUser] = await Promise.all([
      this.adminRepo.findProjectOrg(projectId),
      this.userRepo.findById(newOwnerUserId),
    ]);
    if (!proj || proj.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy dự án trong tổ chức.');
    }
    if (!targetUser || targetUser.org_id !== actor.orgId || !targetUser.is_active) {
      throw new BadRequestError('Người nhận quyền sở hữu không hợp lệ hoặc đang bị khóa.');
    }
    await this.adminRepo.transferProjectOwnership(projectId, targetUser.id, actor.sub);
    await this.adminRepo.recordAuditLog({
      projectId,
      actorId: actor.sub,
      action: 'admin.project_transfer_owner',
      diffMeta: {
        previousOwnerId: proj.created_by,
        newOwnerId: targetUser.id,
        newOwnerEmail: targetUser.email,
      },
    });
    this.invalidateOrgCache(actor.orgId);
  }

  async updateProjectStatus(
    actor: AccessTokenPayload,
    projectId: string,
    status: string
  ): Promise<void> {
    if (!VALID_PROJECT_STATUSES.has(status)) {
      throw new BadRequestError('Trạng thái dự án không hợp lệ.');
    }
    const proj = await this.adminRepo.findProjectOrg(projectId);
    if (!proj || proj.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy dự án trong tổ chức.');
    }
    await this.adminRepo.updateProjectStatus(projectId, status);
    await this.adminRepo.recordAuditLog({
      projectId,
      actorId: actor.sub,
      action: 'admin.project_status',
      diffMeta: { status, name: proj.name },
    });
    this.invalidateOrgCache(actor.orgId);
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
    this.invalidateOrgCache(actor.orgId);
  }

  async revokeAllOrgSessions(actor: AccessTokenPayload): Promise<number> {
    const count = await this.adminRepo.revokeAllOrgSessions(actor.orgId, actor.sub);
    await this.adminRepo.recordAuditLog({
      projectId: null,
      actorId: actor.sub,
      action: 'admin.revoke_all_sessions',
      diffMeta: { revokedCount: count },
    });
    this.invalidateOrgCache(actor.orgId);
    return count;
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
    this.invalidateOrgCache(actor.orgId);
  }

  /**
   * Single-roundtrip high-speed bootstrap for the entire Admin Console UI.
   * Executes all reads in parallel via Promise.all instead of 8+ HTTP round-trips!
   */
  async getAdminBootstrap(actor: AccessTokenPayload) {
    const scopeOrgId = actor.systemRole === 'super_admin' ? null : actor.orgId;
    const [stats, users, projects, shareLinks, livePresence, storage, auditLogs, settings, rawPricebook] =
      await Promise.all([
        this.getDashboardStats(actor),
        this.adminRepo.listRegisteredUsers(scopeOrgId),
        this.adminRepo.listProjects(actor.orgId, true),
        this.adminRepo.listOrgShareLinks(actor.orgId),
        this.adminRepo.listOrgLivePresence(actor.orgId),
        this.adminRepo.getStorageBreakdown(actor.orgId),
        this.adminRepo.listOrgAuditLogs(actor.orgId, { limit: 150 }),
        this.getOrgSettings(actor.orgId),
        this.collabRepo ? this.collabRepo.listOrgPricebook(actor.orgId) : Promise.resolve([]),
      ]);

    const pricebook = rawPricebook.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      targetType: r.target_type,
      targetKey: r.target_key,
      unit: r.unit,
      unitPrice: Number(r.unit_price),
      region: r.region,
      note: r.note,
      updatedAt: r.updated_at,
    }));

    return {
      stats,
      users,
      projects,
      shareLinks,
      livePresence,
      storage,
      auditLogs,
      settings,
      pricebook,
    };
  }
}
