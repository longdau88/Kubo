import crypto from 'node:crypto';
import type { DbClient } from '../db/database.js';

export interface AdminStats {
  users: { total: number; active: number; locked: number; admins: number };
  projects: {
    active: number;
    trashed: number;
    byStatus: Record<string, number>;
    avgProgress: number | null;
  };
  drawings: number;
  progressUpdates: number;
  activeSessions: number;
}

export interface OrgAuditLogRow {
  id: string;
  project_id: string | null;
  project_name: string | null;
  actor_id: string;
  actor_name: string | null;
  actor_email: string | null;
  action: string;
  diff_meta: Record<string, unknown> | null;
  created_at: string;
}

export interface AdminUserRow {
  id: string;
  orgId: string;
  orgName: string;
  email: string;
  fullName: string;
  systemRole: 'super_admin' | 'org_admin' | 'member';
  isActive: boolean;
  ownedProjectCount: number;
  memberProjectCount: number;
  activeSessionCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminProjectRow {
  id: string;
  code: string | null;
  name: string;
  client_name: string;
  address: string;
  status: string;
  version: number;
  created_by: string;
  owner_name: string | null;
  owner_email: string | null;
  member_count: number;
  drawing_count: number;
  progress_count: number;
  progress_percent: number | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export class AdminRepository {
  constructor(private readonly db: DbClient) {}

  async getStats(orgId: string): Promise<AdminStats> {
    const nowIso = new Date().toISOString();
    const userRow = await this.db.queryOne<Record<string, unknown>>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN is_active = ${this.db.dialect === 'postgres' ? 'TRUE' : '1'} THEN 1 ELSE 0 END) AS active,
              SUM(CASE WHEN system_role IN ('org_admin','super_admin') THEN 1 ELSE 0 END) AS admins
       FROM users WHERE org_id = $1`,
      [orgId]
    );
    const projectRows = await this.db.query<{ status: string; is_deleted: unknown; cnt: unknown }>(
      `SELECT status, CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END AS is_deleted, COUNT(*) AS cnt
       FROM projects WHERE org_id = $1
       GROUP BY status, CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END`,
      [orgId]
    );
    const drawingRow = await this.db.queryOne<{ cnt: unknown }>(
      `SELECT COUNT(*) AS cnt FROM project_drawings d
       INNER JOIN projects p ON p.id = d.project_id WHERE p.org_id = $1 AND p.deleted_at IS NULL`,
      [orgId]
    );
    const progressRow = await this.db.queryOne<{ cnt: unknown }>(
      `SELECT COUNT(*) AS cnt FROM project_progress pr
       INNER JOIN projects p ON p.id = pr.project_id WHERE p.org_id = $1 AND p.deleted_at IS NULL`,
      [orgId]
    );
    const sessionRow = await this.db.queryOne<{ cnt: unknown }>(
      `SELECT COUNT(*) AS cnt FROM refresh_tokens rt
       INNER JOIN users u ON u.id = rt.user_id
       WHERE u.org_id = $1 AND rt.revoked_at IS NULL AND rt.expires_at > $2`,
      [orgId, nowIso]
    );
    const projectList = await this.listProjects(orgId, false);
    const withProgress = projectList.filter((p) => p.progress_percent !== null);
    const avgProgress =
      withProgress.length > 0
        ? Math.round(
            withProgress.reduce((s, p) => s + (p.progress_percent ?? 0), 0) / withProgress.length
          )
        : null;

    const byStatus: Record<string, number> = {};
    let active = 0;
    let trashed = 0;
    for (const r of projectRows) {
      const cnt = toNum(r.cnt);
      if (toNum(r.is_deleted) === 1) {
        trashed += cnt;
      } else {
        active += cnt;
        byStatus[r.status] = (byStatus[r.status] ?? 0) + cnt;
      }
    }

    const total = toNum(userRow?.total);
    const activeUsers = toNum(userRow?.active);
    return {
      users: {
        total,
        active: activeUsers,
        locked: Math.max(0, total - activeUsers),
        admins: toNum(userRow?.admins),
      },
      projects: { active, trashed, byStatus, avgProgress },
      drawings: toNum(drawingRow?.cnt),
      progressUpdates: toNum(progressRow?.cnt),
      activeSessions: toNum(sessionRow?.cnt),
    };
  }

  async listOrgAuditLogs(orgId: string, limit = 100): Promise<OrgAuditLogRow[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT a.id, a.project_id, p.name AS project_name, a.actor_id,
              u.full_name AS actor_name, u.email AS actor_email,
              a.action, a.diff_meta, a.created_at
       FROM audit_logs a
       INNER JOIN users u ON u.id = a.actor_id
       LEFT JOIN projects p ON p.id = a.project_id
       WHERE u.org_id = $1
       ORDER BY a.created_at DESC
       LIMIT $2`,
      [orgId, limit]
    );
    return rows.map((r) => ({
      id: String(r.id),
      project_id: (r.project_id as string | null) ?? null,
      project_name: (r.project_name as string | null) ?? null,
      actor_id: String(r.actor_id),
      actor_name: (r.actor_name as string | null) ?? null,
      actor_email: (r.actor_email as string | null) ?? null,
      action: String(r.action),
      diff_meta:
        typeof r.diff_meta === 'string'
          ? (() => {
              try {
                return JSON.parse(r.diff_meta as string) as Record<string, unknown>;
              } catch {
                return null;
              }
            })()
          : ((r.diff_meta as Record<string, unknown> | null) ?? null),
      created_at: String(r.created_at),
    }));
  }

  async listRegisteredUsers(orgId: string | null): Promise<AdminUserRow[]> {
    const nowIso = new Date().toISOString();
    const whereOrg = orgId ? 'WHERE u.org_id = $2' : '';
    const params: unknown[] = orgId ? [nowIso, orgId] : [nowIso];

    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT u.id, u.org_id, o.name AS org_name, u.email, u.full_name, u.system_role, u.is_active, u.created_at,
              (SELECT COUNT(*) FROM projects p WHERE p.created_by = u.id AND p.deleted_at IS NULL) AS owned_project_count,
              (SELECT COUNT(*) FROM project_members pm INNER JOIN projects p2 ON p2.id = pm.project_id WHERE pm.user_id = u.id AND p2.deleted_at IS NULL) AS member_project_count,
              (SELECT COUNT(*) FROM refresh_tokens rt WHERE rt.user_id = u.id AND rt.revoked_at IS NULL AND rt.expires_at > $1) AS active_session_count,
              (SELECT MAX(rt2.created_at) FROM refresh_tokens rt2 WHERE rt2.user_id = u.id) AS last_login_at
       FROM users u
       LEFT JOIN organizations o ON o.id = u.org_id
       ${whereOrg}
       ORDER BY u.created_at DESC`,
      params
    );

    return rows.map((r) => ({
      id: String(r.id),
      orgId: String(r.org_id),
      orgName: String(r.org_name ?? ''),
      email: String(r.email),
      fullName: String(r.full_name),
      systemRole: String(r.system_role) as AdminUserRow['systemRole'],
      isActive: Boolean(r.is_active),
      ownedProjectCount: toNum(r.owned_project_count),
      memberProjectCount: toNum(r.member_project_count),
      activeSessionCount: toNum(r.active_session_count),
      lastLoginAt: (r.last_login_at as string | null) ?? null,
      createdAt: String(r.created_at),
    }));
  }

  async listProjects(orgId: string, includeDeleted: boolean): Promise<AdminProjectRow[]> {
    const delFilter = includeDeleted ? '' : 'AND p.deleted_at IS NULL';
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.id, p.code, p.name, p.client_name, p.address, p.status, p.version, p.created_by,
              u.full_name AS owner_name, u.email AS owner_email,
              (SELECT COUNT(*) FROM project_members pm WHERE pm.project_id = p.id) AS member_count,
              (SELECT COUNT(*) FROM project_drawings d WHERE d.project_id = p.id) AS drawing_count,
              (SELECT COUNT(*) FROM project_progress pr WHERE pr.project_id = p.id) AS progress_count,
              (SELECT pr2.percent FROM project_progress pr2 WHERE pr2.project_id = p.id ORDER BY pr2.created_at DESC LIMIT 1) AS progress_percent,
              p.created_at, p.updated_at, p.deleted_at
       FROM projects p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.org_id = $1 ${delFilter}
       ORDER BY p.updated_at DESC`,
      [orgId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      code: (r.code as string | null) ?? null,
      name: String(r.name),
      client_name: String(r.client_name ?? ''),
      address: String(r.address ?? ''),
      status: String(r.status),
      version: toNum(r.version),
      created_by: String(r.created_by),
      owner_name: (r.owner_name as string | null) ?? null,
      owner_email: (r.owner_email as string | null) ?? null,
      member_count: toNum(r.member_count),
      drawing_count: toNum(r.drawing_count),
      progress_count: toNum(r.progress_count),
      progress_percent:
        r.progress_percent === null || r.progress_percent === undefined
          ? null
          : toNum(r.progress_percent),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
      deleted_at: (r.deleted_at as string | null) ?? null,
    }));
  }

  async findProjectOrg(projectId: string): Promise<{ org_id: string; name: string; deleted_at: string | null } | null> {
    return this.db.queryOne<{ org_id: string; name: string; deleted_at: string | null }>(
      `SELECT org_id, name, deleted_at FROM projects WHERE id = $1`,
      [projectId]
    );
  }

  async hardDeleteProject(projectId: string): Promise<void> {
    // Explicit child cleanup keeps SQLite (FK may be off) and Postgres behaviour identical
    for (const table of [
      'project_progress',
      'project_drawings',
      'share_links',
      'project_revisions',
      'project_members',
    ]) {
      await this.db.execute(`DELETE FROM ${table} WHERE project_id = $1`, [projectId]);
    }
    await this.db.execute(`DELETE FROM projects WHERE id = $1`, [projectId]);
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
}
