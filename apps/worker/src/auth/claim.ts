/**
 * Registration that can also claim a player the organiser loaded (ADR-0032). `game load` creates
 * players without credentials; the first person to register such a callsign gets its access key and
 * keeps its contacts. Everyone else goes to radio-kit's registration unchanged.
 *
 * Only an active player who has never had a credential of any kind (used, revoked or expired ones
 * count) can be claimed, so losing, revoking or recovering a key never reopens a callsign (FR-421).
 */
import { SESSION_TTL_SECONDS, sessionCookie, verifyTurnstile } from '@sdarc/radio-kit/auth';
import { optionalString, readJson, requireObject } from '@sdarc/radio-kit/http';
import { isoUtc, normalizeCallsign } from '@war-machines/shared';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext } from '../http/router.js';
import { IDENTITY } from '../identity.js';
import { auth, mayRegister } from './auth.js';
import { accessKeyVerifier, generateAccessKey, generateSessionToken, sessionTokenHash } from './crypto.js';
import { assertSameOrigin, auditStatement, consumeLimit, LIMITS } from './guards.js';

const CLAIMABLE = `SELECT p.id FROM players p WHERE p.callsign = ?1 AND p.status = 'active'
  AND NOT EXISTS (SELECT 1 FROM credentials k WHERE k.player_id = p.id)`;

export async function register(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  // A clone, so radio-kit can still read the body when there is nothing to claim.
  const body = requireObject(await readJson(c.request.clone(), 16 * 1024));
  const callsign = typeof body.callsign === 'string' ? normalizeCallsign(body.callsign) : '';
  const player = await c.env.DB.prepare(CLAIMABLE).bind(callsign).first<{ id: number }>();
  return player ? claim(c, callsign, player.id, optionalString(body, 'turnstileToken', 4096)) : auth.register(c);
}

async function claim(c: RequestContext, callsign: string, playerId: number, turnstileToken: string | undefined): Promise<Response> {
  // The same checks, in the same order, as a new registration.
  await consumeLimit(c, LIMITS.registerPerIp, await auth.clientKey(c));
  await mayRegister(c, callsign);
  await verifyTurnstile({
    secret: c.env.TURNSTILE_SECRET_KEY,
    token: turnstileToken,
    remoteIp: c.request.headers.get('CF-Connecting-IP') ?? 'unknown',
  });

  const db = c.env.DB;
  const key = generateAccessKey();
  const token = generateSessionToken();
  const expiresAt = c.now + SESSION_TTL_SECONDS;
  try {
    // One transaction. If the player stopped being claimable since the check (another claim, a
    // recovery code, a suspension), the subquery is NULL, player_id is NOT NULL and all of it rolls back.
    await db.batch([
      db
        .prepare(`INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES ((${CLAIMABLE}), 'access_key', ?2, ?3)`)
        .bind(callsign, await accessKeyVerifier(key.raw), c.now),
      db
        .prepare('INSERT INTO sessions (player_id, token_hash, created_at, expires_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?3)')
        .bind(playerId, await sessionTokenHash(token), c.now, expiresAt),
      auditStatement(db, c.now, `player:${playerId}`, 'player.claimed', callsign),
    ]);
  } catch (e) {
    if (/NOT NULL constraint failed: credentials\.player_id/i.test(String(e)))
      throw new ApiError('CALLSIGN_TAKEN', 'This callsign is already registered. Sign in with your access key, or ask your organiser for a recovery code.');
    throw e;
  }
  c.log('info', 'player_claimed', {});
  const aliases = await db
    .prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign")
    .bind(playerId)
    .all<{ callsign: string }>();
  c.responseHeaders.append('Set-Cookie', sessionCookie(IDENTITY, token, SESSION_TTL_SECONDS));
  return json(
    {
      principal: { playerId, callsign, aliases: aliases.results.map((a) => a.callsign), status: 'active', sessionExpiresAt: isoUtc(expiresAt) },
      accessKey: key.display,
    },
    { status: 201 },
  );
}
