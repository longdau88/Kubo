import crypto from 'node:crypto';
import type { AppEnv } from '../config/env.js';
import type { DbClient } from './database.js';
import { hashPassword } from '../utils/password.js';

const CURRENT_SCHEMA_REV = '2026_12_25_v4_project_visibility';

export async function runMigrationsAndSeed(db: DbClient, cfg: AppEnv): Promise<void> {
  const jsonType = db.dialect === 'postgres' ? 'JSONB' : 'TEXT';
  const boolTrue = db.dialect === 'postgres' ? 'TRUE' : '1';
  const boolFalse = db.dialect === 'postgres' ? 'FALSE' : '0';
  const boolType = db.dialect === 'postgres' ? 'BOOLEAN' : 'INTEGER';

  // Fast-path check for warm/remote DBs: skip 30+ DDL round-trips when schema is already up to date!
  try {
    const meta = await db.queryOne<{ value: string }>(
      `SELECT value FROM schema_meta WHERE key = $1`,
      ['schema_rev']
    );
    if (meta?.value === CURRENT_SCHEMA_REV) {
      return;
    }
  } catch {
    // Table does not exist yet on fresh DB -> proceed with full DDL
  }

  const ddlStatements = [
    `CREATE TABLE IF NOT EXISTS schema_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS org_settings (
      org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
      company_name TEXT NOT NULL DEFAULT '',
      company_subtitle TEXT NOT NULL DEFAULT '',
      tax_code TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      representative_name TEXT NOT NULL DEFAULT '',
      allow_self_register ${boolType} NOT NULL DEFAULT ${boolTrue},
      min_password_length INTEGER NOT NULL DEFAULT 8,
      broadcast_message TEXT NOT NULL DEFAULT '',
      broadcast_level TEXT NOT NULL DEFAULT 'info',
      broadcast_active ${boolType} NOT NULL DEFAULT ${boolFalse},
      updated_at TEXT NOT NULL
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
    `CREATE INDEX IF NOT EXISTS idx_users_org_active ON users(org_id, is_active)`,
    `CREATE TABLE IF NOT EXISTS refresh_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_refresh_user_active ON refresh_tokens(user_id, revoked_at, expires_at)`,
    `CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      org_id TEXT NOT NULL REFERENCES organizations(id),
      created_by TEXT NOT NULL REFERENCES users(id),
      code TEXT,
      name TEXT NOT NULL,
      client_name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      visibility TEXT NOT NULL DEFAULT 'private',
      version INTEGER NOT NULL DEFAULT 1,
      payload ${jsonType} NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_projects_org_del ON projects(org_id, deleted_at)`,
    `CREATE INDEX IF NOT EXISTS idx_projects_org_updated ON projects(org_id, deleted_at, updated_at)`,
    `CREATE INDEX IF NOT EXISTS idx_projects_created_by ON projects(created_by, deleted_at)`,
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
    `CREATE INDEX IF NOT EXISTS idx_pm_project ON project_members(project_id)`,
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
    `CREATE INDEX IF NOT EXISTS idx_share_revoked ON share_links(revoked_at, created_at)`,
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      project_id TEXT,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      diff_meta ${jsonType},
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_audit_proj ON audit_logs(project_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON audit_logs(actor_id, created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_audit_action_created ON audit_logs(action, created_at)`,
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

  // Execute DDL in a single round-trip batch!
  if (db.dialect === 'postgres') {
    await db.execute(ddlStatements.join(';\n') + ';');
  } else {
    await db.execute(ddlStatements.join(';\n') + ';');
  }

  // Idempotent additive column upgrades for existing databases
  try {
    await db.execute(`ALTER TABLE projects ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'`);
  } catch {
    // Column already exists
  }
  try {
    await db.execute(
      `CREATE INDEX IF NOT EXISTS idx_projects_org_visibility ON projects(org_id, deleted_at, visibility)`
    );
  } catch {
    // Index already exists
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

  const [existingAdmin, existingSettings] = await Promise.all([
    db.queryOne<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
      [cfg.ADMIN_EMAIL]
    ),
    db.queryOne<{ org_id: string }>(`SELECT org_id FROM org_settings WHERE org_id = $1`, [orgId]),
  ]);

  const seedTasks: Promise<unknown>[] = [];
  if (!existingAdmin) {
    seedTasks.push(
      db.execute(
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
      )
    );
  }

  if (!existingSettings) {
    seedTasks.push(
      db.execute(
        `INSERT INTO org_settings
         (org_id, company_name, company_subtitle, tax_code, address, logo_url, representative_name,
          allow_self_register, min_password_length, broadcast_message, broadcast_level, broadcast_active, updated_at)
         VALUES ($1, $2, $3, '', '', '', $4, $5, 8, '', 'info', $6, $7)`,
        [
          orgId,
          cfg.DEFAULT_ORG_NAME,
          'Khảo sát 3D BIM-lite · Thiết kế ELV/MEP · Bóc tách Dự toán',
          cfg.ADMIN_NAME,
          true,
          false,
          now,
        ]
      )
    );
  }

  if (seedTasks.length > 0) {
    await Promise.all(seedTasks);
  }

  // Record schema_rev so subsequent serverless cold starts skip DDL in ~15ms
  const existingMeta = await db.queryOne<{ key: string }>(
    `SELECT key FROM schema_meta WHERE key = $1`,
    ['schema_rev']
  );
  if (existingMeta) {
    await db.execute(
      `UPDATE schema_meta SET value = $1, updated_at = $2 WHERE key = $3`,
      [CURRENT_SCHEMA_REV, now, 'schema_rev']
    );
  } else {
    await db.execute(
      `INSERT INTO schema_meta (key, value, updated_at) VALUES ($1, $2, $3)`,
      ['schema_rev', CURRENT_SCHEMA_REV, now]
    );
  }
}
