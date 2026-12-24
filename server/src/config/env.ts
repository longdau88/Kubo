import 'dotenv/config';
import { z } from 'zod';

/**
 * Safely URL-encodes a raw '#' inside a PostgreSQL password before '@'
 * (common copy-paste mistake in cloud env dashboards like Vercel).
 */
export function sanitizeDatabaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!/^postgres(ql)?:\/\//i.test(trimmed)) return trimmed;
  const schemeEnd = trimmed.indexOf('://') + 3;
  const atIdx = trimmed.lastIndexOf('@');
  if (atIdx <= schemeEnd) return trimmed;
  const userInfo = trimmed.slice(schemeEnd, atIdx);
  if (!userInfo.includes('#')) return trimmed;
  const encodedUserInfo = userInfo.replace(/#/g, '%23');
  return trimmed.slice(0, schemeEnd) + encodedUserInfo + trimmed.slice(atIdx);
}

const nonEmptyTrimmed = (fallback: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim().length > 0 ? v.trim() : fallback),
    z.string().min(1)
  );

const envSchema = z.object({
  NODE_ENV: nonEmptyTrimmed('development'),
  PORT: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? 4000 : v ?? 4000),
    z.coerce.number().int().min(1).max(65535)
  ),
  DATABASE_URL: z.preprocess(
    (v) =>
      typeof v === 'string' && v.trim().length > 0
        ? sanitizeDatabaseUrl(v)
        : 'file:./data/kubo.db',
    z.string().min(1)
  ),
  JWT_ACCESS_SECRET: nonEmptyTrimmed('kubo-dev-access-secret-change-in-production-32chars'),
  JWT_REFRESH_SECRET: nonEmptyTrimmed('kubo-dev-refresh-secret-change-in-production-32chars'),
  JWT_ACCESS_EXPIRES_IN: nonEmptyTrimmed('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? 7 : v ?? 7),
    z.coerce.number().int().min(1).max(90)
  ),
  CORS_ORIGIN: nonEmptyTrimmed('http://localhost:5173,http://127.0.0.1:5173'),
  DEFAULT_ORG_NAME: nonEmptyTrimmed('Công ty CP ĐT CN & TM Toàn Cầu'),
  DEFAULT_ORG_CODE: nonEmptyTrimmed('TOANCAU'),
  ADMIN_EMAIL: nonEmptyTrimmed('admin@kubo.vn'),
  ADMIN_PASSWORD: nonEmptyTrimmed('KuboAdmin@2026'),
  ADMIN_NAME: nonEmptyTrimmed('Quản trị viên Hệ thống'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  return envSchema.parse({ ...process.env, ...overrides });
}
