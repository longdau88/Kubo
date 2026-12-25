import crypto from 'node:crypto';
import type { DbClient } from '../db/database.js';
import type { ProjectRole } from '../utils/jwt.js';

export type ProjectStatus = 'draft' | 'survey' | 'design' | 'approved' | 'archived';
export type ProjectVisibility = 'private' | 'public_org';

export interface ProjectRow {
  id: string;
  org_id: string;
  created_by: string;
  code: string | null;
  name: string;
  client_name: string;
  address: string;
  status: ProjectStatus;
  visibility?: ProjectVisibility;
  version: number;
  payload: unknown;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ProjectSummaryRow extends Omit<ProjectRow, 'payload'> {
  member_role: ProjectRole | null;
  member_count?: number;
  progress_percent?: number | string | null;
}

export interface ProjectMemberRow {
  id: string;
  project_id: string;
  user_id: string;
  role: ProjectRole;
  granted_by: string | null;
  created_at: string;
  email: string;
  full_name: string;
  system_role: string;
}

export interface ProjectRevisionRow {
  id: string;
  project_id: string;
  version_number: number;
  label: string;
  snapshot: unknown;
  created_by: string;
  created_at: string;
  author_name?: string;
}

export interface ShareLinkRow {
  id: string;
  project_id: string;
  token: string;
  pin_hash: string | null;
  expires_at: string | null;
  created_by: string;
  created_at: string;
  revoked_at: string | null;
}

export interface AuditLogRow {
  id: string;
  project_id: string | null;
  actor_id: string;
  action: string;
  diff_meta: unknown;
  created_at: string;
  actor_name?: string;
  actor_email?: string;
}

function parseJsonColumn<T>(val: unknown): T {
  if (typeof val === 'string') {
    return JSON.parse(val) as T;
  }
  return val as T;
}

export class ProjectRepository {
  constructor(private readonly db: DbClient) {}

  async listForUser(opts: {
    userId: string;
    orgId: string;
    isOrgAdmin: boolean;
    includeDeleted?: boolean;
  }): Promise<ProjectSummaryRow[]> {
    const delFilter = opts.includeDeleted ? `p.deleted_at IS NOT NULL` : `p.deleted_at IS NULL`;
    if (opts.isOrgAdmin) {
      return this.db.query<ProjectSummaryRow>(
        `SELECT p.id, p.org_id, p.created_by, p.code, p.name, p.client_name, p.address,
                p.status, p.visibility, p.version, p.created_at, p.updated_at, p.deleted_at,
                pm.role AS member_role,
                (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS member_count,
                (SELECT pr.percent FROM project_progress pr WHERE pr.project_id = p.id ORDER BY pr.created_at DESC LIMIT 1) AS progress_percent
         FROM projects p
         LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
         WHERE p.org_id = $2 AND ${delFilter}
         ORDER BY p.updated_at DESC`,
        [opts.userId, opts.orgId]
      );
    }

    return this.db.query<ProjectSummaryRow>(
      `SELECT p.id, p.org_id, p.created_by, p.code, p.name, p.client_name, p.address,
              p.status, p.visibility, p.version, p.created_at, p.updated_at, p.deleted_at,
              pm.role AS member_role,
              (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS member_count,
              (SELECT pr.percent FROM project_progress pr WHERE pr.project_id = p.id ORDER BY pr.created_at DESC LIMIT 1) AS progress_percent
       FROM projects p
       LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
       WHERE p.org_id = $2 AND ${delFilter} AND (pm.user_id IS NOT NULL OR p.visibility = 'public_org')
       ORDER BY p.updated_at DESC`,
      [opts.userId, opts.orgId]
    );
  }

  async findById(id: string, includeDeleted = false): Promise<(ProjectRow & { payloadObj: Record<string, unknown> }) | null> {
    const sql = includeDeleted
      ? `SELECT * FROM projects WHERE id = $1`
      : `SELECT * FROM projects WHERE id = $1 AND deleted_at IS NULL`;
    const row = await this.db.queryOne<ProjectRow>(sql, [id]);
    if (!row) return null;
    return {
      ...row,
      payloadObj: parseJsonColumn<Record<string, unknown>>(row.payload),
    };
  }

  async create(input: {
    orgId: string;
    createdBy: string;
    code?: string;
    name: string;
    clientName: string;
    address: string;
    status: ProjectStatus;
    visibility?: ProjectVisibility;
    payload: Record<string, unknown>;
  }): Promise<ProjectRow & { payloadObj: Record<string, unknown> }> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const serialized = this.db.dialect === 'postgres' ? JSON.stringify(input.payload) : JSON.stringify(input.payload);
    const visibility: ProjectVisibility = input.visibility ?? 'private';
    await this.db.execute(
      `INSERT INTO projects (id, org_id, created_by, code, name, client_name, address, status, visibility, version, payload, created_at, updated_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11, $12, NULL)`,
      [
        id,
        input.orgId,
        input.createdBy,
        input.code ?? null,
        input.name,
        input.clientName,
        input.address,
        input.status,
        visibility,
        serialized,
        now,
        now,
      ]
    );
    await this.upsertMember({
      projectId: id,
      userId: input.createdBy,
      role: 'owner',
      grantedBy: input.createdBy,
    });
    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create project');
    return created;
  }

  async update(
    id: string,
    patch: {
      code?: string;
      name?: string;
      clientName?: string;
      address?: string;
      status?: ProjectStatus;
      payload: Record<string, unknown>;
      nextVersion: number;
    }
  ): Promise<(ProjectRow & { payloadObj: Record<string, unknown> }) | null> {
    const now = new Date().toISOString();
    const serialized = JSON.stringify(patch.payload);
    await this.db.execute(
      `UPDATE projects
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           client_name = COALESCE($3, client_name),
           address = COALESCE($4, address),
           status = COALESCE($5, status),
           payload = $6,
           version = $7,
           updated_at = $8
       WHERE id = $9 AND deleted_at IS NULL`,
      [
        patch.code ?? null,
        patch.name ?? null,
        patch.clientName ?? null,
        patch.address ?? null,
        patch.status ?? null,
        serialized,
        patch.nextVersion,
        now,
        id,
      ]
    );
    return this.findById(id);
  }

  async updateVisibility(id: string, visibility: ProjectVisibility): Promise<void> {
    await this.db.execute(
      `UPDATE projects SET visibility = $1, updated_at = $2 WHERE id = $3 AND deleted_at IS NULL`,
      [visibility, new Date().toISOString(), id]
    );
  }

  async softDelete(id: string): Promise<void> {
    await this.db.execute(`UPDATE projects SET deleted_at = $1 WHERE id = $2 AND deleted_at IS NULL`, [
      new Date().toISOString(),
      id,
    ]);
  }

  async restore(id: string): Promise<void> {
    await this.db.execute(`UPDATE projects SET deleted_at = NULL, updated_at = $1 WHERE id = $2`, [
      new Date().toISOString(),
      id,
    ]);
  }

  async getMemberRole(projectId: string, userId: string): Promise<ProjectRole | null> {
    const row = await this.db.queryOne<{ role: ProjectRole }>(
      `SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2`,
      [projectId, userId]
    );
    return row?.role ?? null;
  }

  async listMembers(projectId: string): Promise<ProjectMemberRow[]> {
    return this.db.query<ProjectMemberRow>(
      `SELECT pm.id, pm.project_id, pm.user_id, pm.role, pm.granted_by, pm.created_at,
              u.email, u.full_name, u.system_role
       FROM project_members pm
       INNER JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = $1
       ORDER BY pm.created_at ASC`,
      [projectId]
    );
  }

  async upsertMember(input: {
    projectId: string;
    userId: string;
    role: ProjectRole;
    grantedBy: string;
  }): Promise<void> {
    const existing = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM project_members WHERE project_id = $1 AND user_id = $2`,
      [input.projectId, input.userId]
    );
    if (existing) {
      await this.db.execute(
        `UPDATE project_members SET role = $1, granted_by = $2 WHERE id = $3`,
        [input.role, input.grantedBy, existing.id]
      );
    } else {
      await this.db.execute(
        `INSERT INTO project_members (id, project_id, user_id, role, granted_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          crypto.randomUUID(),
          input.projectId,
          input.userId,
          input.role,
          input.grantedBy,
          new Date().toISOString(),
        ]
      );
    }
  }

  async removeMember(projectId: string, userId: string): Promise<number> {
    return this.db.execute(
      `DELETE FROM project_members WHERE project_id = $1 AND user_id = $2`,
      [projectId, userId]
    );
  }

  async countOwners(projectId: string): Promise<number> {
    const row = await this.db.queryOne<{ cnt: number | string }>(
      `SELECT COUNT(*) AS cnt FROM project_members WHERE project_id = $1 AND role = 'owner'`,
      [projectId]
    );
    return Number(row?.cnt ?? 0);
  }

  async createRevision(input: {
    projectId: string;
    versionNumber: number;
    label: string;
    snapshot: Record<string, unknown>;
    createdBy: string;
  }): Promise<ProjectRevisionRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO project_revisions (id, project_id, version_number, label, snapshot, created_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.projectId, input.versionNumber, input.label, JSON.stringify(input.snapshot), input.createdBy, now]
    );
    const created = await this.db.queryOne<ProjectRevisionRow>(
      `SELECT * FROM project_revisions WHERE id = $1`,
      [id]
    );
    if (!created) throw new Error('Failed to create revision');
    return created;
  }

  async listRevisions(projectId: string): Promise<Array<Omit<ProjectRevisionRow, 'snapshot'>>> {
    return this.db.query<Omit<ProjectRevisionRow, 'snapshot'>>(
      `SELECT r.id, r.project_id, r.version_number, r.label, r.created_by, r.created_at,
              u.full_name AS author_name
       FROM project_revisions r
       LEFT JOIN users u ON u.id = r.created_by
       WHERE r.project_id = $1
       ORDER BY r.version_number DESC, r.created_at DESC`,
      [projectId]
    );
  }

  async findRevisionById(projectId: string, revisionId: string): Promise<(ProjectRevisionRow & { snapshotObj: Record<string, unknown> }) | null> {
    const row = await this.db.queryOne<ProjectRevisionRow>(
      `SELECT * FROM project_revisions WHERE project_id = $1 AND id = $2`,
      [projectId, revisionId]
    );
    if (!row) return null;
    return {
      ...row,
      snapshotObj: parseJsonColumn<Record<string, unknown>>(row.snapshot),
    };
  }

  async createShareLink(input: {
    projectId: string;
    token: string;
    pinHash: string | null;
    expiresAt: string | null;
    createdBy: string;
  }): Promise<ShareLinkRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO share_links (id, project_id, token, pin_hash, expires_at, created_by, created_at, revoked_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)`,
      [id, input.projectId, input.token, input.pinHash, input.expiresAt, input.createdBy, now]
    );
    const row = await this.db.queryOne<ShareLinkRow>(`SELECT * FROM share_links WHERE id = $1`, [id]);
    if (!row) throw new Error('Failed to create share link');
    return row;
  }

  async findShareLinkByToken(token: string): Promise<ShareLinkRow | null> {
    return this.db.queryOne<ShareLinkRow>(
      `SELECT * FROM share_links WHERE token = $1 AND revoked_at IS NULL`,
      [token]
    );
  }

  async listShareLinks(projectId: string): Promise<ShareLinkRow[]> {
    return this.db.query<ShareLinkRow>(
      `SELECT * FROM share_links WHERE project_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC`,
      [projectId]
    );
  }

  async revokeShareLink(projectId: string, linkId: string): Promise<void> {
    await this.db.execute(
      `UPDATE share_links SET revoked_at = $1 WHERE project_id = $2 AND id = $3`,
      [new Date().toISOString(), projectId, linkId]
    );
  }

  async recordAuditLog(input: {
    projectId: string | null;
    actorId: string;
    action: string;
    diffMeta?: Record<string, unknown>;
  }): Promise<void> {
    await this.db.execute(
      `INSERT INTO audit_logs (id, project_id, actor_id, action, diff_meta, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        input.projectId,
        input.actorId,
        input.action,
        input.diffMeta ? JSON.stringify(input.diffMeta) : null,
        new Date().toISOString(),
      ]
    );
  }

  async listAuditLogs(projectId: string, limit = 50): Promise<AuditLogRow[]> {
    const rows = await this.db.query<AuditLogRow>(
      `SELECT a.id, a.project_id, a.actor_id, a.action, a.diff_meta, a.created_at,
              u.full_name AS actor_name, u.email AS actor_email
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.project_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2`,
      [projectId, limit]
    );
    return rows.map((r) => ({
      ...r,
      diff_meta: r.diff_meta ? parseJsonColumn<Record<string, unknown>>(r.diff_meta) : null,
    }));
  }
}
