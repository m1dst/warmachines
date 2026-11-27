/**
 * Cookie sessions: `__Host-wm_session` (Secure; HttpOnly; SameSite=Lax; Path=/), 30-day
 * absolute expiry, stored as a SHA-256 hash. `last_seen_at` is written at most hourly to keep
 * D1 writes low.
 */
import type { Principal } from '@war-machines/shared';
import { isoUtc } from '@war-machines/shared';
import { ApiError } from '../http/errors.js';
import type { RequestContext } from '../http/router.js';
import { generateSessionToken, sessionTokenHash } from './crypto.js';

export const SESSION_COOKIE = '__Host-wm_session';
export const SESSION_TTL_SECONDS = 30 * 86_400;
const TOUCH_INTERVAL = 3600;

export interface SessionPrincipal extends Principal {
  sessionId: number;
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie');
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

export function sessionCookie(token: string, maxAge: number): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax`;
}

/** Prepared statement creating a session for a player identified by callsign (usable in batches). */
export async function newSessionStatement(
  db: D1Database,
  callsign: string,
  now: number,
): Promise<{ token: string; stmt: D1PreparedStatement; expiresAt: number }> {
  const token = generateSessionToken();
  const hash = await sessionTokenHash(token);
  const expiresAt = now + SESSION_TTL_SECONDS;
  const stmt = db
    .prepare('INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) SELECT id, ?2, ?3, ?4, ?3 FROM players WHERE callsign = ?1')
    .bind(callsign, hash, now, expiresAt);
  return { token, stmt, expiresAt };
}

interface SessionRow {
  session_id: number;
  player_id: number;
  callsign: string;
  status: string;
  expires_at: number;
  last_seen_at: number;
  revoked_at: number | null;
}

/** Resolves the principal for the request, or null. Expired/revoked sessions return null. */
export async function getPrincipal(c: RequestContext): Promise<SessionPrincipal | null> {
  const token = readCookie(c.request, SESSION_COOKIE);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  const hash = await sessionTokenHash(token);
  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.player_id, p.callsign, p.status, s.expires_at, s.last_seen_at, s.revoked_at
       FROM sessions s JOIN players p ON p.id = s.player_id WHERE s.token_hash = ?1`,
  )
    .bind(hash)
    .first<SessionRow>();
  if (!row || row.revoked_at !== null || row.expires_at <= c.now || row.status === 'deleted') return null;
  if (c.now - row.last_seen_at > TOUCH_INTERVAL) {
    c.ctx.waitUntil(
      c.env.DB.prepare('UPDATE sessions SET last_seen_at = ?2 WHERE id = ?1')
        .bind(row.session_id, c.now)
        .run()
        .then(() => undefined),
    );
  }
  const aliases = await c.env.DB.prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign")
    .bind(row.player_id)
    .all<{ callsign: string }>();
  return {
    sessionId: row.session_id,
    playerId: row.player_id,
    callsign: row.callsign,
    aliases: aliases.results.map((a) => a.callsign),
    status: row.status === 'suspended' ? 'suspended' : 'active',
    sessionExpiresAt: isoUtc(row.expires_at),
  };
}

/** Requires an authenticated session; distinguishes "never signed in" from "expired". */
export async function requirePrincipal(c: RequestContext, opts: { allowSuspended?: boolean } = {}): Promise<SessionPrincipal> {
  const p = await getPrincipal(c);
  if (!p) {
    const hadCookie = readCookie(c.request, SESSION_COOKIE) !== null;
    if (hadCookie) c.responseHeaders.append('Set-Cookie', clearSessionCookie());
    throw new ApiError(
      hadCookie ? 'SESSION_EXPIRED' : 'UNAUTHENTICATED',
      hadCookie ? 'Your session has expired or was revoked. Please sign in again.' : 'Please sign in.',
    );
  }
  if (p.status === 'suspended' && !opts.allowSuspended)
    throw new ApiError('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
  return p;
}
