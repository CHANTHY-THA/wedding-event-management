import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '../db.js';

export type Role = 'couple' | 'planner' | 'staff' | 'helper';
export type LayoutMode = 'workspace' | 'sidebar';
export const LAYOUT_MODES: readonly LayoutMode[] = ['workspace', 'sidebar'];
/** 'system' follows the device's light or dark setting. */
export type ThemeMode = 'system' | 'light' | 'dark';
export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark'];

/** Who is signed in, and the wedding they are working on. */
export interface SessionUser {
  userId: number;
  email: string;
  name: string;
  weddingId: number;
  weddingName: string;
  role: Role;
  layoutMode: LayoutMode;
  themeMode: ThemeMode;
}

export const SESSION_COOKIE = 'vows_session';
export const SESSION_DAYS = 30;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Starts a session and returns the token for the cookie. Only its hash is stored. */
export async function createSession(db: Db, userId: number, weddingId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.query(
    `INSERT INTO sessions (token_hash, user_id, wedding_id, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4))`,
    [hashToken(token), userId, weddingId, SESSION_DAYS],
  );
  return token;
}

/**
 * Every API request checks the session. With the database far away (~250 ms per round trip),
 * that check alone doubled the time of each request, so a found session is remembered briefly.
 * Signing out removes it at once; other changes (a role change, a password reset run from the
 * command line) take effect within SESSION_CACHE_MS.
 */
const SESSION_CACHE_MS = 30_000;
const SESSION_CACHE_MAX = 1_000;
const sessionCache = new Map<string, { user: SessionUser; until: number }>();

export async function findSession(db: Db, token: string): Promise<SessionUser | null> {
  const key = hashToken(token);
  const cached = sessionCache.get(key);
  if (cached && cached.until > Date.now()) {
    return cached.user;
  }
  sessionCache.delete(key);

  const user = await querySession(db, key);
  if (user) {
    if (sessionCache.size >= SESSION_CACHE_MAX) {
      // Oldest entry first: Map keeps insertion order.
      sessionCache.delete(sessionCache.keys().next().value!);
    }
    sessionCache.set(key, { user, until: Date.now() + SESSION_CACHE_MS });
  }
  return user;
}

async function querySession(db: Db, tokenHash: string): Promise<SessionUser | null> {
  const [row] = await db.query<SessionUser>(
    `SELECT u.id AS "userId", u.email, u.name, w.id AS "weddingId", w.name AS "weddingName", m.role,
            u.layout_mode AS "layoutMode", u.theme_mode AS "themeMode"
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN weddings w ON w.id = s.wedding_id
       JOIN wedding_members m ON m.wedding_id = s.wedding_id AND m.user_id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );
  return row ?? null;
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  const key = hashToken(token);
  sessionCache.delete(key);
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [key]);
}

/** Drops a user's remembered sessions, so the next request reads their account afresh. */
export function forgetCachedSessions(userId: number): void {
  for (const [key, entry] of sessionCache) {
    if (entry.user.userId === userId) {
      sessionCache.delete(key);
    }
  }
}

/** Signs a user out everywhere, e.g. after a password reset. */
export async function deleteUserSessions(db: Db, userId: number): Promise<void> {
  forgetCachedSessions(userId);
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
}
