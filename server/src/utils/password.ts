import crypto from 'node:crypto';

const KEY_LEN = 64;

/**
 * Password hashing using Node's native scrypt with per-password random 16-byte salt
 * and constant-time comparison (safe against timing attacks, zero native C++ build deps).
 */
export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, KEY_LEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  const derived = crypto.scryptSync(plain, salt, KEY_LEN);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function sha256Hex(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function randomTokenHex(bytes = 24): string {
  return crypto.randomBytes(bytes).toString('hex');
}
