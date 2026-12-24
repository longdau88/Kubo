import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

export type DbDialect = 'postgres' | 'sqlite';

export interface DbClient {
  readonly dialect: DbDialect;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<number>;
  close(): Promise<void>;
}

/**
 * Converts PostgreSQL-style numbered placeholders ($1, $2, ...) into SQLite positional (?)
 * while expanding repeated placeholder references cleanly in order.
 */
function convertPgSqlToSqlite(sql: string, params: unknown[]): { sql: string; params: SQLInputValue[] } {
  const expanded: SQLInputValue[] = [];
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
  private readonly db: DatabaseSync;

  constructor(databaseUrl: string) {
    let filePath = databaseUrl.replace(/^file:/i, '');
    if (filePath !== ':memory:') {
      const resolved = path.resolve(filePath);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      filePath = resolved;
    }
    this.db = new DatabaseSync(filePath);
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = this.db.prepare(q);
    return stmt.all(...p) as T[];
  }

  async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = this.db.prepare(q);
    const row = stmt.get(...p);
    return (row as T | undefined) ?? null;
  }

  async execute(sql: string, params: unknown[] = []): Promise<number> {
    if (params.length === 0 && !sql.includes('$1')) {
      this.db.exec(sql);
      return 0;
    }
    const { sql: q, params: p } = convertPgSqlToSqlite(sql, params);
    const stmt = this.db.prepare(q);
    const res = stmt.run(...p);
    return Number(res.changes ?? 0);
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

class PostgresDbClient implements DbClient {
  public readonly dialect: DbDialect = 'postgres';
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 15,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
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
