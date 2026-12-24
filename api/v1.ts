import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { loadEnv } from '../server/src/config/env.js';
import { createDatabaseClient } from '../server/src/db/database.js';
import { runMigrationsAndSeed } from '../server/src/db/migrations.js';
import { createApp } from '../server/src/app.js';

export const config = {
  maxDuration: 30,
  api: {
    // Keep raw stream intact so Express's express.json({ limit: '15mb' }) handles parsing cleanly
    bodyParser: false,
  },
};

let cachedAppPromise: Promise<Express> | null = null;

async function getServerlessApp(): Promise<Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      const cfg = loadEnv();
      const db = createDatabaseClient(cfg.DATABASE_URL);
      await runMigrationsAndSeed(db, cfg);
      return createApp(db, cfg);
    })().catch((err) => {
      // Clear cache on startup failure so subsequent requests retry cleanly after env fix
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

/**
 * Restores the original `/api/v1/...` path when Vercel routes `/api/v1/(.*)` -> `/api/v1?__kubo_path=$1`.
 */
export function normalizeVercelApiUrl(rawUrl: string | undefined): string {
  const input = rawUrl || '/api/v1/health';
  const parsed = new URL(input, 'http://localhost');
  const subPath = parsed.searchParams.get('__kubo_path');
  if (subPath !== null) {
    parsed.searchParams.delete('__kubo_path');
    const cleanSub = subPath.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    return `/api/v1/${cleanSub}${qs ? `?${qs}` : ''}`;
  }
  if (!parsed.pathname.startsWith('/api/v1')) {
    const qs = parsed.searchParams.toString();
    return `/api/v1${parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`}${qs ? `?${qs}` : ''}`;
  }
  return input;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  // On Vercel Serverless, local SQLite files are ephemeral — require a PostgreSQL DATABASE_URL
  if (process.env.VERCEL && !/^postgres(ql)?:\/\//i.test(process.env.DATABASE_URL ?? '')) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(
      JSON.stringify({
        status: 'error',
        message:
          'Chưa cấu hình biến môi trường DATABASE_URL (PostgreSQL như Supabase hoặc Neon) trên Vercel → Project Settings → Environment Variables.',
        data: {
          requiredEnv: ['DATABASE_URL', 'JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'ADMIN_PASSWORD'],
        },
      })
    );
    return;
  }

  try {
    req.url = normalizeVercelApiUrl(req.url);
    const app = await getServerlessApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      res.once('error', reject);
      app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
    });
  } catch (err) {
    console.error('[Kubo Vercel /api/v1 Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          status: 'error',
          message:
            err instanceof Error
              ? `Lỗi khởi chạy Kubo Backend: ${err.message}`
              : 'Lỗi nội bộ máy chủ Kubo Backend.',
          data: null,
        })
      );
    }
  }
}
