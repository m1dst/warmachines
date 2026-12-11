/** Battle certificates through the Worker (spec 016, ADR-0026). */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RULES, parseCertificateRecord } from '@war-machines/game-engine';
import type { CertificateResponse, GameRules, LeaderboardResponse, MyCertificatesResponse } from '@war-machines/shared';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, emptyCells, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

const DEC_10 = Date.UTC(2026, 11, 10, 12) / 1000;

async function month(extra: Partial<GameRules>) {
  await env.DB.prepare("INSERT INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
    .bind(JSON.stringify({ ...DEFAULT_RULES, ...extra }))
    .run();
  clearSettingsCache();
}

async function setting(key: string, value: unknown) {
  await env.DB.prepare('INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES (?1, ?2, 0)').bind(key, JSON.stringify(value)).run();
  clearSettingsCache();
}

const finalise = async () => {
  const later = new Client(DEC_10);
  await later.get('/games/2026-11');
  return later;
};

const cert = async (client: Client, callsign: string) =>
  client.json<CertificateResponse>(await client.get(`/games/2026-11/certificates/${encodeURIComponent(callsign)}`));

const records = async () =>
  (
    await env.DB.prepare(
      "SELECT p.callsign, r.certificate_json, r.shots_json FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = '2026-11'",
    ).all<{
      callsign: string;
      certificate_json: string | null;
      shots_json: string | null;
    }>()
  ).results;

/** Three players: M0ONE destroys a machine, M0TWO hits once, M0THR only misses. */
async function threePlayers() {
  const one = await register('M0ONE');
  const two = await register('M0TWO');
  const thr = await register('M0THR');
  await one.client.get('/games/current');
  const { rules, machines } = await secretFleet('2026-11');
  const tank = machines.find((m) => m.type === 'tank')!;
  const other = machines.find((m) => m.type !== 'tank')!;
  const [miss1, miss2] = emptyCells(rules, machines);
  await one.client.post(
    '/imports',
    importBody([
      qso({ day: 2, call: 'F5AAA', grid: squareOf(miss1!, rules) }),
      ...tank.cells.map((c, i) => qso({ day: 3 + i, call: `DL${i}TNK`, grid: squareOf(c, rules) })),
    ]),
  );
  await two.client.post('/imports', importBody([qso({ day: 4, call: 'F5BBB', grid: squareOf(other.cells[0]!, rules) })]));
  await thr.client.post('/imports', importBody([qso({ day: 5, call: 'F5CCC', grid: squareOf(miss2!, rules) })]));
  return { one, two, thr, rules, machines, tank, other, miss1: miss1!, miss2: miss2! };
}

describe('certificates: records stored at finalisation', () => {
  afterEach(() => clearSettingsCache());

  it('finalising stores a certificate record for every ranked player and clears the shot records', async () => {
    const { tank } = await threePlayers();
    await finalise();
    const rows = await records();
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.shots_json).toBeNull();
      expect(parseCertificateRecord(r.certificate_json)).not.toBeNull();
    }
    const one = parseCertificateRecord(rows.find((r) => r.callsign === 'M0ONE')!.certificate_json)!;
    expect(one.h).toEqual([...tank.cells].sort((a, b) => a - b));
    expect(one.d).toHaveLength(1);
    expect(one.b?.[1]).toBe(tank.ordinal);
    // No worked station, and no time for the miss.
    expect(JSON.stringify(rows)).not.toMatch(/F5AAA|DL\dTNK/);
  });
});

describe('certificates: GET /games/:id/certificates/:callsign', () => {
  afterEach(() => clearSettingsCache());

  it('matches the final standings, with medal, victory and a stable number and path', async () => {
    const { tank } = await threePlayers();
    const anon = await finalise();
    const lb = await anon.json<LeaderboardResponse>(await anon.get('/games/2026-11/leaderboard'));
    for (const e of lb.entries) {
      const c = await cert(anon, e.callsign);
      expect(c).toMatchObject({
        callsign: e.callsign,
        rank: e.rank,
        operators: 3,
        tied: false,
        score: e.score,
        hits: e.hits,
        uniqueShots: e.uniqueShots,
        machinesDestroyed: e.machinesDestroyed,
        consumedQsos: e.consumedQsos,
        qsosToFinalScore: e.qsosToFinalScore,
        achievements: e.achievements,
        medal: (['gold', 'silver', 'bronze'] as const)[e.rank! - 1],
        victory: e.rank === 1,
        path: `/certificates/2026-11/${e.callsign}`,
      });
      expect(c.number).toMatch(/^WM-2611-[0-9A-HJKMNP-TV-Z]{8}$/);
      expect((await cert(anon, e.callsign)).number).toBe(c.number);
      expect(c.game.id).toBe('2026-11');
      expect(c.fleetSize).toBe(c.game.rules.fleet.length);
    }
    const numbers = await Promise.all(lb.entries.map(async (e) => (await cert(anon, e.callsign)).number));
    expect(new Set(numbers).size).toBe(3);

    const one = await cert(anon, 'm0one');
    expect(one.callsign).toBe('M0ONE');
    expect(one.details!.destroyed).toEqual([{ type: 'tank', name: expect.any(String), at: expect.stringMatching(/^2026-11-0\dT/) }]);
    expect(one.details!.bestShot).toMatchObject({ machineName: one.details!.destroyed[0]!.name, at: one.details!.destroyed[0]!.at });
    expect(one.details!.bestShot!.square).toBeDefined();
    const board = one.details!.board!;
    expect(board.cells).toHaveLength(board.cols * board.rows);
    for (const c of tank.cells) expect(board.cells[c]).toBe('#');
    expect(board.cells).toContain('o');
    expect(board.unfound.map((u) => u.name)).not.toContain(one.details!.destroyed[0]!.name);
    expect(one.clubAverage).toEqual(expect.any(Number));

    const thr = await cert(anon, 'M0THR');
    expect(thr.details!.bestShot).toBeNull();
    expect(thr.details!.destroyed).toEqual([]);
  });

  it('marks tied players and shares the medal', async () => {
    const a = await register('M0TIA');
    const b = await register('M0TIB');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const [x, y] = emptyCells(rules, machines);
    await a.client.post('/imports', importBody([qso({ day: 2, time: '120000', grid: squareOf(x!, rules) })]));
    await b.client.post('/imports', importBody([qso({ day: 2, time: '120000', grid: squareOf(y!, rules) })]));
    const anon = await finalise();
    for (const call of ['M0TIA', 'M0TIB']) expect(await cert(anon, call)).toMatchObject({ rank: 1, tied: true, medal: 'gold', victory: true });
  });

  it('serves portable callsigns from the standings, URL-encoded', async () => {
    await threePlayers();
    await finalise();
    await env.DB.prepare("UPDATE game_results SET display_callsign = 'DL/M0ONE/P' WHERE player_id = (SELECT id FROM players WHERE callsign = 'M0ONE')").run();
    const anon = new Client(DEC_10);
    const res = await anon.get('/games/2026-11/certificates/DL%2FM0ONE%2FP');
    expect(res.status).toBe(200);
    expect((await anon.json<CertificateResponse>(res)).path).toBe('/certificates/2026-11/DL%2FM0ONE%2FP');
  });

  it('team months: everyone credited with a hit gets "fleet destroyed together"', async () => {
    await month({ hitMode: 'team' });
    const a = await register('M0TA');
    const b = await register('M0TB');
    const idle = await register('M0TI');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const [first, ...rest] = machines;
    await a.client.post('/imports', importBody(first!.cells.map((x, i) => qso({ day: 2 + i, grid: squareOf(x, rules) }))));
    await b.client.post('/imports', importBody(rest.flatMap((m) => m.cells).map((x, i) => qso({ day: 4 + (i % 6), grid: squareOf(x, rules) }))));
    await idle.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(emptyCells(rules, machines)[0]!, rules) })]));
    const anon = await finalise();
    expect((await cert(anon, 'M0TA')).fleetDestroyedTogether).toEqual({ at: expect.stringMatching(/^2026-11-/) });
    expect((await cert(anon, 'M0TB')).fleetDestroyedTogether).toEqual({ at: expect.stringMatching(/^2026-11-/) });
    expect((await cert(anon, 'M0TI')).fleetDestroyedTogether).toBeNull();
  });
});

describe('certificates: hidden information and access', () => {
  afterEach(() => clearSettingsCache());

  it('unrevealed fleet: no board, no square, no fleet cell and no worked station (Constitution V)', async () => {
    await month({ revealFleetOnCompletion: false });
    const { rules, machines } = await threePlayers();
    const anon = await finalise();
    const machineSquares = machines.flatMap((m) => m.cells).map((c) => squareOf(c, rules));
    for (const call of ['M0ONE', 'M0TWO', 'M0THR']) {
      const res = await anon.get(`/games/2026-11/certificates/${call}`);
      const text = await res.text();
      const c = JSON.parse(text) as CertificateResponse;
      expect(c.details!.board).toBeNull();
      if (c.details!.bestShot) expect(c.details!.bestShot).not.toHaveProperty('square');
      for (const sq of machineSquares) expect(text, call).not.toContain(`"${sq}"`);
      expect(text).not.toMatch(/"cells":\s*\[\s*\d/);
      expect(text).not.toMatch(/F5AAA|F5BBB|F5CCC|DL\dTNK/);
    }
    // The machine destroyed is still named: the fleet's make-up is public once final (ADR-0021).
    expect((await cert(anon, 'M0ONE')).details!.destroyed).toHaveLength(1);
  });

  it('revealed fleet: never a worked station', async () => {
    await threePlayers();
    const anon = await finalise();
    for (const call of ['M0ONE', 'M0TWO', 'M0THR']) {
      expect(await (await anon.get(`/games/2026-11/certificates/${call}`)).text()).not.toMatch(/F5AAA|F5BBB|F5CCC|DL\dTNK|workedCallsign/);
    }
  });

  it('refuses battles that are not final, unranked callsigns and deleted players', async () => {
    const { one } = await threePlayers();
    const res = await one.client.get('/games/2026-11/certificates/M0ONE');
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN');
    const anon = await finalise();
    expect((await anon.get('/games/2026-11/certificates/M0NOBODY')).status).toBe(404);
    await env.DB.prepare("UPDATE players SET status = 'deleted', callsign = 'DELETED-' || id WHERE callsign = 'M0TWO'").run();
    expect((await anon.get('/games/2026-11/certificates/M0TWO')).status).toBe(404);
    expect((await anon.get('/games/2026-11/certificates/Deleted%20player')).status).toBe(404);
  });

  it('follows the leaderboard visibility setting, and is cached publicly otherwise', async () => {
    const { one } = await threePlayers();
    const anon = await finalise();
    const pub = await anon.get('/games/2026-11/certificates/M0ONE');
    expect(pub.headers.get('Cache-Control')).toBe('public, max-age=3600');
    await setting('leaderboard.visibility', 'members');
    expect((await new Client(DEC_10).get('/games/2026-11/certificates/M0ONE')).status).toBe(401);
    one.client.now = DEC_10;
    const res = await one.client.get('/games/2026-11/certificates/M0TWO');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=30');
  });
});

describe('certificates: battles finalised before this feature', () => {
  afterEach(() => clearSettingsCache());

  it('builds the record once on first request from the contacts still kept', async () => {
    const { tank } = await threePlayers();
    const anon = await finalise();
    await env.DB.prepare("UPDATE game_results SET certificate_json = NULL WHERE game_id = '2026-11'").run();
    const c = await cert(anon, 'M0ONE');
    expect(c.details!.destroyed).toHaveLength(1);
    for (const x of tank.cells) expect(c.details!.board!.cells[x]).toBe('#');
    const stored = (await records()).find((r) => r.callsign === 'M0ONE')!;
    expect(parseCertificateRecord(stored.certificate_json)).not.toBeNull();
  });

  it('with the contacts removed, still gives the numbers and honours, with no details', async () => {
    await threePlayers();
    const anon = await finalise();
    await env.DB.prepare("UPDATE game_results SET certificate_json = NULL WHERE game_id = '2026-11'").run();
    await env.DB.prepare("DELETE FROM qsos WHERE game_id = '2026-11'").run();
    const c = await cert(anon, 'M0ONE');
    expect(c).toMatchObject({ rank: 1, medal: 'gold', victory: true, details: null });
    expect(c.machinesDestroyed).toBe(1);
  });
});

describe('certificates: my certificates', () => {
  afterEach(() => clearSettingsCache());

  it('lists my certificates once a battle is final, newest first, privately', async () => {
    const { two } = await threePlayers();
    // Before the battle is final there is nothing to list.
    const before = await two.client.get('/me/certificates');
    expect(before.status).toBe(200);
    expect((await two.client.json<MyCertificatesResponse>(before)).certificates).toEqual([]);
    await finalise();
    two.client.now = DEC_10;
    const res = await two.client.get('/me/certificates');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const body = await two.client.json<MyCertificatesResponse>(res);
    expect(body.certificates).toEqual([
      {
        gameId: '2026-11',
        name: 'November 2026',
        startsAt: '2026-11-01T00:00:00Z',
        endsAt: '2026-12-01T00:00:00Z',
        rank: 2,
        operators: 3,
        score: expect.any(Number),
        medal: 'silver',
        path: '/certificates/2026-11/M0TWO',
      },
    ]);
  });

  it('needs a signed-in player', async () => {
    const res = await new Client(DEC_10).get('/me/certificates');
    expect(res.status).toBe(401);
  });
});
