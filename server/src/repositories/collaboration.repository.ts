import crypto from 'node:crypto';
import type { DbClient } from '../db/database.js';

export interface OrgPricebookRow {
  id: string;
  org_id: string;
  code: string;
  name: string;
  target_type: string;
  target_key: string;
  unit: string;
  unit_price: number;
  region: string;
  note: string;
  updated_by: string | null;
  updated_at: string;
}

export interface PortalCommentRow {
  id: string;
  project_id: string;
  share_token: string | null;
  author_name: string;
  author_role: string;
  scope: string;
  floor_index: number;
  position_json: string | Record<string, unknown> | null;
  text: string;
  status: string;
  created_at: string;
}

export interface PortalApprovalRow {
  id: string;
  project_id: string;
  share_token: string | null;
  status: string;
  reviewer_name: string;
  reviewer_org: string;
  note: string;
  decided_at: string;
}

export interface PresenceRow {
  project_id: string;
  user_id: string;
  user_name: string;
  user_email: string;
  scope: string;
  floor_index: number;
  locked_zone: string | null;
  last_seen_at: string;
}

export class CollaborationRepository {
  constructor(private readonly db: DbClient) {}

  // --- Org Pricebook ---
  async listOrgPricebook(orgId: string): Promise<OrgPricebookRow[]> {
    return this.db.query<OrgPricebookRow>(
      `SELECT * FROM org_pricebook_items WHERE org_id = $1 ORDER BY target_type ASC, code ASC`,
      [orgId]
    );
  }

  async upsertOrgPricebookItem(input: {
    id?: string;
    orgId: string;
    code: string;
    name: string;
    targetType: string;
    targetKey: string;
    unit: string;
    unitPrice: number;
    region: string;
    note?: string;
    updatedBy: string;
  }): Promise<OrgPricebookRow> {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const existing = await this.db.queryOne<OrgPricebookRow>(
      `SELECT * FROM org_pricebook_items WHERE id = $1 AND org_id = $2`,
      [id, input.orgId]
    );
    if (existing) {
      await this.db.execute(
        `UPDATE org_pricebook_items
         SET code = $1, name = $2, target_type = $3, target_key = $4, unit = $5,
             unit_price = $6, region = $7, note = $8, updated_by = $9, updated_at = $10
         WHERE id = $11 AND org_id = $12`,
        [
          input.code,
          input.name,
          input.targetType,
          input.targetKey,
          input.unit,
          input.unitPrice,
          input.region,
          input.note ?? '',
          input.updatedBy,
          now,
          id,
          input.orgId,
        ]
      );
    } else {
      await this.db.execute(
        `INSERT INTO org_pricebook_items
         (id, org_id, code, name, target_type, target_key, unit, unit_price, region, note, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          id,
          input.orgId,
          input.code,
          input.name,
          input.targetType,
          input.targetKey,
          input.unit,
          input.unitPrice,
          input.region,
          input.note ?? '',
          input.updatedBy,
          now,
        ]
      );
    }
    return (await this.db.queryOne<OrgPricebookRow>(
      `SELECT * FROM org_pricebook_items WHERE id = $1`,
      [id]
    ))!;
  }

  async deleteOrgPricebookItem(orgId: string, id: string): Promise<boolean> {
    const existing = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM org_pricebook_items WHERE id = $1 AND org_id = $2`,
      [id, orgId]
    );
    if (!existing) return false;
    await this.db.execute(`DELETE FROM org_pricebook_items WHERE id = $1 AND org_id = $2`, [
      id,
      orgId,
    ]);
    return true;
  }

  // --- Client Portal Comments & Approvals ---
  async findValidShareProjectId(token: string): Promise<string | null> {
    const row = await this.db.queryOne<{
      project_id: string;
      expires_at: string | null;
      revoked_at: string | null;
    }>(
      `SELECT project_id, expires_at, revoked_at FROM share_links WHERE token = $1`,
      [token]
    );
    if (!row || row.revoked_at) return null;
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) return null;
    return row.project_id;
  }

  async listPortalComments(projectId: string): Promise<PortalCommentRow[]> {
    return this.db.query<PortalCommentRow>(
      `SELECT * FROM project_portal_comments WHERE project_id = $1 ORDER BY created_at DESC`,
      [projectId]
    );
  }

  async createPortalComment(input: {
    projectId: string;
    shareToken?: string | null;
    authorName: string;
    authorRole: string;
    scope: string;
    floorIndex: number;
    position?: { x: number; y: number; z: number } | null;
    text: string;
  }): Promise<PortalCommentRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const posPayload = input.position
      ? this.db.dialect === 'postgres'
        ? JSON.stringify(input.position)
        : JSON.stringify(input.position)
      : null;
    await this.db.execute(
      `INSERT INTO project_portal_comments
       (id, project_id, share_token, author_name, author_role, scope, floor_index, position_json, text, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'open', $10)`,
      [
        id,
        input.projectId,
        input.shareToken ?? null,
        input.authorName,
        input.authorRole,
        input.scope,
        input.floorIndex,
        posPayload,
        input.text,
        now,
      ]
    );
    return (await this.db.queryOne<PortalCommentRow>(
      `SELECT * FROM project_portal_comments WHERE id = $1`,
      [id]
    ))!;
  }

  async updatePortalCommentStatus(
    projectId: string,
    commentId: string,
    status: 'open' | 'resolved'
  ): Promise<boolean> {
    const existing = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM project_portal_comments WHERE id = $1 AND project_id = $2`,
      [commentId, projectId]
    );
    if (!existing) return false;
    await this.db.execute(
      `UPDATE project_portal_comments SET status = $1 WHERE id = $2 AND project_id = $3`,
      [status, commentId, projectId]
    );
    return true;
  }

  async listPortalApprovals(projectId: string): Promise<PortalApprovalRow[]> {
    return this.db.query<PortalApprovalRow>(
      `SELECT * FROM project_portal_approvals WHERE project_id = $1 ORDER BY decided_at DESC`,
      [projectId]
    );
  }

  async createPortalApproval(input: {
    projectId: string;
    shareToken?: string | null;
    status: 'approved' | 'changes_requested';
    reviewerName: string;
    reviewerOrg?: string;
    note?: string;
  }): Promise<PortalApprovalRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO project_portal_approvals
       (id, project_id, share_token, status, reviewer_name, reviewer_org, note, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        input.projectId,
        input.shareToken ?? null,
        input.status,
        input.reviewerName,
        input.reviewerOrg ?? '',
        input.note ?? '',
        now,
      ]
    );
    return (await this.db.queryOne<PortalApprovalRow>(
      `SELECT * FROM project_portal_approvals WHERE id = $1`,
      [id]
    ))!;
  }

  // --- Real-Time Presence & Soft Locking ---
  async upsertPresence(input: {
    projectId: string;
    userId: string;
    userName: string;
    userEmail: string;
    scope: string;
    floorIndex: number;
    lockedZone?: string | null;
  }): Promise<void> {
    const now = new Date().toISOString();
    const existing = await this.db.queryOne<{ project_id: string }>(
      `SELECT project_id FROM project_presence WHERE project_id = $1 AND user_id = $2`,
      [input.projectId, input.userId]
    );
    if (existing) {
      await this.db.execute(
        `UPDATE project_presence
         SET user_name = $1, user_email = $2, scope = $3, floor_index = $4, locked_zone = $5, last_seen_at = $6
         WHERE project_id = $7 AND user_id = $8`,
        [
          input.userName,
          input.userEmail,
          input.scope,
          input.floorIndex,
          input.lockedZone ?? null,
          now,
          input.projectId,
          input.userId,
        ]
      );
    } else {
      await this.db.execute(
        `INSERT INTO project_presence
         (project_id, user_id, user_name, user_email, scope, floor_index, locked_zone, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          input.projectId,
          input.userId,
          input.userName,
          input.userEmail,
          input.scope,
          input.floorIndex,
          input.lockedZone ?? null,
          now,
        ]
      );
    }
  }

  async listActivePresence(projectId: string, ttlMs = 45000): Promise<PresenceRow[]> {
    const cutoff = new Date(Date.now() - ttlMs).toISOString();
    await this.db.execute(
      `DELETE FROM project_presence WHERE project_id = $1 AND last_seen_at < $2`,
      [projectId, cutoff]
    );
    return this.db.query<PresenceRow>(
      `SELECT * FROM project_presence WHERE project_id = $1 ORDER BY last_seen_at DESC`,
      [projectId]
    );
  }

  async removePresence(projectId: string, userId: string): Promise<void> {
    await this.db.execute(
      `DELETE FROM project_presence WHERE project_id = $1 AND user_id = $2`,
      [projectId, userId]
    );
  }
}
