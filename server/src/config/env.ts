import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  DATABASE_URL: z.string().min(1).default('file:./data/kubo.db'),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default('kubo-dev-access-secret-change-in-production-32chars'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default('kubo-dev-refresh-secret-change-in-production-32chars'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),
  DEFAULT_ORG_NAME: z.string().default('Công ty CP ĐT CN & TM Toàn Cầu'),
  DEFAULT_ORG_CODE: z.string().default('TOANCAU'),
  ADMIN_EMAIL: z.string().email().default('admin@kubo.vn'),
  ADMIN_PASSWORD: z.string().min(6).default('KuboAdmin@2026'),
  ADMIN_NAME: z.string().default('Quản trị viên Hệ thống'),
});

export type AppEnv = z.infer<typeof envSchema>;

export function loadEnv(overrides?: Partial<Record<string, string>>): AppEnv {
  return envSchema.parse({ ...process.env, ...overrides });
}

export const env = loadEnv();
