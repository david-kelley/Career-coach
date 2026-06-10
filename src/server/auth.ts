import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { eq, lt } from 'drizzle-orm';
import type { Db } from './db/index.js';
import { sessions, settings } from './db/schema.js';

const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
export const SESSION_COOKIE = 'l2l_session';

export function hashPasscode(passcode: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(passcode, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`;
}

export function verifyPasscode(passcode: string, stored: string): boolean {
  const [scheme, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64url');
  const actual = scryptSync(passcode, Buffer.from(saltB64, 'base64url'), expected.length);
  return timingSafeEqual(actual, expected);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

export function createSession(db: Db): { token: string; expiresAt: number } {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  db.insert(sessions).values({ tokenHash: hashToken(token), createdAt: now, expiresAt }).run();
  db.delete(sessions).where(lt(sessions.expiresAt, now)).run();
  return { token, expiresAt };
}

export function validateSession(db: Db, token: string | undefined): boolean {
  if (!token) return false;
  const row = db.select().from(sessions).where(eq(sessions.tokenHash, hashToken(token))).get();
  return !!row && row.expiresAt > Date.now();
}

export function destroySession(db: Db, token: string | undefined): void {
  if (!token) return;
  db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token))).run();
}

export function getSettings(db: Db) {
  return db.select().from(settings).where(eq(settings.id, 1)).get()!;
}
