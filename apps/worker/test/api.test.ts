import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, NOV_15, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

describe('public API', () => {
  it('reports health, version and security headers', async () => {
    const c = new Client();
    const health = await c.get('/health');
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', database: 'ok' });
    expect(health.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(health.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(health.headers.get('X-Request-Id')).toBeTruthy();
    const version = await c.json(await c.get('/version'));
    expect(version).toMatchObject({ apiVersion: 'v1', engineVersion: '1.0.0', builtAt: null }); // BUILD_TIME is not set in tests
  });

  it('serves public config with open games', async () => {
    const c = new Client();
    const cfg = await c.json(await c.get('/config'));
    expect(cfg).toMatchObject({ clubName: 'War Machines', registrationMode: 'open', leaderboardVisibility: 'public', currentGameId: '2026-11' });
    expect(cfg.openGames.map((g: { id: string }) => g.id)).toEqual(['2026-11']);
    expect(cfg.openGames[0].qsoAllowance).toBe(250);
  });

  it('offers analytics only with a valid token, and discloses retention', async () => {
    const c = new Client();
    const set = async (value: unknown) => {
      await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('analytics.cloudflareToken', ?1, 0)")
        .bind(JSON.stringify(value))
        .run();
      clearSettingsCache();
      return (await c.json(await c.get('/config'))).analyticsToken;
    };
    expect(await c.json(await c.get('/config'))).toMatchObject({ analyticsToken: null, qsoRetentionMonths: 24 });
    expect(await set('a'.repeat(32))).toBe('a'.repeat(32));
    expect(await set('not a token')).toBeNull();
    expect(await set(null)).toBeNull();
  });

  it('passes on the privacy contact and legal basis when set', async () => {
    const c = new Client();
    expect(await c.json(await c.get('/config'))).toMatchObject({ privacyContact: null, privacyLegalBasis: null });
    const add = (key: string, value: unknown) =>
      env.DB.prepare('INSERT INTO settings (key, value_json, updated_at) VALUES (?1, ?2, 0)').bind(key, JSON.stringify(value));
    await env.DB.batch([add('privacy.contact', 'club@example.org'), add('privacy.legalBasis', 42)]);
    clearSettingsCache();
    expect(await c.json(await c.get('/config'))).toMatchObject({ privacyContact: 'club@example.org', privacyLegalBasis: null });
  });

  it('includes the previous month in open games during the grace period', async () => {
    const c = new Client(Date.UTC(2026, 11, 2, 12) / 1000); // 2 December
    const cfg = await c.json(await c.get('/config'));
    expect(cfg.openGames.map((g: { id: string }) => g.id)).toEqual(['2026-11', '2026-12']);
    const later = new Client(Date.UTC(2026, 11, 5, 12) / 1000); // after 3-day grace
    expect((await later.json(await later.get('/config'))).openGames.map((g: { id: string }) => g.id)).toEqual(['2026-12']);
  });

  it('creates the current game on first access with an immutable rules snapshot', async () => {
    const c = new Client();
    const res = await c.get('/games/current');
    expect(res.status).toBe(200);
    const g = await c.json(res);
    expect(g).toMatchObject({
      id: '2026-11',
      state: 'active',
      name: 'November 2026',
      startsAt: '2026-11-01T00:00:00Z',
      endsAt: '2026-12-01T00:00:00Z',
      submissionClosesAt: '2026-12-04T00:00:00Z',
    });
    expect(g.rules.qsoAllowance).toBe(250);
    expect(g.rules.fleet.map((m: { length: number }) => m.length)).toEqual([2, 2, 3, 3, 4]);
    expect(g.fleetCommitment).toMatch(/^[0-9a-f]{64}$/);
    // later settings changes do not alter the existing game
    const custom = { ...g.rules, qsoAllowance: 100 };
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)").bind(JSON.stringify(custom)).run();
    const again = await c.json(await c.get('/games/2026-11/rules'));
    expect(again.rules.qsoAllowance).toBe(250);
    expect(again.rulesHash).toBe(g.rulesHash);
  });

  it('creates exactly one fleet under concurrent first access', async () => {
    const clients = Array.from({ length: 6 }, () => new Client());
    const results = await Promise.all(clients.map((c) => c.get('/games/current')));
    expect(results.every((r) => r.status === 200)).toBe(true);
    const commitments = new Set(await Promise.all(results.map(async (r) => (await r.json<{ fleetCommitment: string }>()).fleetCommitment)));
    expect(commitments.size).toBe(1);
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM machines WHERE game_id = '2026-11'").first<{ n: number }>();
    expect(n!.n).toBe(5);
  });

  it('never exposes the fleet seed or machine cells before reveal', async () => {
    const { client } = await register('M0SEC');
    const game = await client.json(await client.get('/games/current'));
    const { seed, machines, rules } = await secretFleet('2026-11');
    // Hit exactly one cell of the largest machine (not destroyed).
    const big = machines.find((m) => m.cells.length === 4)!;
    await client.post('/imports', importBody([qso({ grid: squareOf(big.cells[0]!, rules) })]));
    const bodies = await Promise.all(
      [
        '/config',
        '/games/current',
        '/games/2026-11',
        '/games/2026-11/rules',
        '/games/2026-11/leaderboard',
        '/games/history',
        '/me/games/2026-11',
        '/me/qsos',
      ].map(async (p) => [p, await (await client.get(p)).text()] as const),
    );
    for (const [path, text] of bodies) {
      expect(text, path).not.toContain(seed);
      expect(text, path).not.toContain('cells_json');
      expect(text, path).not.toContain('fleet_seed');
    }
    const state = JSON.parse(bodies.find(([p]) => p === '/me/games/2026-11')![1]);
    const hidden = big.cells.slice(1);
    for (const cell of hidden) expect(state.cells[cell]).toEqual(expect.objectContaining({ state: 'unplayed' }));
    expect(state.cells[big.cells[0]!]).toMatchObject({ state: 'hit' });
    expect(state.cells[big.cells[0]!].machineType).toBeUndefined();
    expect(state.destroyed).toEqual([]);
    expect(JSON.stringify(state.fleetStatus)).not.toMatch(/cells/);
    const fleet = await client.get('/games/2026-11/fleet');
    expect(fleet.status).toBe(403);
    expect(game.rules.mask.cells).toHaveLength(100);
  });

  it('returns structured errors for unknown routes and methods', async () => {
    const c = new Client();
    const nf = await c.get('/nope');
    expect(nf.status).toBe(404);
    expect(await nf.json()).toMatchObject({ error: { code: 'NOT_FOUND' }, requestId: expect.any(String) });
    const m = await c.request('DELETE', '/health');
    expect(m.status).toBe(405);
    const bad = await c.get('/games/2026-13');
    expect((await bad.json<{ error: { code: string } }>()).error.code).toBe('VALIDATION_FAILED');
    const old = await c.get('/games/2020-01');
    expect(old.status).toBe(404);
  });

  it('honours members-only leaderboard visibility', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('leaderboard.visibility', '\"members\"', 0)").run();
    const anon = new Client(NOV_15 + 120); // new isolate cache key timing irrelevant; settings cache is per-db
    const { clearSettingsCache } = await import('../src/services/settings.js');
    clearSettingsCache();
    const res = await anon.get('/games/2026-11/leaderboard');
    expect(res.status).toBe(401);
    const { client } = await register('M0MEM');
    expect((await client.get('/games/2026-11/leaderboard')).status).toBe(200);
  });
});
