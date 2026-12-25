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
  activeShareLinks: number;
  liveOnlineUsers: number;
  totalStorageBytes: number;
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
  open_comment_count: number;
  approval_status: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface AdminShareLinkRow {
  id: string;
  projectId: string;
  projectName: string;
  token: string;
  hasPin: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  createdByName: string | null;
  createdAt: string;
  openCommentCount: number;
  latestApprovalStatus: string | null;
  latestReviewerName: string | null;
}

export interface AdminLivePresenceRow {
  projectId: string;
  projectName: string;
  userId: string;
  userName: string;
  userEmail: string;
  scope: string;
  floorIndex: number;
  lockedZone: string | null;
  lastSeenAt: string;
}

export interface AdminStorageProjectRow {
  projectId: string;
  projectName: string;
  status: string;
  deletedAt: string | null;
  payloadBytes: number;
  revisionCount: number;
  revisionsBytes: number;
  drawingsBytes: number;
  progressBytes: number;
  totalBytes: number;
}

export interface OrgSettingsRecord {
  orgId: string;
  companyName: string;
  companySubtitle: string;
  taxCode: string;
  address: string;
  logoUrl: string;
  representativeName: string;
  allowSelfRegister: boolean;
  minPasswordLength: number;
  broadcastMessage: string;
  broadcastLevel: 'info' | 'warning' | 'success';
  broadcastActive: boolean;
  updatedAt: string;
}

export interface AuditLogFilter {
  limit?: number;
  action?: string;
  actorId?: string;
  from?: string;
  to?: string;
}

function toNum(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export class AdminRepository {
  constructor(private readonly db: DbClient) {}

  private get boolTrueSql(): string {
    return this.db.dialect === 'postgres' ? 'TRUE' : '1';
  }

  private lenExpr(col: string): string {
    return this.db.dialect === 'postgres'
      ? `COALESCE(OCTET_LENGTH(CAST(${col} AS TEXT)), 0)`
      : `COALESCE(LENGTH(CAST(${col} AS TEXT)), 0)`;
  }

  /**
   * High-speed parallel aggregate query (zero sequential waterfalls, zero redundant listProjects).
   */
  async getStats(orgId: string): Promise<AdminStats> {
    const nowIso = new Date().toISOString();
    const presenceCutoff = new Date(Date.now() - 45_000).toISOString();

    const [
      userRow,
      projectRows,
      drawingRow,
      progressRow,
      sessionRow,
      avgProgRow,
      shareRow,
      presenceRow,
      storageRow,
    ] = await Promise.all([
      this.db.queryOne<Record<string, unknown>>(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN is_active = ${this.boolTrueSql} THEN 1 ELSE 0 END) AS active,
                SUM(CASE WHEN system_role IN ('org_admin','super_admin') THEN 1 ELSE 0 END) AS admins
         FROM users WHERE org_id = $1`,
        [orgId]
      ),
      this.db.query<{ status: string; is_deleted: unknown; cnt: unknown }>(
        `SELECT status, CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END AS is_deleted, COUNT(*) AS cnt
         FROM projects WHERE org_id = $1
         GROUP BY status, CASE WHEN deleted_at IS NULL THEN 0 ELSE 1 END`,
        [orgId]
      ),
      this.db.queryOne<{ cnt: unknown }>(
        `SELECT COUNT(*) AS cnt FROM project_drawings d
         INNER JOIN projects p ON p.id = d.project_id WHERE p.org_id = $1 AND p.deleted_at IS NULL`,
        [orgId]
      ),
      this.db.queryOne<{ cnt: unknown }>(
        `SELECT COUNT(*) AS cnt FROM project_progress pr
         INNER JOIN projects p ON p.id = pr.project_id WHERE p.org_id = $1 AND p.deleted_at IS NULL`,
        [orgId]
      ),
      this.db.queryOne<{ cnt: unknown }>(
        `SELECT COUNT(*) AS cnt FROM refresh_tokens rt
         INNER JOIN users u ON u.id = rt.user_id
         WHERE u.org_id = $1 AND rt.revoked_at IS NULL AND rt.expires_at > $2`,
        [orgId, nowIso]
      ),
      this.db.queryOne<{ avg_pct: unknown }>(
        `SELECT AVG(latest.percent) AS avg_pct FROM (
           SELECT pr.project_id, pr.percent
           FROM project_progress pr
           INNER JOIN (
             SELECT project_id, MAX(created_at) AS max_at
             FROM project_progress GROUP BY project_id
           ) m ON m.project_id = pr.project_id AND m.max_at = pr.created_at
           INNER JOIN projects p ON p.id = pr.project_id
           WHERE p.org_id = $1 AND p.deleted_at IS NULL
         ) latest`,
        [orgId]
      ),
      this.db.queryOne<{ cnt: unknown }>(
        `SELECT COUNT(*) AS cnt FROM share_links sl
         INNER JOIN projects p ON p.id = sl.project_id
         WHERE p.org_id = $1 AND p.deleted_at IS NULL AND sl.revoked_at IS NULL
           AND (sl.expires_at IS NULL OR sl.expires_at > $2)`,
        [orgId, nowIso]
      ),
      this.db.queryOne<{ cnt: unknown }>(
        `SELECT COUNT(DISTINCT pp.user_id) AS cnt FROM project_presence pp
         INNER JOIN projects p ON p.id = pp.project_id
         WHERE p.org_id = $1 AND pp.last_seen_at >= $2`,
        [orgId, presenceCutoff]
      ),
      this.db.queryOne<{ total_bytes: unknown }>(
        `SELECT COALESCE(SUM(${this.lenExpr('p.payload')}), 0) AS total_bytes
         FROM projects p WHERE p.org_id = $1`,
        [orgId]
      ),
    ]);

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
    const avgProgress =
      avgProgRow?.avg_pct === null || avgProgRow?.avg_pct === undefined
        ? null
        : Math.round(toNum(avgProgRow.avg_pct));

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
      activeShareLinks: toNum(shareRow?.cnt),
      liveOnlineUsers: toNum(presenceRow?.cnt),
      totalStorageBytes: toNum(storageRow?.total_bytes),
    };
  }

  async listOrgAuditLogs(orgId: string, filter: AuditLogFilter = {}): Promise<OrgAuditLogRow[]> {
    const limit = Math.max(1, Math.min(300, filter.limit ?? 120));
    const conditions = ['u.org_id = $1'];
    const params: unknown[] = [orgId];

    if (filter.action && filter.action !== 'all') {
      params.push(`${filter.action}%`);
      conditions.push(`a.action LIKE $${params.length}`);
    }
    if (filter.actorId && filter.actorId !== 'all') {
      params.push(filter.actorId);
      conditions.push(`a.actor_id = $${params.length}`);
    }
    if (filter.from) {
      params.push(filter.from);
      conditions.push(`a.created_at >= $${params.length}`);
    }
    if (filter.to) {
      params.push(`${filter.to}T23:59:59.999Z`);
      conditions.push(`a.created_at <= $${params.length}`);
    }

    params.push(limit);
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT a.id, a.project_id, p.name AS project_name, a.actor_id,
              u.full_name AS actor_name, u.email AS actor_email,
              a.action, a.diff_meta, a.created_at
       FROM audit_logs a
       INNER JOIN users u ON u.id = a.actor_id
       LEFT JOIN projects p ON p.id = a.project_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.created_at DESC
       LIMIT $${params.length}`,
      params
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

  /**
   * Optimized pre-aggregated JOIN query (replaces 4 correlated N+1 subqueries per user).
   */
  async listRegisteredUsers(orgId: string | null): Promise<AdminUserRow[]> {
    const nowIso = new Date().toISOString();
    const whereOrg = orgId ? 'WHERE u.org_id = $2' : '';
    const params: unknown[] = orgId ? [nowIso, orgId] : [nowIso];

    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT u.id, u.org_id, o.name AS org_name, u.email, u.full_name, u.system_role, u.is_active, u.created_at,
              COALESCE(op.cnt, 0) AS owned_project_count,
              COALESCE(mp.cnt, 0) AS member_project_count,
              COALESCE(sess.active_cnt, 0) AS active_session_count,
              sess.last_login_at AS last_login_at
       FROM users u
       LEFT JOIN organizations o ON o.id = u.org_id
       LEFT JOIN (
         SELECT created_by, COUNT(*) AS cnt FROM projects WHERE deleted_at IS NULL GROUP BY created_by
       ) op ON op.created_by = u.id
       LEFT JOIN (
         SELECT pm.user_id, COUNT(*) AS cnt
         FROM project_members pm
         INNER JOIN projects p2 ON p2.id = pm.project_id
         WHERE p2.deleted_at IS NULL
         GROUP BY pm.user_id
       ) mp ON mp.user_id = u.id
       LEFT JOIN (
         SELECT user_id,
                SUM(CASE WHEN revoked_at IS NULL AND expires_at > $1 THEN 1 ELSE 0 END) AS active_cnt,
                MAX(created_at) AS last_login_at
         FROM refresh_tokens
         GROUP BY user_id
       ) sess ON sess.user_id = u.id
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

  /**
   * Optimized pre-aggregated JOIN query (replaces 4+ correlated subqueries per project).
   */
  async listProjects(orgId: string, includeDeleted: boolean): Promise<AdminProjectRow[]> {
    const delFilter = includeDeleted ? '' : 'AND p.deleted_at IS NULL';
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.id, p.code, p.name, p.client_name, p.address, p.status, p.version, p.created_by,
              u.full_name AS owner_name, u.email AS owner_email,
              COALESCE(pm_agg.cnt, 0) AS member_count,
              COALESCE(dr_agg.cnt, 0) AS drawing_count,
              COALESCE(pr_agg.cnt, 0) AS progress_count,
              pr_latest.percent AS progress_percent,
              COALESCE(cmt_agg.cnt, 0) AS open_comment_count,
              app_latest.status AS approval_status,
              p.created_at, p.updated_at, p.deleted_at
       FROM projects p
       LEFT JOIN users u ON u.id = p.created_by
       LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM project_members GROUP BY project_id) pm_agg
         ON pm_agg.project_id = p.id
       LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM project_drawings GROUP BY project_id) dr_agg
         ON dr_agg.project_id = p.id
       LEFT JOIN (SELECT project_id, COUNT(*) AS cnt, MAX(created_at) AS max_at FROM project_progress GROUP BY project_id) pr_agg
         ON pr_agg.project_id = p.id
       LEFT JOIN project_progress pr_latest
         ON pr_latest.project_id = p.id AND pr_latest.created_at = pr_agg.max_at
       LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM project_portal_comments WHERE status = 'open' GROUP BY project_id) cmt_agg
         ON cmt_agg.project_id = p.id
       LEFT JOIN (
         SELECT a1.project_id, a1.status
         FROM project_portal_approvals a1
         INNER JOIN (SELECT project_id, MAX(decided_at) AS max_at FROM project_portal_approvals GROUP BY project_id) a2
           ON a2.project_id = a1.project_id AND a2.max_at = a1.decided_at
       ) app_latest ON app_latest.project_id = p.id
       WHERE p.org_id = $1 ${delFilter}
       ORDER BY p.updated_at DESC`,
      [orgId]
    );

    const seen = new Set<string>();
    const deduped: AdminProjectRow[] = [];
    for (const r of rows) {
      const id = String(r.id);
      if (seen.has(id)) continue;
      seen.add(id);
      deduped.push({
        id,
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
        open_comment_count: toNum(r.open_comment_count),
        approval_status: (r.approval_status as string | null) ?? null,
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
        deleted_at: (r.deleted_at as string | null) ?? null,
      });
    }
    return deduped;
  }

  async listOrgShareLinks(orgId: string): Promise<AdminShareLinkRow[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT sl.id, sl.project_id, p.name AS project_name, sl.token, sl.pin_hash,
              sl.expires_at, sl.revoked_at, sl.created_at, u.full_name AS created_by_name,
              COALESCE(cmt.cnt, 0) AS open_comment_count,
              app.status AS latest_approval_status,
              app.reviewer_name AS latest_reviewer_name
       FROM share_links sl
       INNER JOIN projects p ON p.id = sl.project_id
       LEFT JOIN users u ON u.id = sl.created_by
       LEFT JOIN (SELECT project_id, COUNT(*) AS cnt FROM project_portal_comments WHERE status = 'open' GROUP BY project_id) cmt
         ON cmt.project_id = sl.project_id
       LEFT JOIN (
         SELECT a1.project_id, a1.status, a1.reviewer_name
         FROM project_portal_approvals a1
         INNER JOIN (SELECT project_id, MAX(decided_at) AS max_at FROM project_portal_approvals GROUP BY project_id) a2
           ON a2.project_id = a1.project_id AND a2.max_at = a1.decided_at
       ) app ON app.project_id = sl.project_id
       WHERE p.org_id = $1 AND p.deleted_at IS NULL
       ORDER BY sl.created_at DESC
       LIMIT 100`,
      [orgId]
    );
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      projectName: String(r.project_name),
      token: String(r.token),
      hasPin: Boolean(r.pin_hash),
      expiresAt: (r.expires_at as string | null) ?? null,
      revokedAt: (r.revoked_at as string | null) ?? null,
      createdByName: (r.created_by_name as string | null) ?? null,
      createdAt: String(r.created_at),
      openCommentCount: toNum(r.open_comment_count),
      latestApprovalStatus: (r.latest_approval_status as string | null) ?? null,
      latestReviewerName: (r.latest_reviewer_name as string | null) ?? null,
    }));
  }

  async revokeOrgShareLink(orgId: string, linkId: string): Promise<boolean> {
    const row = await this.db.queryOne<{ id: string }>(
      `SELECT sl.id FROM share_links sl
       INNER JOIN projects p ON p.id = sl.project_id
       WHERE sl.id = $1 AND p.org_id = $2`,
      [linkId, orgId]
    );
    if (!row) return false;
    await this.db.execute(`UPDATE share_links SET revoked_at = $1 WHERE id = $2`, [
      new Date().toISOString(),
      linkId,
    ]);
    return true;
  }

  async listOrgLivePresence(orgId: string, ttlMs = 45_000): Promise<AdminLivePresenceRow[]> {
    const cutoff = new Date(Date.now() - ttlMs).toISOString();
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT pp.project_id, p.name AS project_name, pp.user_id, pp.user_name, pp.user_email,
              pp.scope, pp.floor_index, pp.locked_zone, pp.last_seen_at
       FROM project_presence pp
       INNER JOIN projects p ON p.id = pp.project_id
       WHERE p.org_id = $1 AND pp.last_seen_at >= $2
       ORDER BY pp.last_seen_at DESC`,
      [orgId, cutoff]
    );
    return rows.map((r) => ({
      projectId: String(r.project_id),
      projectName: String(r.project_name),
      userId: String(r.user_id),
      userName: String(r.user_name),
      userEmail: String(r.user_email),
      scope: String(r.scope),
      floorIndex: toNum(r.floor_index),
      lockedZone: (r.locked_zone as string | null) ?? null,
      lastSeenAt: String(r.last_seen_at),
    }));
  }

  async getStorageBreakdown(orgId: string): Promise<AdminStorageProjectRow[]> {
    const rows = await this.db.query<Record<string, unknown>>(
      `SELECT p.id, p.name, p.status, p.deleted_at,
              ${this.lenExpr('p.payload')} AS payload_bytes,
              COALESCE(rv.cnt, 0) AS revision_count,
              COALESCE(rv.bytes, 0) AS revisions_bytes,
              COALESCE(dr.bytes, 0) AS drawings_bytes,
              COALESCE(pr.bytes, 0) AS progress_bytes
       FROM projects p
       LEFT JOIN (
         SELECT project_id, COUNT(*) AS cnt, SUM(${this.lenExpr('snapshot')}) AS bytes
         FROM project_revisions GROUP BY project_id
       ) rv ON rv.project_id = p.id
       LEFT JOIN (
         SELECT project_id, SUM(COALESCE(file_size, 0) + ${this.lenExpr('model_snapshot')}) AS bytes
         FROM project_drawings GROUP BY project_id
       ) dr ON dr.project_id = p.id
       LEFT JOIN (
         SELECT project_id, SUM(${this.lenExpr('photos')}) AS bytes
         FROM project_progress GROUP BY project_id
       ) pr ON pr.project_id = p.id
       WHERE p.org_id = $1`,
      [orgId]
    );
    return rows
      .map((r) => {
        const payloadBytes = toNum(r.payload_bytes);
        const revisionsBytes = toNum(r.revisions_bytes);
        const drawingsBytes = toNum(r.drawings_bytes);
        const progressBytes = toNum(r.progress_bytes);
        return {
          projectId: String(r.id),
          projectName: String(r.name),
          status: String(r.status),
          deletedAt: (r.deleted_at as string | null) ?? null,
          payloadBytes,
          revisionCount: toNum(r.revision_count),
          revisionsBytes,
          drawingsBytes,
          progressBytes,
          totalBytes: payloadBytes + revisionsBytes + drawingsBytes + progressBytes,
        };
      })
      .sort((a, b) => b.totalBytes - a.totalBytes);
  }

  async cleanupOrgStorage(
    orgId: string,
    opts: { purgeTrashOlderThanDays?: number; keepRevisionsPerProject?: number }
  ): Promise<{ purgedProjects: number; trimmedRevisions: number }> {
    let purgedProjects = 0;
    let trimmedRevisions = 0;

    if (opts.purgeTrashOlderThanDays !== undefined && opts.purgeTrashOlderThanDays >= 0) {
      const cutoff = new Date(
        Date.now() - opts.purgeTrashOlderThanDays * 86_400_000
      ).toISOString();
      const trashed = await this.db.query<{ id: string }>(
        `SELECT id FROM projects WHERE org_id = $1 AND deleted_at IS NOT NULL AND deleted_at <= $2`,
        [orgId, cutoff]
      );
      for (const row of trashed) {
        await this.hardDeleteProject(row.id);
        purgedProjects += 1;
      }
    }

    if (opts.keepRevisionsPerProject !== undefined && opts.keepRevisionsPerProject >= 1) {
      const projects = await this.db.query<{ id: string }>(
        `SELECT id FROM projects WHERE org_id = $1`,
        [orgId]
      );
      for (const p of projects) {
        const revs = await this.db.query<{ id: string }>(
          `SELECT id FROM project_revisions WHERE project_id = $1 ORDER BY version_number DESC`,
          [p.id]
        );
        const toDelete = revs.slice(opts.keepRevisionsPerProject);
        for (const r of toDelete) {
          await this.db.execute(`DELETE FROM project_revisions WHERE id = $1`, [r.id]);
          trimmedRevisions += 1;
        }
      }
    }

    return { purgedProjects, trimmedRevisions };
  }

  async getOrgSettings(orgId: string): Promise<OrgSettingsRecord> {
    const row = await this.db.queryOne<Record<string, unknown>>(
      `SELECT * FROM org_settings WHERE org_id = $1`,
      [orgId]
    );
    if (!row) {
      const org = await this.db.queryOne<{ name: string }>(
        `SELECT name FROM organizations WHERE id = $1`,
        [orgId]
      );
      const now = new Date().toISOString();
      return {
        orgId,
        companyName: org?.name ?? 'KUBO Studio',
        companySubtitle: 'Khảo sát 3D BIM-lite · Thiết kế ELV/MEP · Bóc tách Dự toán',
        taxCode: '',
        address: '',
        logoUrl: '',
        representativeName: '',
        allowSelfRegister: true,
        minPasswordLength: 8,
        broadcastMessage: '',
        broadcastLevel: 'info',
        broadcastActive: false,
        updatedAt: now,
      };
    }
    return {
      orgId: String(row.org_id),
      companyName: String(row.company_name ?? ''),
      companySubtitle: String(row.company_subtitle ?? ''),
      taxCode: String(row.tax_code ?? ''),
      address: String(row.address ?? ''),
      logoUrl: String(row.logo_url ?? ''),
      representativeName: String(row.representative_name ?? ''),
      allowSelfRegister: Boolean(row.allow_self_register),
      minPasswordLength: Math.max(6, toNum(row.min_password_length) || 8),
      broadcastMessage: String(row.broadcast_message ?? ''),
      broadcastLevel: (['info', 'warning', 'success'].includes(String(row.broadcast_level))
        ? String(row.broadcast_level)
        : 'info') as OrgSettingsRecord['broadcastLevel'],
      broadcastActive: Boolean(row.broadcast_active),
      updatedAt: String(row.updated_at),
    };
  }

  async upsertOrgSettings(
    orgId: string,
    patch: Partial<Omit<OrgSettingsRecord, 'orgId' | 'updatedAt'>>
  ): Promise<OrgSettingsRecord> {
    const current = await this.getOrgSettings(orgId);
    const merged: OrgSettingsRecord = {
      ...current,
      ...patch,
      orgId,
      updatedAt: new Date().toISOString(),
    };
    const existing = await this.db.queryOne<{ org_id: string }>(
      `SELECT org_id FROM org_settings WHERE org_id = $1`,
      [orgId]
    );
    if (existing) {
      await this.db.execute(
        `UPDATE org_settings
         SET company_name = $1, company_subtitle = $2, tax_code = $3, address = $4,
             logo_url = $5, representative_name = $6, allow_self_register = $7,
             min_password_length = $8, broadcast_message = $9, broadcast_level = $10,
             broadcast_active = $11, updated_at = $12
         WHERE org_id = $13`,
        [
          merged.companyName,
          merged.companySubtitle,
          merged.taxCode,
          merged.address,
          merged.logoUrl,
          merged.representativeName,
          merged.allowSelfRegister,
          merged.minPasswordLength,
          merged.broadcastMessage,
          merged.broadcastLevel,
          merged.broadcastActive,
          merged.updatedAt,
          orgId,
        ]
      );
    } else {
      await this.db.execute(
        `INSERT INTO org_settings
         (org_id, company_name, company_subtitle, tax_code, address, logo_url, representative_name,
          allow_self_register, min_password_length, broadcast_message, broadcast_level, broadcast_active, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          orgId,
          merged.companyName,
          merged.companySubtitle,
          merged.taxCode,
          merged.address,
          merged.logoUrl,
          merged.representativeName,
          merged.allowSelfRegister,
          merged.minPasswordLength,
          merged.broadcastMessage,
          merged.broadcastLevel,
          merged.broadcastActive,
          merged.updatedAt,
        ]
      );
    }
    return merged;
  }

  async transferProjectOwnership(
    projectId: string,
    newOwnerUserId: string,
    grantedBy: string
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db.execute(
      `UPDATE projects SET created_by = $1, updated_at = $2 WHERE id = $3`,
      [newOwnerUserId, now, projectId]
    );
    const existingMember = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM project_members WHERE project_id = $1 AND user_id = $2`,
      [projectId, newOwnerUserId]
    );
    if (existingMember) {
      await this.db.execute(
        `UPDATE project_members SET role = 'owner' WHERE id = $1`,
        [existingMember.id]
      );
    } else {
      await this.db.execute(
        `INSERT INTO project_members (id, project_id, user_id, role, granted_by, created_at)
         VALUES ($1, $2, $3, 'owner', $4, $5)`,
        [crypto.randomUUID(), projectId, newOwnerUserId, grantedBy, now]
      );
    }
  }

  async updateProjectStatus(projectId: string, status: string): Promise<void> {
    await this.db.execute(`UPDATE projects SET status = $1, updated_at = $2 WHERE id = $3`, [
      status,
      new Date().toISOString(),
      projectId,
    ]);
  }

  async revokeAllOrgSessions(orgId: string, exceptUserId: string): Promise<number> {
    const now = new Date().toISOString();
    return this.db.execute(
      `UPDATE refresh_tokens SET revoked_at = $1
       WHERE revoked_at IS NULL
         AND user_id IN (SELECT id FROM users WHERE org_id = $2 AND id <> $3)`,
      [now, orgId, exceptUserId]
    );
  }

  async findProjectOrg(
    projectId: string
  ): Promise<{ org_id: string; name: string; created_by: string; deleted_at: string | null } | null> {
    return this.db.queryOne<{
      org_id: string;
      name: string;
      created_by: string;
      deleted_at: string | null;
    }>(`SELECT org_id, name, created_by, deleted_at FROM projects WHERE id = $1`, [projectId]);
  }

  async hardDeleteProject(projectId: string): Promise<void> {
    for (const table of [
      'project_portal_comments',
      'project_portal_approvals',
      'project_presence',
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
