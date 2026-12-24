import crypto from 'node:crypto';
import type { DbClient } from '../db/database.js';
import type { SystemRole } from '../utils/jwt.js';

export interface UserRow {
  id: string;
  org_id: string;
  email: string;
  password_hash: string;
  full_name: string;
  system_role: SystemRole;
  is_active: boolean | number;
  created_at: string;
}

export interface PublicUser {
  id: string;
  orgId: string;
  email: string;
  fullName: string;
  systemRole: SystemRole;
  isActive: boolean;
  createdAt: string;
}

export interface RefreshTokenRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    orgId: row.org_id,
    email: row.email,
    fullName: row.full_name,
    systemRole: row.system_role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
  };
}

export class UserRepository {
  constructor(private readonly db: DbClient) {}

  async getDefaultOrganizationId(): Promise<string | null> {
    const row = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM organizations ORDER BY created_at ASC LIMIT 1`
    );
    return row?.id ?? null;
  }

  async findByEmail(email: string): Promise<UserRow | null> {
    return this.db.queryOne<UserRow>(
      `SELECT * FROM users WHERE LOWER(email) = LOWER($1)`,
      [email.trim()]
    );
  }

  async findById(id: string): Promise<UserRow | null> {
    return this.db.queryOne<UserRow>(`SELECT * FROM users WHERE id = $1`, [id]);
  }

  async listByOrg(orgId: string): Promise<PublicUser[]> {
    const rows = await this.db.query<UserRow>(
      `SELECT * FROM users WHERE org_id = $1 ORDER BY created_at ASC`,
      [orgId]
    );
    return rows.map(toPublicUser);
  }

  async create(input: {
    orgId: string;
    email: string;
    passwordHash: string;
    fullName: string;
    systemRole: SystemRole;
  }): Promise<UserRow> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO users (id, org_id, email, password_hash, full_name, system_role, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        input.orgId,
        input.email.trim().toLowerCase(),
        input.passwordHash,
        input.fullName.trim(),
        input.systemRole,
        true,
        now,
      ]
    );
    const created = await this.findById(id);
    if (!created) throw new Error('Failed to create user');
    return created;
  }

  async update(
    userId: string,
    patch: {
      fullName?: string;
      systemRole?: SystemRole;
      isActive?: boolean;
      passwordHash?: string;
    }
  ): Promise<UserRow | null> {
    const fields: string[] = [];
    const params: unknown[] = [];
    let idx = 1;

    if (patch.fullName !== undefined) {
      fields.push(`full_name = $${idx++}`);
      params.push(patch.fullName.trim());
    }
    if (patch.systemRole !== undefined) {
      fields.push(`system_role = $${idx++}`);
      params.push(patch.systemRole);
    }
    if (patch.isActive !== undefined) {
      fields.push(`is_active = $${idx++}`);
      params.push(patch.isActive);
    }
    if (patch.passwordHash !== undefined) {
      fields.push(`password_hash = $${idx++}`);
      params.push(patch.passwordHash);
    }
    if (fields.length === 0) return this.findById(userId);

    params.push(userId);
    await this.db.execute(
      `UPDATE users SET ${fields.join(', ')} WHERE id = $${idx}`,
      params
    );
    return this.findById(userId);
  }

  async saveRefreshToken(input: {
    id: string;
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<void> {
    await this.db.execute(
      `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked_at, created_at)
       VALUES ($1, $2, $3, $4, NULL, $5)`,
      [input.id, input.userId, input.tokenHash, input.expiresAt, new Date().toISOString()]
    );
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<RefreshTokenRow | null> {
    return this.db.queryOne<RefreshTokenRow>(
      `SELECT * FROM refresh_tokens WHERE token_hash = $1`,
      [tokenHash]
    );
  }

  async revokeRefreshTokenByHash(tokenHash: string): Promise<void> {
    await this.db.execute(
      `UPDATE refresh_tokens SET revoked_at = $1 WHERE token_hash = $2 AND revoked_at IS NULL`,
      [new Date().toISOString(), tokenHash]
    );
  }

  async revokeAllUserRefreshTokens(userId: string): Promise<void> {
    await this.db.execute(
      `UPDATE refresh_tokens SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
      [new Date().toISOString(), userId]
    );
  }

  async recordAuthAudit(actorId: string, action: string, diffMeta?: Record<string, unknown>): Promise<void> {
    await this.db.execute(
      `INSERT INTO audit_logs (id, project_id, actor_id, action, diff_meta, created_at)
       VALUES ($1, NULL, $2, $3, $4, $5)`,
      [
        crypto.randomUUID(),
        actorId,
        action,
        diffMeta ? JSON.stringify(diffMeta) : null,
        new Date().toISOString(),
      ]
    );
  }
}
