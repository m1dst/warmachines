import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, NOV_15, emptyCells, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

async function setup(callsign = 'M0IMP') {
  const { client } = await register(callsign);
  await client.get('/games/current');
  const fleet = await secretFleet('2026-11');
  return { client, ...fleet };
}

describe('import batches', () => {
  it('requires authentication and CSRF protection', async () => {
    const anon = new Client();
    expect((await anon.json(await anon.post('/imports', importBody([qso()])))).error.code).toBe('UNAUTHENTICATED');
    const { client } = await register('M0CSRF');
    const res = await client.request('POST', '/imports', importBody([qso()]), { Origin: 'https://evil.example' });
    expect(res.status).toBe(403);
  });

  it('scores hits, misses and destruction on the server', async () => {
    const { client, rules, machines } = await setup();
    const tank = machines.find((m) => m.type === 'tank')!;
    const miss = emptyCells(rules, machines)[0]!;
    const records = [
      qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) }),
      qso({ day: 3, grid: squareOf(tank.cells[1]!, rules) + 'aa' }),
      qso({ day: 4, grid: squareOf(miss, rules) }),
      qso({ day: 5 }),
      qso({ day: 6, grid: 'FN31' }),
    ];
    const res = await client.post('/imports', importBody(records));
    expect(res.status).toBe(200);
    const body = await client.json(res);
    expect(body.batch).toMatchObject({ accepted: 5, duplicate: 0, rejected: 0, alreadyReceived: false });
    expect(body.import.status).toBe('completed');
    // The batch names the month it touched; the score is read from the game (D4: no results[]).
    expect(body.import.affectedScopes).toEqual(['2026-11']);
    expect(body).not.toHaveProperty('results');
    // The day-5 contact has no locator: reported as missing, but it uses no allowance.
    const state = await client.json(await client.get('/me/games/2026-11'));
    expect(state.counters).toMatchObject({
      hits: 2,
      machinesDestroyed: 1,
      consumedQsos: 4,
      remainingAllowance: 246,
      missingLocator: 1,
      outOfBoard: 1,
      uniqueShots: 3,
      onBoardContacts: 3,
      score: 7,
    });
    expect(state.cells[tank.cells[0]!]).toMatchObject({ state: 'destroyed', machineType: 'tank' });
    expect(state.cells[miss]).toMatchObject({ state: 'miss' });
    expect(state.destroyed).toEqual([expect.objectContaining({ type: 'tank', cells: tank.cells })]);
    expect(state.achievements).toEqual(['first_destroyed']);
  });

  it('ignores client-supplied scoring fields', async () => {
    const { client } = await setup('M0CHEAT');
    const res = await client.post('/imports', { ...importBody([qso({ grid: 'FN31' })]), score: 9999, hits: 99 });
    expect(res.status).toBe(200);
    const recordWithExtras = { ...qso(), score: 1000 };
    const r2 = await client.json(await client.post('/imports', importBody([recordWithExtras as never])));
    expect(r2.rejections).toEqual([{ index: 0, code: 'MALFORMED_RECORD' }]);
    const lb = await client.json(await client.get('/games/2026-11/leaderboard'));
    expect(lb.entries[0].score).toBe(0);
  });

  it('never duplicates contacts or awards on repeat uploads', async () => {
    const { client, rules, machines } = await setup();
    const tank = machines.find((m) => m.type === 'tank')!;
    const records = [
      qso({ day: 2, time: '100000', call: 'DL1AA', grid: squareOf(tank.cells[0]!, rules) }),
      qso({ day: 2, time: '110000', call: 'DL2BB', grid: squareOf(tank.cells[1]!, rules) }),
    ];
    await client.post('/imports', importBody(records));
    const first = (await client.json(await client.get('/me/games/2026-11'))).counters;
    const second = await client.json(await client.post('/imports', importBody(records)));
    expect(second.batch).toMatchObject({ accepted: 0, duplicate: 2 });
    expect((await client.json(await client.get('/me/games/2026-11'))).counters).toEqual(first);
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM qsos').first<{ n: number }>();
    expect(n!.n).toBe(2);
  });

  it('treats a retried batch as idempotent and rejects reuse with different parameters', async () => {
    const { client } = await setup();
    const body = importBody([qso(), qso()], { importToken: 'retry-token-1', batchCount: 2 });
    const a = await client.json(await client.post('/imports', body));
    expect(a.import.status).toBe('receiving');
    const again = await client.json(await client.post('/imports', body));
    expect(again.batch.alreadyReceived).toBe(true);
    expect(again.import.recordsReceived).toBe(2);
    const conflict = await client.post('/imports', { ...body, batchCount: 3 });
    expect((await client.json(conflict)).error.code).toBe('IMPORT_CONFLICT');
    const done = await client.json(await client.post('/imports', { ...body, batchIndex: 1, records: [qso()] }));
    expect(done.import).toMatchObject({ status: 'completed', batchesReceived: [0, 1], recordsAccepted: 3 });
    const status = await client.json(await client.get(`/imports/${done.import.id}`));
    expect(status.status).toBe('completed');
    const history = await client.json(await client.get('/me/imports'));
    expect(history.imports[0].id).toBe(done.import.id);
  });

  it('processes QSOs chronologically regardless of upload order (late earlier imports)', async () => {
    const { client, rules, machines } = await setup();
    await env.DB.prepare("UPDATE games SET rules_json = json_set(rules_json, '$.qsoAllowance', 2) WHERE id = '2026-11'").run();
    const tank = machines.find((m) => m.type === 'tank')!;
    const miss = emptyCells(rules, machines)[0]!;
    await client.post(
      '/imports',
      importBody([qso({ day: 10, grid: squareOf(tank.cells[0]!, rules) }), qso({ day: 11, grid: squareOf(tank.cells[1]!, rules) })]),
    );
    let state = await client.json(await client.get('/me/games/2026-11'));
    expect(state.counters.score).toBe(7);
    // An earlier miss arrives later: it now consumes allowance first.
    await client.post('/imports', importBody([qso({ day: 1, grid: squareOf(miss, rules) })]));
    state = await client.json(await client.get('/me/games/2026-11'));
    expect(state.counters).toMatchObject({ eligibleQsos: 3, consumedQsos: 2, score: 1, machinesDestroyed: 0 });
  });

  it('replace mode removes contacts absent from the corrected log', async () => {
    const { client } = await setup();
    const keep = qso({ day: 2, call: 'DL1KEEP', grid: 'JO40' });
    const drop = qso({ day: 3, call: 'DL1DROP', grid: 'JO31' });
    await client.post('/imports', importBody([keep, drop]));
    const res = await client.json(await client.post('/imports', importBody([keep], { mode: 'replace', scopes: ['2026-11'] })));
    expect(res.import).toMatchObject({ status: 'completed', recordsRemoved: 1, scopes: ['2026-11'] });
    const qsos = await client.json(await client.get('/me/qsos?game=2026-11'));
    expect(qsos.qsos.map((q: { workedCallsign: string }) => q.workedCallsign)).toEqual(['DL1KEEP']);
    expect((await client.post('/imports', importBody([keep], { mode: 'replace' }))).status).toBe(400);
  });

  it('enforces month boundaries, grace periods and future timestamps', async () => {
    const { client } = await register('M0MONTH', Date.UTC(2026, 11, 2, 12) / 1000); // 2 Dec, Nov in grace
    const lastSecondNov = qso({ month: '202611', day: 30, time: '235959' });
    const firstSecondDec = qso({ month: '202612', day: 1, time: '000000' });
    const october = qso({ month: '202610', day: 15 });
    const future = qso({ month: '202612', day: 20 });
    const res = await client.json(await client.post('/imports', importBody([lastSecondNov, firstSecondDec, october, future])));
    expect(res.batch).toMatchObject({ accepted: 2, rejected: 2 });
    expect(res.rejections.map((r: { code: string }) => r.code).sort()).toEqual(['INVALID_DATETIME', 'OUTSIDE_OPEN_GAMES']);
    expect(res.import.affectedScopes).toEqual(['2026-11', '2026-12']);
    // After the grace period November is closed for imports.
    client.now = Date.UTC(2026, 11, 4, 0, 0, 1) / 1000;
    const late = await client.json(await client.post('/imports', importBody([qso({ month: '202611', day: 29 })])));
    expect(late.rejections).toEqual([{ index: -1, code: 'OUTSIDE_OPEN_GAMES' }]);
  });

  it('accepts any mode by default, rejects other stations and accepts approved aliases', async () => {
    const { client } = await setup('M0STA');
    const me = await client.json(await client.get('/auth/me'));
    await env.DB.prepare("INSERT INTO player_aliases (player_id, callsign, created_at) VALUES (?1, 'GB2STA', 0)").bind(me.principal.playerId).run();
    const records = [
      { ...qso(), mode: 'FT4' },
      { ...qso(), mode: 'MFSK', submode: 'FT8' },
      qso({ station: 'G4OTHER' }),
      qso({ station: 'M0STA/P' }),
      qso({ station: 'GB2STA' }),
    ];
    const res = await client.json(await client.post('/imports', importBody(records)));
    expect(res.batch).toMatchObject({ accepted: 4, rejected: 1 });
    expect(res.rejections).toEqual([{ index: 2, code: 'STATION_MISMATCH' }]);
    const modes = await env.DB.prepare('SELECT mode FROM qsos WHERE player_id = ?1 ORDER BY mode').bind(me.principal.playerId).all<{ mode: string }>();
    expect(modes.results.map((r) => r.mode)).toEqual(['FT4', 'FT8', 'FT8', 'FT8']);
  });

  it('stores only bands the month counts when its rules restrict them', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
      .bind(JSON.stringify({ ...DEFAULT_RULES, bands: ['20m'] }))
      .run();
    clearSettingsCache();
    const { client } = await setup('M0BND');
    const res = await client.json(await client.post('/imports', importBody([qso({ band: '20m' }), qso({ band: '40m' })])));
    expect(res.batch).toMatchObject({ accepted: 1, rejected: 1 });
    expect(res.rejections).toEqual([{ index: -1, code: 'BAND_NOT_ALLOWED' }]);
    clearSettingsCache();
  });

  it('stores only modes the month counts when its rules restrict them', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
      .bind(JSON.stringify({ ...DEFAULT_RULES, modes: ['FT8'] }))
      .run();
    clearSettingsCache();
    const { client } = await setup('M0MOD');
    const res = await client.json(await client.post('/imports', importBody([qso(), { ...qso(), mode: 'SSB' }])));
    expect(res.batch).toMatchObject({ accepted: 1, rejected: 1 });
    expect(res.rejections).toEqual([{ index: -1, code: 'MODE_NOT_ALLOWED' }]);
    clearSettingsCache();
  });

  it('bounds batch size and validates the envelope', async () => {
    const { client } = await setup();
    const tooMany = Array.from({ length: 501 }, () => qso());
    expect((await client.post('/imports', importBody(tooMany))).status).toBe(400);
    expect((await client.post('/imports', { ...importBody([qso()]), batchIndex: 5 })).status).toBe(400);
    expect((await client.post('/imports', { ...importBody([qso()]), importToken: 'x' })).status).toBe(400);
  });

  it('keeps players isolated: one player cannot see another player’s imports', async () => {
    const a = await setup('M0AAA');
    const done = await a.client.json(await a.client.post('/imports', importBody([qso()])));
    const { client: b } = await register('M0BBB');
    expect((await b.get(`/imports/${done.import.id}`)).status).toBe(404);
    expect((await b.json(await b.get('/me/qsos?game=2026-11'))).total).toBe(0);
  });

  it('exports personal data and records deletion requests', async () => {
    const { client } = await setup('M0GDPR');
    await client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    const exp = await client.get('/me/export');
    expect(exp.headers.get('Content-Disposition')).toContain('attachment');
    const data = await client.json(exp);
    expect(data.player.callsign).toBe('M0GDPR');
    expect(data.qsos).toHaveLength(1);
    expect(JSON.stringify(data)).not.toMatch(/verifier|token_hash/);
    const del = await client.post('/me/deletion-request', {});
    expect(del.status).toBe(200);
    const row = await env.DB.prepare("SELECT deletion_requested_at FROM players WHERE callsign = 'M0GDPR'").first<{ deletion_requested_at: number }>();
    expect(row!.deletion_requested_at).toBe(NOV_15);
  });

  it('rebuilds a player result deterministically on request', async () => {
    const { client } = await setup('M0REB');
    await client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    await env.DB.prepare('UPDATE game_results SET score = 999').run();
    const r = await client.json(await client.post('/me/games/2026-11/rebuild', {}));
    expect(r).toMatchObject({ rebuilt: true });
    const lb = await client.json(await client.get('/games/2026-11/leaderboard'));
    expect(lb.entries[0].score).toBe(r.score);
    expect(r.score).not.toBe(999);
  });

  it('limits rebuilds to 10 an hour per player, including simultaneous requests', async () => {
    const { client } = await setup('M0RBL');
    const burst = await Promise.all(Array.from({ length: 12 }, () => client.post('/me/games/2026-11/rebuild', {})));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(10);
    const refused = burst.find((r) => r.status === 429)!;
    expect((await client.json(refused)).error.code).toBe('RATE_LIMITED');
    expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    // Another player is unaffected; the next hour's window starts afresh.
    const { client: other } = await register('M0RBM');
    expect((await other.post('/me/games/2026-11/rebuild', {})).status).toBe(200);
    client.now += 3600;
    expect((await client.post('/me/games/2026-11/rebuild', {})).status).toBe(200);
  });

  it('a replace names 1–3 month ids as scopes; a merge names none (spec 011, D4)', async () => {
    const { client } = await setup('M0SCO');
    const bad = async (extra: Record<string, unknown>) => client.json(await client.post('/imports', { ...importBody([qso()]), ...extra }));
    for (const extra of [
      { mode: 'replace', scopes: ['November'] },
      { mode: 'replace', scopes: ['2026-08', '2026-09', '2026-10', '2026-11'] },
      { mode: 'merge', scopes: ['2026-11'] },
    ]) {
      const r = await bad(extra);
      expect(r.error.code, JSON.stringify(extra)).toBe('VALIDATION_FAILED');
      expect(r.error.details.field).toBe('scopes');
    }
  });

  it('a replace naming a month that is not open is refused before anything is stored', async () => {
    const { client } = await setup('M0SHUT');
    const res = await client.post('/imports', importBody([qso()], { importToken: 'shut-month-1', mode: 'replace', scopes: ['2026-01'] }));
    expect(res.status).toBe(409);
    expect((await client.json(res)).error.code).toBe('GAME_NOT_OPEN');
    const history = await client.json(await client.get('/me/imports'));
    expect(history.imports).toEqual([]);
  });

  it('accepts the optional fields of the shared record format and ignores them (D8)', async () => {
    const { client } = await setup('M0EXT');
    const res = await client.json(await client.post('/imports', importBody([{ ...qso({ grid: 'JO20' }), potaRef: 'GB-0001', satName: 'QO-100' } as never])));
    expect(res.batch).toMatchObject({ accepted: 1, rejected: 0 });
  });

  it('concurrent first batches of one upload both count (D7)', async () => {
    const { client } = await setup('M0RACE');
    const body = importBody([qso()], { importToken: 'race-token-1', batchCount: 2 });
    const [a, b] = await Promise.all([client.post('/imports', body), client.post('/imports', { ...body, batchIndex: 1, records: [qso()] })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const history = await client.json(await client.get('/me/imports'));
    expect(history.imports).toHaveLength(1);
    expect(history.imports[0]).toMatchObject({ status: 'completed', batchesReceived: [0, 1], recordsAccepted: 2 });
  });
});
