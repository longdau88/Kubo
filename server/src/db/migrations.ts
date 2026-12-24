import crypto from 'node:crypto';
import type { AppEnv } from '../config/env.js';
import type { DbClient } from './database.js';
import { hashPassword } from '../utils/password.js';

export async function runMigrationsAndSeed(db: DbClient, cfg: AppEnv): Promise<void> {
  const jsonType = db.dialect === 'postgres' ? 'JSONB' : 'TEXT';
  const boolTrue = db.dialect === 'postgres' ? 'TRUE' : '1';
  const boolType = db.dialect === 'postgres' ? 'BOOLEAN' : 'INTEGER';

  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id),
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      system_role TEXT NOT NULL DEFAULT 'member',
      is_active ${boolType} NOT NULL DEFAULT ${boolTrue},
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_users_org ON users(org_id)`,
    `CREATE TABLE IF NOT EXISTS refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id)`,
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id),
      created_by TEXT NOT NULL REFERENCES users(id),
      code TEXT,
      name TEXT NOT NULL,
      client_name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      version INTEGER NOT NULL DEFAULT 1,
      payload ${jsonType} NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_projects_org_del ON projects(org_id, deleted_at)`,
    `CREATE TABLE IF NOT EXISTS project_members (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      granted_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL,
      UNIQUE(project_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pm_user ON project_members(user_id)`,
    `CREATE TABLE IF NOT EXISTS project_revisions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL,
      label TEXT NOT NULL,
      snapshot ${jsonType} NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_rev_proj ON project_revisions(project_id, version_number)`,
    `CREATE TABLE IF NOT EXISTS share_links (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      token TEXT NOT NULL UNIQUE,
      pin_hash TEXT,
      expires_at TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      revoked_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_share_proj ON share_links(project_id)`,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      diff_meta ${jsonType},
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_audit_proj ON audit_logs(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS project_drawings (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      file_name TEXT,
      mime_type TEXT,
      file_size INTEGER NOT NULL DEFAULT 0,
      data_url TEXT,
      model_snapshot ${jsonType},
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_drawings_proj ON project_drawings(project_id, kind, created_at)`,
    `CREATE TABLE IF NOT EXISTS project_progress (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      percent INTEGER NOT NULL DEFAULT 0,
      work_items ${jsonType},
      photos ${jsonType},
      drawing_id TEXT,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_progress_proj ON project_progress(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS org_pricebook_items (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_key TEXT NOT NULL,
      unit TEXT NOT NULL,
      unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
      region TEXT NOT NULL DEFAULT 'Toàn quốc',
      note TEXT NOT NULL DEFAULT '',
      updated_by TEXT,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_pricebook_org ON org_pricebook_items(org_id, target_type)`,
    `CREATE TABLE IF NOT EXISTS project_portal_comments (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      share_token TEXT,
      author_name TEXT NOT NULL,
      author_role TEXT NOT NULL DEFAULT 'client',
      scope TEXT NOT NULL DEFAULT 'building',
      floor_index INTEGER NOT NULL DEFAULT 0,
      position_json ${jsonType},
      text TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_portal_comments_proj ON project_portal_comments(project_id, created_at)`,
    `CREATE TABLE IF NOT EXISTS project_portal_approvals (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      share_token TEXT,
      status TEXT NOT NULL,
      reviewer_name TEXT NOT NULL,
      reviewer_org TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      decided_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_portal_approvals_proj ON project_portal_approvals(project_id, decided_at)`,
    `CREATE TABLE IF NOT EXISTS project_presence (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      user_email TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'building',
      floor_index INTEGER NOT NULL DEFAULT 0,
      locked_zone TEXT,
      last_seen_at TEXT NOT NULL,
      PRIMARY KEY (project_id, user_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_presence_proj ON project_presence(project_id, last_seen_at)`,
  ];

  for (const stmt of ddlStatements) {
    await db.execute(stmt);
  }

  // Seed default organization and admin account if database is brand new
  const existingOrg = await db.queryOne<{ id: string }>(
    `SELECT id FROM organizations WHERE code = $1`,
    [cfg.DEFAULT_ORG_CODE]
  );

  const now = new Date().toISOString();
  let orgId = existingOrg?.id;
  if (!orgId) {
    orgId = crypto.randomUUID();
    await db.execute(
      `INSERT INTO organizations (id, name, code, created_at) VALUES ($1, $2, $3, $4)`,
      [orgId, cfg.DEFAULT_ORG_NAME, cfg.DEFAULT_ORG_CODE, now]
    );
  }

  const existingAdmin = await db.queryOne<{ id: string }>(
    `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
    [cfg.ADMIN_EMAIL]
  );

  if (!existingAdmin) {
    await db.execute(
      `INSERT INTO users (id, org_id, email, password_hash, full_name, system_role, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        crypto.randomUUID(),
        orgId,
        cfg.ADMIN_EMAIL.toLowerCase(),
        hashPassword(cfg.ADMIN_PASSWORD),
        cfg.ADMIN_NAME,
        'org_admin',
        true,
        now,
      ]
    );
  }
}
