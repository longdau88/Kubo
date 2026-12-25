import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../utils/apiResponse.js';
import type { AccessTokenPayload, ProjectRole } from '../utils/jwt.js';
import { hashPassword, randomTokenHex, verifyPassword } from '../utils/password.js';
import type {
  AuditLogRow,
  ProjectMemberRow,
  ProjectRepository,
  ProjectStatus,
  ProjectVisibility,
  ShareLinkRow,
} from '../repositories/project.repository.js';
import type { UserRepository } from '../repositories/user.repository.js';
import type {
  DrawingDetailRow,
  DrawingKind,
  DrawingSummaryRow,
  ProgressRow,
  ProgressWorkItem,
  TrackingRepository,
} from '../repositories/tracking.repository.js';

const DRAWING_KIND_LABELS: Record<DrawingKind, string> = {
  as_is: 'Bản vẽ hiện trạng ban đầu',
  design: 'Bản vẽ thiết kế dự kiến sau sửa chữa',
  as_built: 'Bản vẽ hoàn công / thực tế thi công',
};

export interface ProjectDTO {
  id: string;
  createdBy: string;
  code: string | null;
  name: string;
  clientName: string;
  address: string;
  status: ProjectStatus;
  visibility: ProjectVisibility;
  version: number;
  myRole: ProjectRole;
  memberCount: number;
  progressPercent: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ProjectDetailDTO extends ProjectDTO {
  payload: Record<string, unknown>;
}

const ROLE_CAN_EDIT_MODEL: ProjectRole[] = ['owner', 'editor'];
const ROLE_CAN_INSPECT_FIELD: ProjectRole[] = ['owner', 'editor', 'field_inspector'];
const ROLE_CAN_MANAGE_ACCESS: ProjectRole[] = ['owner'];

export class ProjectService {
  constructor(
    private readonly projectRepo: ProjectRepository,
    private readonly userRepo: UserRepository,
    private readonly trackingRepo?: TrackingRepository
  ) {}

  private async latestPercent(projectId: string): Promise<number | null> {
    return this.trackingRepo ? this.trackingRepo.getLatestPercent(projectId) : null;
  }

  private isAdmin(actor: AccessTokenPayload): boolean {
    return actor.systemRole === 'super_admin' || actor.systemRole === 'org_admin';
  }

  private async resolveEffectiveRole(
    projectId: string,
    actor: AccessTokenPayload,
    includeDeleted = false
  ): Promise<{ project: NonNullable<Awaited<ReturnType<ProjectRepository['findById']>>>; role: ProjectRole }> {
    const project = await this.projectRepo.findById(projectId, includeDeleted);
    if (!project || project.org_id !== actor.orgId) {
      throw new NotFoundError('Không tìm thấy dự án hoặc bạn không có quyền truy cập.');
    }

    const memberRole = await this.projectRepo.getMemberRole(projectId, actor.sub);
    if (memberRole) {
      return { project, role: memberRole };
    }

    if (this.isAdmin(actor)) {
      return { project, role: 'owner' };
    }

    if (project.visibility === 'public_org') {
      return { project, role: 'viewer' };
    }

    throw new ForbiddenError('Bạn chưa được cấp quyền truy cập dự án này.');
  }

  private assertRole(role: ProjectRole, allowed: ProjectRole[], actionDesc: string): void {
    if (!allowed.includes(role)) {
      throw new ForbiddenError(
        `Vai trò "${role}" không có quyền ${actionDesc}. Yêu cầu: ${allowed.join(' / ')}.`
      );
    }
  }

  async listProjects(actor: AccessTokenPayload, includeDeleted = false): Promise<ProjectDTO[]> {
    const rows = await this.projectRepo.listForUser({
      userId: actor.sub,
      orgId: actor.orgId,
      isOrgAdmin: this.isAdmin(actor),
      includeDeleted: includeDeleted && this.isAdmin(actor),
    });

    return rows.map((r) => ({
      id: r.id,
      createdBy: r.created_by,
      code: r.code,
      name: r.name,
      clientName: r.client_name,
      address: r.address,
      status: r.status,
      visibility: (r.visibility ?? 'private') as ProjectVisibility,
      version: Number(r.version),
      myRole: (r.member_role ?? (this.isAdmin(actor) ? 'owner' : 'viewer')) as ProjectRole,
      memberCount: Number(r.member_count ?? 1),
      progressPercent:
        r.progress_percent === null || r.progress_percent === undefined
          ? null
          : Number(r.progress_percent),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
    }));
  }

  async getProject(projectId: string, actor: AccessTokenPayload): Promise<ProjectDetailDTO> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    const members = await this.projectRepo.listMembers(project.id);
    return {
      id: project.id,
      createdBy: project.created_by,
      code: project.code,
      name: project.name,
      clientName: project.client_name,
      address: project.address,
      status: project.status,
      visibility: (project.visibility ?? 'private') as ProjectVisibility,
      version: Number(project.version),
      myRole: role,
      memberCount: members.length,
      progressPercent: await this.latestPercent(project.id),
      createdAt: project.created_at,
      updatedAt: project.updated_at,
      deletedAt: project.deleted_at,
      payload: project.payloadObj,
    };
  }

  async createProject(
    actor: AccessTokenPayload,
    input: {
      code?: string;
      name: string;
      clientName: string;
      address: string;
      status: ProjectStatus;
      visibility?: ProjectVisibility;
      payload: Record<string, unknown>;
    }
  ): Promise<ProjectDetailDTO> {
    const created = await this.projectRepo.create({
      orgId: actor.orgId,
      createdBy: actor.sub,
      code: input.code,
      name: input.name,
      clientName: input.clientName,
      address: input.address,
      status: input.status,
      visibility: input.visibility ?? 'private',
      payload: input.payload,
    });

    await this.projectRepo.recordAuditLog({
      projectId: created.id,
      actorId: actor.sub,
      action: 'project.create',
      diffMeta: { name: created.name, version: 1, visibility: created.visibility ?? 'private' },
    });

    return {
      id: created.id,
      createdBy: created.created_by,
      code: created.code,
      name: created.name,
      clientName: created.client_name,
      address: created.address,
      status: created.status,
      visibility: (created.visibility ?? 'private') as ProjectVisibility,
      version: Number(created.version),
      myRole: 'owner',
      memberCount: 1,
      progressPercent: null,
      createdAt: created.created_at,
      updatedAt: created.updated_at,
      deletedAt: created.deleted_at,
      payload: created.payloadObj,
    };
  }

  async updateProject(
    projectId: string,
    actor: AccessTokenPayload,
    input: {
      code?: string;
      name?: string;
      clientName?: string;
      address?: string;
      status?: ProjectStatus;
      expectedVersion?: number;
      payload: Record<string, unknown>;
    }
  ): Promise<ProjectDetailDTO> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_EDIT_MODEL, 'chỉnh sửa mô hình & cấu trúc dự án');

    if (input.expectedVersion !== undefined && Number(project.version) !== input.expectedVersion) {
      throw new ConflictError(
        `Dự án đã được cập nhật lên phiên bản v${project.version} bởi người khác. Hãy tải lại bản mới nhất trước khi lưu.`,
        { currentVersion: Number(project.version), expectedVersion: input.expectedVersion }
      );
    }

    const nextVersion = Number(project.version) + 1;
    const updated = await this.projectRepo.update(project.id, {
      code: input.code,
      name: input.name,
      clientName: input.clientName,
      address: input.address,
      status: input.status,
      payload: input.payload,
      nextVersion,
    });
    if (!updated) throw new NotFoundError('Không tìm thấy dự án.');

    await this.projectRepo.recordAuditLog({
      projectId: updated.id,
      actorId: actor.sub,
      action: 'project.update',
      diffMeta: { name: updated.name, version: nextVersion },
    });

    const members = await this.projectRepo.listMembers(updated.id);
    return {
      id: updated.id,
      createdBy: updated.created_by,
      code: updated.code,
      name: updated.name,
      clientName: updated.client_name,
      address: updated.address,
      status: updated.status,
      visibility: (updated.visibility ?? 'private') as ProjectVisibility,
      version: Number(updated.version),
      myRole: role,
      memberCount: members.length,
      progressPercent: await this.latestPercent(updated.id),
      createdAt: updated.created_at,
      updatedAt: updated.updated_at,
      deletedAt: updated.deleted_at,
      payload: updated.payloadObj,
    };
  }

  /**
   * Dedicated partial update endpoint for `field_inspector` (Giám sát hiện trường):
   * Permits updating ONLY field pins and B1-B14 / Table 8 / Section 10 commissioning progress
   * while strictly protecting walls, rooms, raised floors, cable trays & BOQ prices from modification!
   */
  async patchFieldInspection(
    projectId: string,
    actor: AccessTokenPayload,
    input: {
      expectedVersion?: number;
      floorId?: string;
      pins?: Array<Record<string, unknown>>;
      steps?: Array<Record<string, unknown>>;
      checks?: Array<Record<string, unknown>>;
      issues?: Array<Record<string, unknown>>;
    }
  ): Promise<ProjectDetailDTO> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_INSPECT_FIELD, 'cập nhật ghim hiện trường & biên bản nghiệm thu');

    if (input.expectedVersion !== undefined && Number(project.version) !== input.expectedVersion) {
      throw new ConflictError(
        `Dự án hiện ở phiên bản v${project.version}. Hãy tải lại trước khi lưu nghiệm thu.`,
        { currentVersion: Number(project.version) }
      );
    }

    const nextPayload = structuredClone(project.payloadObj);
    if (input.pins && Array.isArray(nextPayload.floors) && nextPayload.floors.length > 0) {
      const floors = nextPayload.floors as Array<Record<string, unknown>>;
      const targetIdx = input.floorId
        ? Math.max(0, floors.findIndex((f) => f.id === input.floorId))
        : 0;
      floors[targetIdx] = { ...floors[targetIdx], pins: input.pins };
    }

    if (input.steps || input.checks || input.issues) {
      const currElec =
        (nextPayload.electrical as Record<string, unknown> | undefined) ?? {};
      nextPayload.electrical = {
        ...currElec,
        ...(input.steps ? { steps: input.steps } : {}),
        ...(input.checks ? { checks: input.checks } : {}),
        ...(input.issues ? { issues: input.issues } : {}),
      };
    }

    const nextVersion = Number(project.version) + 1;
    const updated = await this.projectRepo.update(project.id, {
      payload: nextPayload,
      nextVersion,
    });
    if (!updated) throw new NotFoundError('Không tìm thấy dự án.');

    await this.projectRepo.recordAuditLog({
      projectId: updated.id,
      actorId: actor.sub,
      action: 'project.field_inspection',
      diffMeta: {
        version: nextVersion,
        updatedPins: Boolean(input.pins),
        updatedSteps: Boolean(input.steps),
        updatedChecks: Boolean(input.checks),
        updatedIssues: Boolean(input.issues),
      },
    });

    const members = await this.projectRepo.listMembers(updated.id);
    return {
      id: updated.id,
      createdBy: updated.created_by,
      code: updated.code,
      name: updated.name,
      clientName: updated.client_name,
      address: updated.address,
      status: updated.status,
      visibility: (updated.visibility ?? 'private') as ProjectVisibility,
      version: Number(updated.version),
      myRole: role,
      memberCount: members.length,
      progressPercent: await this.latestPercent(updated.id),
      createdAt: updated.created_at,
      updatedAt: updated.updated_at,
      deletedAt: updated.deleted_at,
      payload: updated.payloadObj,
    };
  }

  async updateVisibility(
    projectId: string,
    actor: AccessTokenPayload,
    visibility: ProjectVisibility
  ): Promise<ProjectDTO> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'thay đổi chế độ xem công khai / riêng tư');

    await this.projectRepo.updateVisibility(project.id, visibility);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'project.visibility_change',
      diffMeta: { from: project.visibility ?? 'private', to: visibility },
    });

    const members = await this.projectRepo.listMembers(project.id);
    const updated = await this.projectRepo.findById(project.id);
    const target = updated ?? project;
    return {
      id: target.id,
      createdBy: target.created_by,
      code: target.code,
      name: target.name,
      clientName: target.client_name,
      address: target.address,
      status: target.status,
      visibility,
      version: Number(target.version),
      myRole: role,
      memberCount: members.length,
      progressPercent: await this.latestPercent(target.id),
      createdAt: target.created_at,
      updatedAt: target.updated_at,
      deletedAt: target.deleted_at,
    };
  }

  async deleteProject(projectId: string, actor: AccessTokenPayload): Promise<void> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'xóa dự án');
    await this.projectRepo.softDelete(project.id);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'project.soft_delete',
      diffMeta: { name: project.name },
    });
  }

  async restoreProject(projectId: string, actor: AccessTokenPayload): Promise<void> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor, true);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'khôi phục dự án');
    await this.projectRepo.restore(project.id);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'project.restore',
      diffMeta: { name: project.name },
    });
  }

  // --- PROJECT MEMBER PERMISSIONS (RBAC) ---
  async listMembers(projectId: string, actor: AccessTokenPayload): Promise<ProjectMemberRow[]> {
    await this.resolveEffectiveRole(projectId, actor);
    return this.projectRepo.listMembers(projectId);
  }

  private assertCanModifyMember(
    project: { created_by: string },
    actor: AccessTokenPayload,
    targetUserId: string,
    currentTargetRole: ProjectRole | null
  ): void {
    if (targetUserId === project.created_by) {
      throw new ForbiddenError(
        'Không thể sửa quyền hoặc gỡ Chủ dự án. Bạn chỉ có thể thêm và phân quyền cho các thành viên khác.'
      );
    }
    if (currentTargetRole === 'owner' && actor.sub !== project.created_by) {
      throw new ForbiddenError(
        'Tài khoản Admin không thể sửa quyền hoặc gỡ Chủ dự án. Bạn chỉ có thể thêm và phân quyền cho các thành viên khác.'
      );
    }
  }

  async addOrUpdateMemberByEmail(
    projectId: string,
    actor: AccessTokenPayload,
    email: string,
    roleToGrant: ProjectRole
  ): Promise<ProjectMemberRow[]> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'phân quyền thành viên dự án');

    const targetUser = await this.userRepo.findByEmail(email);
    if (!targetUser || targetUser.org_id !== actor.orgId) {
      throw new NotFoundError(
        `Không tìm thấy tài khoản "${email}" trong công ty. Hãy tạo tài khoản nhân sự trước.`
      );
    }

    const currentTargetRole = await this.projectRepo.getMemberRole(project.id, targetUser.id);
    if (currentTargetRole) {
      this.assertCanModifyMember(project, actor, targetUser.id, currentTargetRole);
    }

    // Prevent demoting the last owner
    if (currentTargetRole === 'owner' && roleToGrant !== 'owner') {
      const owners = await this.projectRepo.countOwners(project.id);
      if (owners <= 1) {
        throw new BadRequestError('Dự án phải còn ít nhất 1 Chủ dự án (owner).');
      }
    }

    await this.projectRepo.upsertMember({
      projectId: project.id,
      userId: targetUser.id,
      role: roleToGrant,
      grantedBy: actor.sub,
    });

    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'member.upsert',
      diffMeta: { targetEmail: targetUser.email, role: roleToGrant },
    });

    return this.projectRepo.listMembers(project.id);
  }

  async updateMemberRole(
    projectId: string,
    actor: AccessTokenPayload,
    targetUserId: string,
    nextRole: ProjectRole
  ): Promise<ProjectMemberRow[]> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'thay đổi vai trò thành viên');

    const currentRole = await this.projectRepo.getMemberRole(project.id, targetUserId);
    if (!currentRole) throw new NotFoundError('Thành viên chưa thuộc dự án này.');

    this.assertCanModifyMember(project, actor, targetUserId, currentRole);

    if (currentRole === 'owner' && nextRole !== 'owner') {
      const owners = await this.projectRepo.countOwners(project.id);
      if (owners <= 1) {
        throw new BadRequestError('Không thể hạ quyền Chủ dự án cuối cùng.');
      }
    }

    await this.projectRepo.upsertMember({
      projectId: project.id,
      userId: targetUserId,
      role: nextRole,
      grantedBy: actor.sub,
    });

    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'member.role_change',
      diffMeta: { targetUserId, from: currentRole, to: nextRole },
    });

    return this.projectRepo.listMembers(project.id);
  }

  async removeMember(
    projectId: string,
    actor: AccessTokenPayload,
    targetUserId: string
  ): Promise<ProjectMemberRow[]> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'gỡ thành viên khỏi dự án');

    const currentRole = await this.projectRepo.getMemberRole(project.id, targetUserId);
    if (!currentRole) throw new NotFoundError('Thành viên không có trong dự án.');

    this.assertCanModifyMember(project, actor, targetUserId, currentRole);

    if (currentRole === 'owner') {
      const owners = await this.projectRepo.countOwners(project.id);
      if (owners <= 1) {
        throw new BadRequestError('Không thể gỡ Chủ dự án cuối cùng.');
      }
    }

    await this.projectRepo.removeMember(project.id, targetUserId);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'member.remove',
      diffMeta: { targetUserId, removedRole: currentRole },
    });
    return this.projectRepo.listMembers(project.id);
  }

  // --- REVISIONS (VERSION HISTORY) ---
  async listRevisions(projectId: string, actor: AccessTokenPayload) {
    await this.resolveEffectiveRole(projectId, actor);
    return this.projectRepo.listRevisions(projectId);
  }

  async createRevision(projectId: string, actor: AccessTokenPayload, label: string) {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_EDIT_MODEL, 'chốt phiên bản (revision)');
    const rev = await this.projectRepo.createRevision({
      projectId: project.id,
      versionNumber: Number(project.version),
      label,
      snapshot: project.payloadObj,
      createdBy: actor.sub,
    });
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'revision.create',
      diffMeta: { revisionId: rev.id, versionNumber: rev.version_number, label },
    });
    return rev;
  }

  async restoreRevision(
    projectId: string,
    actor: AccessTokenPayload,
    revisionId: string
  ): Promise<ProjectDetailDTO> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_EDIT_MODEL, 'khôi phục phiên bản cũ');

    const rev = await this.projectRepo.findRevisionById(project.id, revisionId);
    if (!rev) throw new NotFoundError('Không tìm thấy phiên bản cần khôi phục.');

    const nextVersion = Number(project.version) + 1;
    const updated = await this.projectRepo.update(project.id, {
      payload: rev.snapshotObj,
      nextVersion,
    });
    if (!updated) throw new NotFoundError('Không tìm thấy dự án.');

    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'revision.restore',
      diffMeta: { restoredRevisionId: revisionId, restoredLabel: rev.label, nextVersion },
    });

    const members = await this.projectRepo.listMembers(project.id);
    return {
      id: updated.id,
      createdBy: updated.created_by,
      code: updated.code,
      name: updated.name,
      clientName: updated.client_name,
      address: updated.address,
      status: updated.status,
      visibility: (updated.visibility ?? 'private') as ProjectVisibility,
      version: Number(updated.version),
      myRole: role,
      memberCount: members.length,
      progressPercent: await this.latestPercent(updated.id),
      createdAt: updated.created_at,
      updatedAt: updated.updated_at,
      deletedAt: updated.deleted_at,
      payload: updated.payloadObj,
    };
  }

  // --- READ-ONLY SHARE LINKS FOR CLIENTS / SUPERVISORS ---
  async createShareLink(
    projectId: string,
    actor: AccessTokenPayload,
    opts: { pin?: string; expiresInDays?: number }
  ): Promise<ShareLinkRow> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'tạo link chia sẻ chỉ xem');

    const token = randomTokenHex(16);
    const pinHash = opts.pin ? hashPassword(opts.pin) : null;
    const expiresAt = opts.expiresInDays
      ? new Date(Date.now() + opts.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

    const created = await this.projectRepo.createShareLink({
      projectId: project.id,
      token,
      pinHash,
      expiresAt,
      createdBy: actor.sub,
    });

    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'share.create',
      diffMeta: { linkId: created.id, hasPin: Boolean(pinHash), expiresAt },
    });

    return created;
  }

  async listShareLinks(projectId: string, actor: AccessTokenPayload): Promise<ShareLinkRow[]> {
    const { role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'xem danh sách link chia sẻ');
    return this.projectRepo.listShareLinks(projectId);
  }

  async revokeShareLink(projectId: string, actor: AccessTokenPayload, linkId: string): Promise<void> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_MANAGE_ACCESS, 'thu hồi link chia sẻ');
    await this.projectRepo.revokeShareLink(project.id, linkId);
  }

  async resolvePublicShare(token: string, pin?: string): Promise<{
    id: string;
    name: string;
    clientName: string;
    address: string;
    version: number;
    updatedAt: string;
    payload: Record<string, unknown>;
  }> {
    const link = await this.projectRepo.findShareLinkByToken(token);
    if (!link) {
      throw new NotFoundError('Link chia sẻ không tồn tại hoặc đã bị thu hồi.');
    }
    if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
      throw new ForbiddenError('Link chia sẻ đã hết hạn sử dụng.');
    }
    if (link.pin_hash) {
      if (!pin || !verifyPassword(pin, link.pin_hash)) {
        throw new ForbiddenError('Link chia sẻ yêu cầu mã PIN chính xác.');
      }
    }
    const project = await this.projectRepo.findById(link.project_id);
    if (!project) {
      throw new NotFoundError('Dự án đã bị xóa hoặc không còn tồn tại.');
    }
    return {
      id: project.id,
      name: project.name,
      clientName: project.client_name,
      address: project.address,
      version: Number(project.version),
      updatedAt: project.updated_at,
      payload: project.payloadObj,
    };
  }

  async listAuditLogs(projectId: string, actor: AccessTokenPayload): Promise<AuditLogRow[]> {
    await this.resolveEffectiveRole(projectId, actor);
    return this.projectRepo.listAuditLogs(projectId, 50);
  }

  // --- PROJECT DRAWINGS (Hiện trạng / Thiết kế dự kiến / Hoàn công) ---
  private requireTracking(): TrackingRepository {
    if (!this.trackingRepo) {
      throw new BadRequestError('Chưa bật mô-đun hồ sơ bản vẽ & tiến độ.');
    }
    return this.trackingRepo;
  }

  async listDrawings(
    projectId: string,
    actor: AccessTokenPayload
  ): Promise<{ drawings: DrawingSummaryRow[]; myRole: ProjectRole }> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    const drawings = await this.requireTracking().listDrawings(project.id);
    return { drawings, myRole: role };
  }

  async getDrawing(
    projectId: string,
    actor: AccessTokenPayload,
    drawingId: string
  ): Promise<DrawingDetailRow> {
    const { project } = await this.resolveEffectiveRole(projectId, actor);
    const drawing = await this.requireTracking().findDrawing(project.id, drawingId);
    if (!drawing) throw new NotFoundError('Không tìm thấy bản vẽ.');
    return drawing;
  }

  async createDrawing(
    projectId: string,
    actor: AccessTokenPayload,
    input: {
      kind: DrawingKind;
      title: string;
      description?: string;
      fileName?: string;
      mimeType?: string;
      dataUrl?: string;
      modelSnapshot?: Record<string, unknown>;
    }
  ): Promise<DrawingSummaryRow> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    if (input.kind === 'as_built') {
      this.assertRole(role, ROLE_CAN_INSPECT_FIELD, 'tải bản vẽ hoàn công / thực tế thi công');
    } else {
      this.assertRole(role, ROLE_CAN_EDIT_MODEL, `tải ${DRAWING_KIND_LABELS[input.kind].toLowerCase()}`);
    }
    if (!input.dataUrl && !input.modelSnapshot) {
      throw new BadRequestError('Cần đính kèm tệp bản vẽ (ảnh/PDF) hoặc mô hình Kubo.');
    }
    const created = await this.requireTracking().createDrawing({
      projectId: project.id,
      kind: input.kind,
      title: input.title,
      description: input.description ?? '',
      fileName: input.fileName ?? null,
      mimeType: input.dataUrl ? (input.mimeType ?? null) : null,
      dataUrl: input.dataUrl ?? null,
      modelSnapshot: input.modelSnapshot ?? null,
      createdBy: actor.sub,
    });
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'drawing.create',
      diffMeta: { drawingId: created.id, kind: input.kind, title: input.title },
    });
    return created;
  }

  async deleteDrawing(projectId: string, actor: AccessTokenPayload, drawingId: string): Promise<void> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    const repo = this.requireTracking();
    const drawing = await repo.findDrawing(project.id, drawingId);
    if (!drawing) throw new NotFoundError('Không tìm thấy bản vẽ.');
    const isCreator = drawing.created_by === actor.sub;
    if (role !== 'owner' && !(isCreator && role !== 'viewer')) {
      throw new ForbiddenError('Chỉ Chủ dự án hoặc người tải lên mới được xóa bản vẽ này.');
    }
    await repo.deleteDrawing(project.id, drawingId);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'drawing.delete',
      diffMeta: { drawingId, kind: drawing.kind, title: drawing.title },
    });
  }

  // --- CONSTRUCTION PROGRESS (Nhật ký tiến độ thi công) ---
  async listProgress(
    projectId: string,
    actor: AccessTokenPayload
  ): Promise<{ updates: ProgressRow[]; myRole: ProjectRole; progressPercent: number | null }> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    const updates = await this.requireTracking().listProgress(project.id);
    return { updates, myRole: role, progressPercent: updates[0]?.percent ?? null };
  }

  async createProgress(
    projectId: string,
    actor: AccessTokenPayload,
    input: {
      title: string;
      note?: string;
      percent: number;
      workItems?: ProgressWorkItem[];
      photos?: string[];
      drawingId?: string;
    }
  ): Promise<ProgressRow> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    this.assertRole(role, ROLE_CAN_INSPECT_FIELD, 'cập nhật tiến độ thi công');
    const repo = this.requireTracking();
    if (input.drawingId) {
      const drawing = await repo.findDrawing(project.id, input.drawingId);
      if (!drawing) throw new BadRequestError('Bản vẽ đính kèm không thuộc dự án này.');
    }
    const created = await repo.createProgress({
      projectId: project.id,
      title: input.title,
      note: input.note ?? '',
      percent: Math.max(0, Math.min(100, input.percent)),
      workItems: (input.workItems ?? []).map((w) => ({
        name: w.name,
        percent: Math.max(0, Math.min(100, Math.round(w.percent))),
      })),
      photos: input.photos ?? [],
      drawingId: input.drawingId ?? null,
      createdBy: actor.sub,
    });
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'progress.create',
      diffMeta: { progressId: created.id, percent: created.percent, title: created.title },
    });
    return created;
  }

  async deleteProgress(projectId: string, actor: AccessTokenPayload, progressId: string): Promise<void> {
    const { project, role } = await this.resolveEffectiveRole(projectId, actor);
    const repo = this.requireTracking();
    const entry = await repo.findProgress(project.id, progressId);
    if (!entry) throw new NotFoundError('Không tìm thấy bản cập nhật tiến độ.');
    if (role !== 'owner' && entry.created_by !== actor.sub) {
      throw new ForbiddenError('Chỉ Chủ dự án hoặc người cập nhật mới được xóa mục tiến độ này.');
    }
    await repo.deleteProgress(project.id, progressId);
    await this.projectRepo.recordAuditLog({
      projectId: project.id,
      actorId: actor.sub,
      action: 'progress.delete',
      diffMeta: { progressId, percent: entry.percent, title: entry.title },
    });
  }
}
