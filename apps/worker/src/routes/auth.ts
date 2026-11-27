import type { KeyIssuedResponse, MeResponse, Principal } from '@war-machines/shared';
import { isValidBaseCallsign, isoUtc, normalizeCallsign } from '@war-machines/shared';
import { accessKeyVerifier, generateAccessKey, recoveryCodeVerifier } from '../auth/crypto.js';
import { LIMITS, assertSameOrigin, auditStatement, checkLimit, consumeLimit, incrementStatement, ipKey, verifyTurnstile } from '../auth/guards.js';
import { SESSION_TTL_SECONDS, clearSessionCookie, getPrincipal, newSessionStatement, requirePrincipal, sessionCookie } from '../auth/session.js';
import { optionalString, readJson, requireObject, requireString } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import { loadSettings } from '../services/settings.js';

function parseCallsign(o: Record<string, unknown>): string {
  const callsign = normalizeCallsign(requireString(o, 'callsign', 20));
  if (!isValidBaseCallsign(callsign)) {
    throw new ApiError('VALIDATION_FAILED', 'Enter your base callsign without prefixes or suffixes (for example G4ABC, not G4ABC/P).', { field: 'callsign' });
  }
  return callsign;
}

async function principalFor(db: D1Database, callsign: string, expiresAt: number): Promise<Principal> {
  const p = await db
    .prepare('SELECT id, callsign, status FROM players WHERE callsign = ?1')
    .bind(callsign)
    .first<{ id: number; callsign: string; status: string }>();
  if (!p) throw new ApiError('INTERNAL_ERROR', 'Player not found after write');
  const aliases = await db
    .prepare("SELECT callsign FROM player_aliases WHERE player_id = ?1 AND status = 'approved' ORDER BY callsign")
    .bind(p.id)
    .all<{ callsign: string }>();
  return {
    playerId: p.id,
    callsign: p.callsign,
    aliases: aliases.results.map((a) => a.callsign),
    status: p.status === 'suspended' ? 'suspended' : 'active',
    sessionExpiresAt: isoUtc(expiresAt),
  };
}

async function register(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const body = requireObject(await readJson(c.request));
  const callsign = parseCallsign(body);
  const ip = await ipKey(c);
  await consumeLimit(c, LIMITS.registerPerIp, ip);
  const settings = await loadSettings(c.env.DB);
  if (settings.registrationMode === 'closed') throw new ApiError('REGISTRATION_CLOSED', 'Registration is closed. Please contact your club organiser.');
  if (settings.registrationMode === 'allowlist') {
    const ok = await c.env.DB.prepare('SELECT 1 AS ok FROM registration_allowlist WHERE callsign = ?1').bind(callsign).first();
    if (!ok) throw new ApiError('NOT_ALLOWLISTED', 'This callsign is not on the club list. Please contact your club organiser.');
  }
  await verifyTurnstile(c, optionalString(body, 'turnstileToken', 4096));
  const clash = await c.env.DB.prepare(
    "SELECT 1 AS taken FROM players WHERE callsign = ?1 UNION ALL SELECT 1 FROM player_aliases WHERE callsign = ?1 AND status = 'approved' LIMIT 1",
  )
    .bind(callsign)
    .first();
  if (clash)
    throw new ApiError('CALLSIGN_TAKEN', 'This callsign is already registered. Sign in with your access key, or ask your organiser for a recovery code.');

  const key = generateAccessKey();
  const verifier = (await accessKeyVerifier(key.raw))!;
  const session = await newSessionStatement(c.env.DB, callsign, c.now);
  try {
    // One transaction: the UNIQUE(callsign) constraint makes concurrent claims atomic.
    await c.env.DB.batch([
      c.env.DB.prepare('INSERT INTO players (callsign, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)').bind(callsign, 'active', c.now),
      c.env.DB.prepare("INSERT INTO credentials (player_id, kind, verifier, created_at) SELECT id, 'access_key', ?2, ?3 FROM players WHERE callsign = ?1").bind(
        callsign,
        verifier,
        c.now,
      ),
      session.stmt,
      auditStatement(c.env.DB, c.now, 'system', 'player.register', callsign),
    ]);
  } catch (e) {
    if (/UNIQUE constraint failed: players\.callsign/i.test(String(e))) {
      throw new ApiError('CALLSIGN_TAKEN', 'This callsign is already registered. Sign in with your access key, or ask your organiser for a recovery code.');
    }
    throw e;
  }
  c.log('info', 'player_registered', {});
  c.responseHeaders.append('Set-Cookie', sessionCookie(session.token, SESSION_TTL_SECONDS));
  const res: KeyIssuedResponse = { principal: await principalFor(c.env.DB, callsign, session.expiresAt), accessKey: key.display };
  return json(res, { status: 201 });
}

async function login(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const body = requireObject(await readJson(c.request));
  const callsign = parseCallsign(body);
  const accessKey = requireString(body, 'accessKey', 64);
  const ip = await ipKey(c);
  await checkLimit(c, LIMITS.loginFailPerIp, ip);
  await checkLimit(c, LIMITS.loginFailPerCallsign, callsign);
  const verifier = await accessKeyVerifier(accessKey);
  const row = verifier
    ? await c.env.DB.prepare(
        `SELECT p.id, p.status FROM players p JOIN credentials k ON k.player_id = p.id
          WHERE p.callsign = ?1 AND p.status <> 'deleted' AND k.kind = 'access_key' AND k.revoked_at IS NULL AND k.verifier = ?2`,
      )
        .bind(callsign, verifier)
        .first<{ id: number; status: string }>()
    : null;
  if (!row) {
    await c.env.DB.batch([incrementStatement(c, LIMITS.loginFailPerIp, ip), incrementStatement(c, LIMITS.loginFailPerCallsign, callsign)]);
    c.log('warn', 'login_failed', {});
    throw new ApiError('INVALID_CREDENTIALS', 'Callsign or access key is incorrect.');
  }
  if (row.status === 'suspended') throw new ApiError('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
  const session = await newSessionStatement(c.env.DB, callsign, c.now);
  await session.stmt.run();
  c.responseHeaders.append('Set-Cookie', sessionCookie(session.token, SESSION_TTL_SECONDS));
  const res: MeResponse = { authenticated: true, principal: await principalFor(c.env.DB, callsign, session.expiresAt) };
  return json(res);
}

async function recover(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const body = requireObject(await readJson(c.request));
  const callsign = parseCallsign(body);
  const code = requireString(body, 'recoveryCode', 64);
  await consumeLimit(c, LIMITS.recoverPerIp, await ipKey(c));
  const verifier = await recoveryCodeVerifier(code);
  const row = verifier
    ? await c.env.DB.prepare(
        `SELECT k.id AS credential_id, p.id AS player_id, p.status FROM players p JOIN credentials k ON k.player_id = p.id
          WHERE p.callsign = ?1 AND p.status <> 'deleted' AND k.kind = 'recovery_code' AND k.verifier = ?2
            AND k.used_at IS NULL AND k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > ?3)`,
      )
        .bind(callsign, verifier, c.now)
        .first<{ credential_id: number; player_id: number; status: string }>()
    : null;
  if (!row) throw new ApiError('RECOVERY_INVALID', 'The recovery code is invalid, expired or already used. Ask your organiser for a new one.');
  if (row.status === 'suspended') throw new ApiError('ACCOUNT_SUSPENDED', 'This account is suspended. Please contact your club organiser.');
  const key = generateAccessKey();
  const newVerifier = (await accessKeyVerifier(key.raw))!;
  const session = await newSessionStatement(c.env.DB, callsign, c.now);
  const db = c.env.DB;
  const results = await db.batch([
    db.prepare('UPDATE credentials SET used_at = ?2 WHERE id = ?1 AND used_at IS NULL').bind(row.credential_id, c.now),
    db.prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL").bind(row.player_id, c.now),
    db.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(row.player_id, c.now),
    db
      .prepare("INSERT INTO credentials (player_id, kind, verifier, created_at, created_by) VALUES (?1, 'access_key', ?2, ?3, 'recovery')")
      .bind(row.player_id, newVerifier, c.now),
    session.stmt,
    auditStatement(db, c.now, `player:${row.player_id}`, 'credential.recovered', callsign),
  ]);
  if ((results[0]?.meta.changes ?? 0) !== 1) throw new ApiError('RECOVERY_INVALID', 'The recovery code was already used.');
  c.responseHeaders.append('Set-Cookie', sessionCookie(session.token, SESSION_TTL_SECONDS));
  const res: KeyIssuedResponse = { principal: await principalFor(db, callsign, session.expiresAt), accessKey: key.display };
  return json(res);
}

async function rotateKey(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const p = await requirePrincipal(c);
  const key = generateAccessKey();
  const verifier = (await accessKeyVerifier(key.raw))!;
  const db = c.env.DB;
  await db.batch([
    db.prepare("UPDATE credentials SET revoked_at = ?2 WHERE player_id = ?1 AND kind = 'access_key' AND revoked_at IS NULL").bind(p.playerId, c.now),
    db.prepare("INSERT INTO credentials (player_id, kind, verifier, created_at) VALUES (?1, 'access_key', ?2, ?3)").bind(p.playerId, verifier, c.now),
    db.prepare('UPDATE sessions SET revoked_at = ?3 WHERE player_id = ?1 AND id <> ?2 AND revoked_at IS NULL').bind(p.playerId, p.sessionId, c.now),
    auditStatement(db, c.now, `player:${p.playerId}`, 'credential.rotated', p.callsign),
  ]);
  const { sessionId: _s, ...principal } = p;
  const res: KeyIssuedResponse = { principal, accessKey: key.display };
  return json(res);
}

async function logout(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  let all = false;
  if ((c.request.headers.get('Content-Length') ?? '0') !== '0' || c.request.body) {
    const body = await readJson(c.request).catch(() => ({}));
    all = typeof body === 'object' && body !== null && (body as { all?: unknown }).all === true;
  }
  const p = await getPrincipal(c);
  if (p) {
    const stmt = all
      ? c.env.DB.prepare('UPDATE sessions SET revoked_at = ?2 WHERE player_id = ?1 AND revoked_at IS NULL').bind(p.playerId, c.now)
      : c.env.DB.prepare('UPDATE sessions SET revoked_at = ?2 WHERE id = ?1').bind(p.sessionId, c.now);
    await stmt.run();
  }
  c.responseHeaders.append('Set-Cookie', clearSessionCookie());
  return json({ ok: true, revoked: p ? (all ? 'all' : 'current') : 'none' });
}

async function me(c: RequestContext): Promise<Response> {
  const p = await getPrincipal(c);
  const body: MeResponse = p ? { authenticated: true, principal: (({ sessionId: _s, ...rest }) => rest)(p) } : { authenticated: false, principal: null };
  return json(body);
}

export function registerAuthRoutes(router: Router): void {
  router.post('/auth/register', register);
  router.post('/auth/login', login);
  router.post('/auth/recover', recover);
  router.post('/auth/rotate-key', rotateKey);
  router.post('/auth/logout', logout);
  router.get('/auth/me', me);
}
