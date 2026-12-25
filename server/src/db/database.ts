import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

export type DbDialect = 'postgres' | 'sqlite';

export interface DbClient {
  readonly dialect: DbDialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<number>;
  close(): Promise<void>;
}

type SqliteInput = string | number | bigint | Uint8Array | null;

interface MinimalSqliteStmt {
  all(...params: SqliteInput[]): unknown[];
  get(...params: SqliteInput[]): unknown;
  run(...params: SqliteInput[]): { changes?: number | bigint };
}

interface MinimalSqliteDb {
  exec(sql: string): void;
  prepare(sql: string): MinimalSqliteStmt;
  close(): void;
}

/**
 * Converts PostgreSQL-style numbered placeholders ($1, $2, ...) into SQLite positional (?)
 * while expanding repeated placeholder references cleanly in order.
 */
function convertPgSqlToSqlite(sql: string, params: unknown[]): { sql: string; params: SqliteInput[] } {
  const expanded: SqliteInput[] = [];
  const converted = sql.replace(/\$(\d+)/g, (_, idxStr: string) => {
    const idx = Number(idxStr) - 1;
    const val = params[idx];
    if (val === undefined || val === null) {
      expanded.push(null);
    } else if (typeof val === 'boolean') {
      expanded.push(val ? 1 : 0);
    } else if (typeof val === 'number' || typeof val === 'string') {
      expanded.push(val);
    } else {
      expanded.push(JSON.stringify(val));
    }
    return '?';
  });
  return { sql: converted, params: expanded };
}

class SqliteDbClient implements DbClient {
  public readonly dialect: DbDialect = 'sqlite';
  private readonly filePath: string;
  private dbPromise: Promise<MinimalSqliteDb> | null = null;
  private dbInstance: MinimalSqliteDb | null = null;

  constructor(databaseUrl: string) {
    let fp = databaseUrl.replace(/^file:/i, '');
    if (fp !== ':memory:') {
      const resolved = path.resolve(fp);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fp = resolved;
    }
    this.filePath = fp;
  }

  private async getDb(): Promise<MinimalSqliteDb> {
    if (this.dbInstance) return this.dbInstance;
    if (!this.dbPromise) {
      // Lazy-load node:sqlite only when SQLite is actually selected so Cloud PostgreSQL
      // deployments on older Node serverless runtimes never fail to load node:sqlite.
      this.dbPromise = (async () => {
        const modName = 'node:sqlite';
        const sqliteMod = (await import(modName)) as {
          DatabaseSync: new (filePath: string) => MinimalSqliteDb;
        };
        const instance = new sqliteMod.DatabaseSync(this.filePath);
        instance.exec(
          'PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;'
        );
        this.dbInstance = instance;
        return instance;
      })();
    }
    return this.dbPromise;
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const db = await this.getDb();
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = db.prepare(q);
    return stmt.all(...p) as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const db = await this.getDb();
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = db.prepare(q);
    const row = stmt.get(...p);
    return (row as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<number> {
    const db = await this.getDb();
    if (params.length === 0 && !sql.includes('$1')) {
      db.exec(sql);
      return 0;
    }
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = db.prepare(q);
    const res = stmt.run(...p);
    return Number(res.changes ?? 0);
  }

  async close(): Promise<void> {
    if (this.dbInstance) {
      this.dbInstance.close();
      this.dbInstance = null;
      this.dbPromise = null;
    }
  }
}

function shouldUsePostgresSsl(connectionString: string): boolean {
  if (/sslmode=disable/i.test(connectionString)) return false;
  if (/sslmode=require|supabase\.co|supabase\.com|neon\.tech|render\.com|railway\.app/i.test(connectionString)) {
    return true;
  }
  try {
    const u = new URL(connectionString);
    const host = u.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== 'postgres';
  } catch {
    return false;
  }
}

class PostgresDbClient implements DbClient {
  public readonly dialect: DbDialect = 'postgres';
  private readonly pool: Pool;

  constructor(connectionString: string) {
    const isServerless = Boolean(process.env.VERCEL);
    const useSsl = shouldUsePostgresSsl(connectionString);
    this.pool = new Pool({
      connectionString,
      max: isServerless ? 6 : 16,
      idleTimeoutMillis: isServerless ? 10_000 : 30_000,
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      allowExitOnIdle: isServerless,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
    });
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.pool.query(sql, params);
    return res.rows as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const res = await this.pool.query(sql, params);
    return (res.rows[0] as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<number> {
    const res = await this.pool.query(sql, params);
    return res.rowCount ?? 0;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createDatabaseClient(databaseUrl: string): DbClient {
  if (/^postgres(ql)?:\/\//i.test(databaseUrl)) {
    return new PostgresDbClient(databaseUrl);
  }
  return new SqliteDbClient(databaseUrl);
}
