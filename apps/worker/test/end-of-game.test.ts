/** End-of-game moments through the Worker (spec 014, ADR-0023). */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@war-machines/game-engine';
import type { GameRules, MonthSummary } from '@war-machines/shared';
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

const shotsJson = async () =>
  (await env.DB.prepare("SELECT shots_json FROM game_results WHERE game_id = '2026-11'").all<{ shots_json: string | null }>()).results.map((r) => r.shots_json);

describe('end-of-game moments: player state', () => {
  afterEach(() => clearSettingsCache());

  it("best contact: the contact that destroyed the player's first machine, else their first hit; only on their own board", async () => {
    const p = await register('M0BST');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    const other = machines.find((m) => m.type !== 'tank')!;
    const miss = emptyCells(rules, machines)[0]!;

    let me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.bestContact).toBeNull();

    await p.client.post(
      '/imports',
      importBody([qso({ day: 2, call: 'F5MISS', grid: squareOf(miss, rules) }), qso({ day: 3, call: 'DL1HIT', grid: squareOf(other.cells[0]!, rules) })]),
    );
    me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.bestContact).toEqual({ workedCallsign: 'DL1HIT', square: squareOf(other.cells[0]!, rules), at: expect.stringMatching(/^2026-11-03T/) });

    await p.client.post(
      '/imports',
      importBody([
        qso({ day: 4, call: 'DL2TNK', grid: squareOf(tank.cells[0]!, rules) }),
        qso({ day: 5, call: 'DL3DES', grid: squareOf(tank.cells[1]!, rules) }),
      ]),
    );
    me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.bestContact).toEqual({
      workedCallsign: 'DL3DES',
      square: squareOf(tank.cells[1]!, rules),
      at: expect.stringMatching(/^2026-11-05T/),
      machineName: me.destroyed[0].name,
    });

    // Another player's board never carries it, nor any worked callsign.
    const later = await finalise();
    const text = await (await later.get('/games/2026-11/players/M0BST')).text();
    expect(text).not.toMatch(/bestContact|DL1HIT|DL2TNK|DL3DES|F5MISS/);
  });

  it('fleetDestroyedAt: null until every machine is destroyed, then the time of the destroying contact', async () => {
    const p = await register('M0ALL');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const cells = machines.flatMap((m) => m.cells);
    const last = cells.pop()!;
    await p.client.post('/imports', importBody(cells.map((c, i) => qso({ day: 2 + (i % 10), grid: squareOf(c, rules) }))));
    let me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.fleetDestroyedAt).toBeNull();
    await p.client.post('/imports', importBody([qso({ day: 14, time: '183000', grid: squareOf(last, rules) })]));
    me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.fleetDestroyedAt).toBe('2026-11-14T18:30:00Z');
    expect(me.achievements).toContain('fleet_destroyed');
  });

  it('armoured month: the fleet counts as destroyed only once every square has all its hits', async () => {
    await month({ armour: 2 });
    const p = await register('M0ARF');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const cells = machines.flatMap((m) => m.cells);
    await p.client.post('/imports', importBody(cells.map((c, i) => qso({ day: 2 + (i % 10), call: `DL${i}AA`, grid: squareOf(c, rules) }))));
    expect((await p.client.json(await p.client.get('/me/games/2026-11'))).fleetDestroyedAt).toBeNull();
    await p.client.post('/imports', importBody(cells.map((c, i) => qso({ day: 12 + (i % 3), call: `DL${i}BB`, grid: squareOf(c, rules) }))));
    expect((await p.client.json(await p.client.get('/me/games/2026-11'))).fleetDestroyedAt).not.toBeNull();
  });

  it('hidden fleet: fleetDestroyedAt is set the same way and fleetStatus still lists only destroyed machines', async () => {
    await month({ hideFleet: true });
    const p = await register('M0HID');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const first = machines[0]!;
    await p.client.post('/imports', importBody(first.cells.map((c, i) => qso({ day: 2 + i, grid: squareOf(c, rules) }))));
    let me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.fleetDestroyedAt).toBeNull();
    expect(me.fleetStatus).toHaveLength(1);
    const rest = machines.slice(1).flatMap((m) => m.cells);
    await p.client.post('/imports', importBody(rest.map((c, i) => qso({ day: 5 + (i % 10), grid: squareOf(c, rules) }))));
    me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.fleetDestroyedAt).not.toBeNull();
    expect(me.fleetStatus.every((m: { destroyed: boolean }) => m.destroyed)).toBe(true);
  });

  it('lastUploadAt: the latest completed upload by the player, null with none', async () => {
    const p = await register('M0UPL');
    await p.client.get('/games/current');
    expect((await p.client.json(await p.client.get('/me/games/2026-11'))).lastUploadAt).toBeNull();
    await p.client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    const me = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(me.lastUploadAt).toBe(new Date(p.client.now * 1000).toISOString().replace('.000Z', 'Z'));
  });

  it('committedAt: when the fleet commitment was published', async () => {
    const c = new Client();
    const g = await c.json(await c.get('/games/current'));
    const row = await env.DB.prepare("SELECT created_at FROM games WHERE id = '2026-11'").first<{ created_at: number }>();
    expect(g.committedAt).toBe(new Date(row!.created_at * 1000).toISOString().replace('.000Z', 'Z'));
    expect((await c.json(await c.get('/games/2026-11'))).committedAt).toBe(g.committedAt);
  });
});

describe('end-of-game moments: team and first-come months', () => {
  afterEach(() => clearSettingsCache());

  it('credits the destroying player, tells everyone when the fleet fell, and lists the honour roll in the summary', async () => {
    await month({ hitMode: 'team' });
    const a = await register('M0TA');
    const b = await register('M0TB');
    const c = await register('M0TC');
    const idle = await register('M0TI');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const miss = emptyCells(rules, machines)[0]!;
    const [m0, m1, ...others] = machines;
    await a.client.post('/imports', importBody(m0!.cells.map((x, i) => qso({ day: 2 + i, call: `DL${i}A`, grid: squareOf(x, rules) }))));
    await b.client.post('/imports', importBody(m1!.cells.map((x, i) => qso({ day: 4 + i, call: `DL${i}B`, grid: squareOf(x, rules) }))));
    await idle.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(miss, rules) })]));
    const rest = others.flatMap((m) => m.cells);
    await c.client.post('/imports', importBody(rest.map((x, i) => qso({ day: 8 + (i % 6), call: `DL${i}C`, grid: squareOf(x, rules) }))));

    for (const p of [a, b, c, idle]) {
      const me = await p.client.json(await p.client.get('/me/games/2026-11'));
      expect(me.fleetDestroyedAt).not.toBeNull();
      const by = Object.fromEntries(me.destroyed.map((d: { ordinal: number; destroyedBy: string }) => [d.ordinal, d.destroyedBy]));
      expect(by[m0!.ordinal]).toBe('M0TA');
      expect(by[m1!.ordinal]).toBe('M0TB');
      for (const m of others) expect(by[m.ordinal]).toBe('M0TC');
    }

    const later = await finalise();
    const res = await later.get('/games/2026-11/summary');
    const text = await res.text();
    expect(text).not.toMatch(/DL\dA|DL\dB|DL\dC/);
    const s = JSON.parse(text) as MonthSummary;
    expect(s.fleetDestroyed?.by).toEqual(['M0TA', 'M0TB', 'M0TC']);
    expect(s.fleetDestroyed?.at).toMatch(/^2026-11-/);
  });

  it('individual months have no fleet-destroyed entry in the summary', async () => {
    const p = await register('M0IND');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    await p.client.post('/imports', importBody(machines.flatMap((m) => m.cells).map((x, i) => qso({ day: 2 + (i % 10), grid: squareOf(x, rules) }))));
    const s = await (await finalise()).json<MonthSummary>(await new Client(DEC_10).get('/games/2026-11/summary'));
    expect(s.fleetDestroyed).toBeNull();
  });

  it('first come, first served: destroyedBy names the claimant', async () => {
    await month({ hitMode: 'shared' });
    const a = await register('M0SA');
    const b = await register('M0SB');
    await a.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    await a.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) })]));
    await b.client.post('/imports', importBody([qso({ day: 3, grid: squareOf(tank.cells[1]!, rules) })]));
    const me = await a.client.json(await a.client.get('/me/games/2026-11'));
    expect(me.destroyed).toEqual([expect.objectContaining({ ordinal: tank.ordinal, destroyedBy: 'M0SB' })]);
    expect(me.fleetDestroyedAt).toBeNull();
  });
});

describe('end-of-game moments: month in numbers', () => {
  afterEach(() => clearSettingsCache());

  it('saves a shot record with each result while the month is open, builds the summary at finalisation, then clears the records', async () => {
    const p = await register('M0SUM');
    const q = await register('M0SUQ');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    const [miss1, miss2] = emptyCells(rules, machines).filter((c) => rules.mask.cells[c] === '1');
    await p.client.post(
      '/imports',
      importBody([
        qso({ day: 2, grid: squareOf(miss1!, rules) }),
        qso({ day: 3, grid: squareOf(tank.cells[0]!, rules) }),
        qso({ day: 4, grid: squareOf(tank.cells[1]!, rules) }),
      ]),
    );
    await q.client.post('/imports', importBody([qso({ day: 1, grid: squareOf(miss1!, rules) }), qso({ day: 5, grid: squareOf(miss2!, rules) })]));
    const open = await shotsJson();
    expect(open.every((s) => s !== null)).toBe(true);
    expect(JSON.parse(open[0]!)).toHaveProperty('s');

    const anon = new Client();
    expect((await anon.get('/games/2026-11/summary')).status).toBe(403);

    // Two requests finalise at once: one summary row.
    const [r1, r2] = await Promise.all([new Client(DEC_10).get('/games/2026-11'), new Client(DEC_10).get('/games/2026-11/leaderboard')]);
    expect([r1.status, r2.status]).toEqual([200, 200]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM game_summaries WHERE game_id = '2026-11'").first<{ n: number }>())!.n).toBe(1);
    expect((await shotsJson()).every((s) => s === null)).toBe(true);

    const later = new Client(DEC_10);
    const res = await later.get('/games/2026-11/summary');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600');
    const s = await later.json<MonthSummary>(res);
    const eligible = [...rules.mask.cells].filter((c) => c === '1').length;
    expect(s).toMatchObject({
      gameId: '2026-11',
      players: 2,
      averageScore: (2 + rules.scoring.destroyBonus + 0) / 2,
      squaresNeverPlayed: eligible - 4,
      mostShot: { square: squareOf(miss1!, rules), players: 2 },
      firstHit: { callsign: 'M0SUM', at: expect.stringMatching(/^2026-11-03T/), square: squareOf(tank.cells[0]!, rules) },
      fleetDestroyed: null,
    });
    // Some machine was never found by anyone.
    expect(s.longestSurvivor).toMatchObject({ neverFound: true });

    // Retention deletes old contacts: the summary does not change.
    await env.DB.prepare("DELETE FROM qsos WHERE game_id = '2026-11'").run();
    expect(await later.json(await later.get('/games/2026-11/summary'))).toEqual(s);
  });

  it('a player deleted after finalisation shows as "Deleted player" and their callsign is kept nowhere', async () => {
    const p = await register('M0GONE');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    await p.client.post('/imports', importBody([qso({ grid: squareOf(machines[0]!.cells[0]!, rules) })]));
    const later = await finalise();
    expect((await later.json<MonthSummary>(await later.get('/games/2026-11/summary'))).firstHit?.callsign).toBe('M0GONE');
    await env.DB.prepare("UPDATE players SET status = 'deleted', callsign = 'DELETED-' || id WHERE callsign = 'M0GONE'").run();
    const text = await (await later.get('/games/2026-11/summary')).text();
    expect(JSON.parse(text).firstHit.callsign).toBe('Deleted player');
    expect(text).not.toContain('M0GONE');
    const stored = await env.DB.prepare("SELECT summary_json FROM game_summaries WHERE game_id = '2026-11'").first<{ summary_json: string }>();
    expect(stored!.summary_json).not.toContain('M0GONE');
  });

  it('a month finalised before summaries existed gets one with only the player count and average', async () => {
    const p = await register('M0OLD');
    await p.client.get('/games/current');
    // A certain miss: the fleet is random, so a fixed grid would sometimes be a hit (average > 0).
    const { rules, machines } = await secretFleet('2026-11');
    await p.client.post('/imports', importBody([qso({ grid: squareOf(emptyCells(rules, machines)[0]!, rules) })]));
    await finalise();
    await env.DB.prepare("DELETE FROM game_summaries WHERE game_id = '2026-11'").run();
    const s = await new Client(DEC_10).json<MonthSummary>(await new Client(DEC_10).get('/games/2026-11/summary'));
    expect(s).toEqual({
      gameId: '2026-11',
      players: 1,
      averageScore: 0,
      squaresNeverPlayed: null,
      mostShot: null,
      firstHit: null,
      longestSurvivor: null,
      fleetDestroyed: null,
    });
  });

  it('follows the leaderboard visibility setting', async () => {
    const p = await register('M0VIS');
    await p.client.get('/games/current');
    await p.client.post('/imports', importBody([qso({ grid: 'JO20' })]));
    await finalise();
    await setting('leaderboard.visibility', 'members');
    expect((await new Client(DEC_10).get('/games/2026-11/summary')).status).toBe(401);
    p.client.now = DEC_10;
    const res = await p.client.get('/games/2026-11/summary');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('private, max-age=30');
  });

  it('unrevealed fleet: no public route names a machine square, a worked station or keeps shot records (Constitution V, VI)', async () => {
    await month({ revealFleetOnCompletion: false });
    const p = await register('M0SEC');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const machineSquares = machines.flatMap((m) => m.cells).map((c) => squareOf(c, rules));
    await p.client.post('/imports', importBody(machines[0]!.cells.map((c, i) => qso({ day: 2 + i, call: `OK${i}SEC`, grid: squareOf(c, rules) }))));
    await finalise();
    const anon = new Client(DEC_10);
    for (const path of ['/games/2026-11', '/games/2026-11/leaderboard', '/games/2026-11/summary', '/games/history', '/games/2026-11/rules']) {
      const text = await (await anon.get(path)).text();
      for (const sq of machineSquares) expect(text, path).not.toContain(`"${sq}"`);
      expect(text, path).not.toMatch(/OK\dSEC/);
      expect(text, path).not.toMatch(/"cells":\s*\[\s*\d/);
    }
    const s = await anon.json<MonthSummary>(await anon.get('/games/2026-11/summary'));
    expect(s.mostShot).toBeNull();
    expect(s.longestSurvivor).toBeNull();
    expect(s.firstHit).not.toHaveProperty('square');
    const kept = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM game_results r JOIN games g ON g.id = r.game_id WHERE g.finalised_at IS NOT NULL AND r.shots_json IS NOT NULL',
    ).first<{ n: number }>();
    expect(kept!.n).toBe(0);
  });
});
