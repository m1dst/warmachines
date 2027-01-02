import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { recoveryCodeVerifier } from '../src/auth/crypto.js';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, NOV_15, importBody, qso, register } from './helpers.js';

const KEY_RE = /^WM-[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}-[0-9A-HJKMNP-TV-Z]{2}$/;

async function setSetting(key: string, value: unknown) {
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?1, ?2, 0)').bind(key, JSON.stringify(value)).run();
  clearSettingsCache();
}

describe('registration', () => {
  it('issues a one-time 130-bit key, stores only a verifier and starts a secure session', async () => {
    const c = new Client();
    const res = await c.post('/auth/register', { callsign: 'm0abc' });
    expect(res.status).toBe(201);
    const cookie = res.headers.get('Set-Cookie')!;
    expect(cookie).toMatch(/^__Host-wm_session=[0-9a-f]{64}; Path=\/; Max-Age=2592000; Secure; HttpOnly; SameSite=Lax$/);
    const body = await c.json(res);
    expect(body.accessKey).toMatch(KEY_RE);
    expect(body.principal).toMatchObject({ callsign: 'M0ABC', aliases: [], status: 'active' });
    const rows = await env.DB.prepare('SELECT verifier FROM credentials').all<{ verifier: string }>();
    expect(rows.results).toHaveLength(1);
    expect(rows.results[0]!.verifier).toMatch(/^sha256:[0-9a-f]{64}$/);
    const dump = JSON.stringify(
      (await env.DB.prepare('SELECT * FROM credentials UNION ALL SELECT id, player_id, token_hash, 0, 0, 0, 0, 0, 0 FROM sessions').all()).results,
    );
    expect(dump).not.toContain(body.accessKey.replace(/-/g, '').slice(2));
    expect(dump).not.toContain(cookie.slice(18, 82));
    const me = await c.json(await c.get('/auth/me'));
    expect(me).toMatchObject({ authenticated: true, principal: { callsign: 'M0ABC' } });
  });

  it('rejects portable designators and invalid callsigns', async () => {
    const c = new Client();
    for (const callsign of ['M0ABC/P', 'NOTACALL', '', 'X'.repeat(30)]) {
      const res = await c.post('/auth/register', { callsign });
      expect(res.status, callsign).toBe(400);
    }
  });

  it('never issues a second key for an existing callsign', async () => {
    await register('M0DUP');
    const again = new Client();
    const res = await again.post('/auth/register', { callsign: 'M0DUP' });
    expect(res.status).toBe(409);
    expect((await again.json(res)).error.code).toBe('CALLSIGN_TAKEN');
    expect(res.headers.get('Set-Cookie')).toBeNull();
  });

  it('makes concurrent first claims atomic', async () => {
    const clients = Array.from({ length: 5 }, () => new Client());
    const results = await Promise.all(clients.map((c) => c.post('/auth/register', { callsign: 'M0RACE' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM credentials k JOIN players p ON p.id = k.player_id WHERE p.callsign = 'M0RACE'").first<{
      n: number;
    }>();
    expect(n!.n).toBe(1);
  });

  it('supports closed and allowlist registration modes', async () => {
    await setSetting('registration.mode', 'closed');
    const c = new Client();
    expect((await c.json(await c.post('/auth/register', { callsign: 'M0CLO' }))).error.code).toBe('REGISTRATION_CLOSED');
    await setSetting('registration.mode', 'allowlist');
    expect((await c.json(await c.post('/auth/register', { callsign: 'M0ALW' }))).error.code).toBe('NOT_ALLOWLISTED');
    await env.DB.prepare("INSERT INTO registration_allowlist (callsign, created_at) VALUES ('M0ALW', 0)").run();
    expect((await c.post('/auth/register', { callsign: 'M0ALW' })).status).toBe(201);
  });

  it('rejects callsigns already used as another player’s alias', async () => {
    const { client } = await register('M0OWN');
    const me = await client.json(await client.get('/auth/me'));
    await env.DB.prepare("INSERT INTO player_aliases (player_id, callsign, created_at) VALUES (?1, 'GB0WM', 0)").bind(me.principal.playerId).run();
    const c = new Client();
    expect((await c.post('/auth/register', { callsign: 'GB0WM' })).status).toBe(409);
  });
});

describe('claiming a player the organiser loaded (ADR-0032)', () => {
  /** A player as `game load` creates them: active, with no credentials. */
  async function loaded(callsign: string, status = 'active'): Promise<number> {
    const row = await env.DB.prepare('INSERT INTO players (callsign, status, created_at, updated_at) VALUES (?1, ?2, 0, 0) RETURNING id')
      .bind(callsign, status)
      .first<{ id: number }>();
    return row!.id;
  }
  const count = async (table: string, id: number) =>
    (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE player_id = ?1`).bind(id).first<{ n: number }>())!.n;

  it('gives the existing player a key and a session, keeping the player row', async () => {
    const id = await loaded('M0LDA');
    const c = new Client();
    const res = await c.post('/auth/register', { callsign: 'm0lda' });
    expect(res.status).toBe(201);
    const body = await c.json(res);
    expect(body.accessKey).toMatch(KEY_RE);
    expect(body.principal).toMatchObject({ playerId: id, callsign: 'M0LDA', aliases: [], status: 'active' });
    expect(await c.json(await c.get('/auth/me'))).toMatchObject({ authenticated: true, principal: { playerId: id } });
    expect((await c.post('/imports', importBody([qso()]))).status).toBe(200);
    const device = new Client();
    expect((await device.post('/auth/login', { callsign: 'M0LDA', accessKey: body.accessKey })).status).toBe(200);
    const log = await env.DB.prepare("SELECT actor, subject FROM audit_log WHERE action = 'player.claimed'").all();
    expect(log.results).toEqual([{ actor: `player:${id}`, subject: 'M0LDA' }]);
  });

  it('lets exactly one of several concurrent claims win', async () => {
    const id = await loaded('M0LDB');
    const results = await Promise.all(Array.from({ length: 5 }, () => new Client().post('/auth/register', { callsign: 'M0LDB' })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(await count('credentials', id)).toBe(1);
    expect(await count('sessions', id)).toBe(1);
  });

  it('refuses once the player has had any credential, even a revoked key or an expired code', async () => {
    for (const [callsign, kind, expires, revoked] of [
      ['M0LDC', 'access_key', null, 1],
      ['M0LDD', 'recovery_code', 1, null],
    ] as const) {
      const id = await loaded(callsign);
      await env.DB.prepare('INSERT INTO credentials (player_id, kind, verifier, created_at, expires_at, revoked_at) VALUES (?1, ?2, ?3, 0, ?4, ?5)')
        .bind(id, kind, `sha256:${callsign}`, expires, revoked)
        .run();
      const c = new Client();
      const res = await c.post('/auth/register', { callsign });
      expect((await c.json(res)).error.code, callsign).toBe('CALLSIGN_TAKEN');
      expect(res.headers.get('Set-Cookie')).toBeNull();
      expect(await count('credentials', id)).toBe(1);
    }
  });

  it('refuses a suspended player', async () => {
    const id = await loaded('M0LDE', 'suspended');
    expect((await new Client().post('/auth/register', { callsign: 'M0LDE' })).status).toBe(409);
    expect(await count('credentials', id)).toBe(0);
  });

  it('follows the registration mode, the origin check and the rate limit', async () => {
    const id = await loaded('M0LDF');
    const c = new Client();
    expect((await c.request('POST', '/auth/register', { callsign: 'M0LDF' }, { Origin: 'https://evil.example' })).status).toBe(403);
    await setSetting('registration.mode', 'closed');
    for (let i = 0; i < 10; i++) expect((await c.json(await c.post('/auth/register', { callsign: 'M0LDF' }))).error.code).toBe('REGISTRATION_CLOSED');
    expect((await c.post('/auth/register', { callsign: 'M0LDF' })).status).toBe(429);
    await setSetting('registration.mode', 'allowlist');
    const d = new Client();
    expect((await d.json(await d.post('/auth/register', { callsign: 'M0LDF' }))).error.code).toBe('NOT_ALLOWLISTED');
    expect(await count('credentials', id)).toBe(0);
  });
});

describe('CSRF and request hygiene', () => {
  it('rejects state-changing requests without a same-origin Origin header', async () => {
    const c = new Client();
    const missing = await c.request('POST', '/auth/register', { callsign: 'M0CSR' }, { Origin: '' });
    expect(missing.status).toBe(403);
    expect((await c.json(missing)).error.code).toBe('CSRF_REJECTED');
    const foreign = await c.request('POST', '/auth/register', { callsign: 'M0CSR' }, { Origin: 'https://evil.example' });
    expect((await c.json(foreign)).error.code).toBe('CSRF_REJECTED');
  });

  it('requires JSON and bounds body size', async () => {
    const c = new Client();
    const form = await c.request('POST', '/auth/register', 'callsign=M0X', { 'Content-Type': 'application/x-www-form-urlencoded' });
    expect(form.status).toBe(415);
    const huge = await c.request('POST', '/auth/register', JSON.stringify({ callsign: 'M0BIG', pad: 'x'.repeat(300_000) }));
    expect(huge.status).toBe(413);
    const broken = await c.request('POST', '/auth/register', '{not json');
    expect((await c.json(broken)).error.code).toBe('VALIDATION_FAILED');
  });
});

describe('login, sessions and key rotation', () => {
  it('logs in on a new device with callsign + key and rejects wrong keys uniformly', async () => {
    const { accessKey } = await register('M0LOG');
    const device = new Client();
    const ok = await device.post('/auth/login', { callsign: 'm0log', accessKey: accessKey.toLowerCase() });
    expect(ok.status).toBe(200);
    expect(device.cookie).toBeTruthy();
    const wrong = await new Client().post('/auth/login', { callsign: 'M0LOG', accessKey: 'WM-0000-0000-0000-0000-0000-0000-00' });
    const unknown = await new Client().post('/auth/login', { callsign: 'M0NONE', accessKey });
    const wrongBody = await wrong.json<{ error: { code: string; message: string } }>();
    const unknownBody = await unknown.json<{ error: { code: string; message: string } }>();
    expect(wrongBody.error).toEqual({ code: 'INVALID_CREDENTIALS', message: unknownBody.error.message });
    expect(unknownBody.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('rate-limits repeated login failures per callsign', async () => {
    await register('M0RL');
    const c = new Client();
    for (let i = 0; i < 10; i++) expect((await c.post('/auth/login', { callsign: 'M0RL', accessKey: 'WM-0000-0000-0000-0000-0000-0000-00' })).status).toBe(401);
    const blocked = await c.post('/auth/login', { callsign: 'M0RL', accessKey: 'WM-0000-0000-0000-0000-0000-0000-00' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toBeTruthy();
  });

  it('expires sessions after 30 days and reports SESSION_EXPIRED', async () => {
    const { client } = await register('M0EXP');
    client.now = NOV_15 + 31 * 86400;
    const res = await client.get('/me/qsos?game=2026-11');
    expect(res.status).toBe(401);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe('SESSION_EXPIRED');
  });

  it('logout revokes the current session; logout-all revokes every session', async () => {
    const { client, accessKey } = await register('M0OUT');
    const second = new Client();
    await second.post('/auth/login', { callsign: 'M0OUT', accessKey });
    const third = new Client();
    await third.post('/auth/login', { callsign: 'M0OUT', accessKey });
    await client.post('/auth/logout', {});
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(false);
    expect((await second.json(await second.get('/auth/me'))).authenticated).toBe(true);
    await second.post('/auth/logout', { all: true });
    expect((await third.json(await third.get('/auth/me'))).authenticated).toBe(false);
  });

  it('rotates the key, revoking the old key and other sessions', async () => {
    const { client, accessKey } = await register('M0ROT');
    const other = new Client();
    await other.post('/auth/login', { callsign: 'M0ROT', accessKey });
    const rotated = await client.json(await client.post('/auth/rotate-key', { currentAccessKey: accessKey.toLowerCase() }));
    expect(rotated.accessKey).toMatch(KEY_RE);
    expect(rotated.accessKey).not.toBe(accessKey);
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(true);
    expect((await other.json(await other.get('/auth/me'))).authenticated).toBe(false);
    expect((await new Client().post('/auth/login', { callsign: 'M0ROT', accessKey })).status).toBe(401);
    expect((await new Client().post('/auth/login', { callsign: 'M0ROT', accessKey: rotated.accessKey })).status).toBe(200);
  });

  it('refuses to rotate the key without the current one, and changes nothing', async () => {
    const { client, accessKey } = await register('M0STL');
    const { accessKey: someoneElses } = await register('M0ELS');
    const other = new Client();
    await other.post('/auth/login', { callsign: 'M0STL', accessKey });

    const missing = await client.post('/auth/rotate-key', {});
    expect(missing.status).toBe(400);
    expect((await client.json(missing)).error.code).toBe('VALIDATION_FAILED');
    for (const currentAccessKey of ['WM-0000-0000-0000-0000-0000-0000-00', 'not a key', someoneElses]) {
      const res = await client.post('/auth/rotate-key', { currentAccessKey });
      expect(res.status, currentAccessKey).toBe(401);
      const body = await client.json(res);
      expect(body.error.code).toBe('INVALID_CREDENTIALS');
      expect(body.accessKey).toBeUndefined();
    }
    // Still signed in everywhere, and the key still works.
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(true);
    expect((await other.json(await other.get('/auth/me'))).authenticated).toBe(true);
    expect((await new Client().post('/auth/login', { callsign: 'M0STL', accessKey })).status).toBe(200);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'credential.rotated' AND subject = 'M0STL'").first<{ n: number }>();
    expect(n!.n).toBe(0);
  });

  it('refuses a key that was already replaced, and a correct key without a session', async () => {
    const { client, accessKey } = await register('M0OLD');
    expect((await client.post('/auth/rotate-key', { currentAccessKey: accessKey })).status).toBe(200);
    expect((await client.post('/auth/rotate-key', { currentAccessKey: accessKey })).status).toBe(401);
    const res = await new Client().post('/auth/rotate-key', { currentAccessKey: accessKey });
    expect(res.status).toBe(401);
    expect((await res.json<{ error: { code: string } }>()).error.code).toBe('UNAUTHENTICATED');
  });

  it('limits key change attempts to 5 per hour per player', async () => {
    const { client, accessKey } = await register('M0LIM');
    for (let i = 0; i < 5; i++) expect((await client.post('/auth/rotate-key', { currentAccessKey: 'wrong' })).status).toBe(401);
    const res = await client.post('/auth/rotate-key', { currentAccessKey: accessKey });
    expect(res.status).toBe(429);
    expect((await client.json(res)).error.code).toBe('RATE_LIMITED');
  });

  it('blocks suspended accounts', async () => {
    const { client, accessKey } = await register('M0SUS');
    await env.DB.prepare("UPDATE players SET status = 'suspended' WHERE callsign = 'M0SUS'").run();
    expect((await client.post('/imports', importBody([qso()]))).status).toBe(403);
    const login = await new Client().post('/auth/login', { callsign: 'M0SUS', accessKey });
    expect((await login.json<{ error: { code: string } }>()).error.code).toBe('ACCOUNT_SUSPENDED');
  });
});

describe('organiser-approved recovery', () => {
  async function issueRecovery(callsign: string, code: string, expiresAt: number) {
    // Mirrors `npm run admin -- recovery issue`: hashed one-time code + all sessions revoked.
    const verifier = await recoveryCodeVerifier(code);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO credentials (player_id, kind, verifier, created_at, created_by, expires_at) SELECT id, 'recovery_code', ?2, 0, 'organiser', ?3 FROM players WHERE callsign = ?1",
      ).bind(callsign, verifier, expiresAt),
      env.DB.prepare('UPDATE sessions SET revoked_at = 1 WHERE player_id = (SELECT id FROM players WHERE callsign = ?1)').bind(callsign),
    ]);
  }

  it('exchanges a one-time code for a new key, preserving QSOs and scores', async () => {
    const { client, accessKey } = await register('M0REC');
    await client.post('/imports', importBody([qso({ grid: 'JO20' }), qso({ grid: 'JN58' })]));
    const before = await client.json(await (await register('M0OTHER')).client.get('/games/2026-11/leaderboard'));
    const code = 'WM-ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23';
    await issueRecovery('M0REC', code, NOV_15 + 72 * 3600);
    expect((await client.json(await client.get('/auth/me'))).authenticated).toBe(false);
    const device = new Client();
    const res = await device.post('/auth/recover', { callsign: 'M0REC', recoveryCode: code });
    expect(res.status).toBe(200);
    const body = await device.json(res);
    expect(body.accessKey).toMatch(KEY_RE);
    expect((await new Client().post('/auth/login', { callsign: 'M0REC', accessKey })).status).toBe(401);
    expect((await new Client().post('/auth/login', { callsign: 'M0REC', accessKey: body.accessKey })).status).toBe(200);
    const qsos = await device.json(await device.get('/me/qsos?game=2026-11'));
    expect(qsos.total).toBe(2);
    const after = await device.json(await device.get('/games/2026-11/leaderboard'));
    expect(after.entries).toEqual(before.entries);
    const reuse = await new Client().post('/auth/recover', { callsign: 'M0REC', recoveryCode: code });
    expect((await reuse.json<{ error: { code: string } }>()).error.code).toBe('RECOVERY_INVALID');
  });

  it('rejects expired codes and does not open the callsign for re-registration', async () => {
    await register('M0OLD');
    const code = 'WM-ZZZZ-YYYY-XXXX-WWWW-VVVV-TTTT-SS';
    await issueRecovery('M0OLD', code, NOV_15 - 1);
    const res = await new Client().post('/auth/recover', { callsign: 'M0OLD', recoveryCode: code });
    expect(res.status).toBe(401);
    await env.DB.prepare("UPDATE credentials SET revoked_at = 1 WHERE kind = 'access_key'").run();
    expect((await new Client().post('/auth/register', { callsign: 'M0OLD' })).status).toBe(409);
  });
});
