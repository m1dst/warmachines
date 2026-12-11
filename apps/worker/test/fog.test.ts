/**
 * Fog and thick fog through the Worker (spec 017, ADR-0027). While the fog is in force nothing a
 * player or visitor can request may contain or reveal the mask, and in thick fog nothing may reveal a
 * hit, a score, a rank or where a machine is.
 */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MASK, DEFAULT_RULES } from '@war-machines/game-engine';
import type { FogMode, GameRules } from '@war-machines/shared';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, importBody, qso, register, secretFleet, squareOf } from './helpers.js';

const DEC_10 = Date.UTC(2026, 11, 10, 12) / 1000;

async function month(extra: Partial<GameRules>) {
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
    .bind(JSON.stringify({ ...DEFAULT_RULES, ...extra }))
    .run();
  clearSettingsCache();
}

/** Every 20-character run of the mask: none may appear in a fogged response. */
const MASK_RUNS = Array.from({ length: DEFAULT_MASK.cells.length - 19 }, (_, i) => DEFAULT_MASK.cells.slice(i, i + 20));
function expectNoMask(text: string) {
  expect(text).not.toContain(DEFAULT_MASK.cells);
  expect(text).not.toContain('"blocked":true');
  for (const run of MASK_RUNS) expect(text).not.toContain(run);
}

describe('fog: rules (spec 017)', () => {
  afterEach(() => clearSettingsCache());

  it.each<FogMode>(['fog', 'thick'])('%s: the mask and rules hash are withheld until the month is final', async (mode) => {
    await month({ fog: mode });
    const anon = new Client();
    for (const path of ['/games/current', '/games/2026-11', '/games/2026-11/rules']) {
      const res = await anon.get(path);
      const text = await res.text();
      const body = JSON.parse(text);
      expect(body.rules.mask).toBeNull();
      expect(body.rules.fog).toBe(mode);
      expect(body.rulesHash).toBeNull();
      if (path !== '/games/2026-11/rules') expect(body.fog).toBe(mode);
      expectNoMask(text);
    }

    // Final: the mask and the hash are public again, and the fog has cleared.
    const later = new Client(DEC_10);
    const done = await later.json(await later.get('/games/2026-11'));
    expect(done.state).toBe('completed');
    expect(done.rules.mask.cells).toBe(DEFAULT_MASK.cells);
    expect(done.rules.fog).toBe(mode);
    expect(done.fog).toBeNull();
    expect(done.rulesHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('game.defaultRules with "fog": "thick" makes the next month thick-foggy; "fog": true is ignored', async () => {
    await month({ fog: 'thick' });
    const anon = new Client();
    expect((await anon.json(await anon.get('/games/current'))).fog).toBe('thick');
    await env.DB.prepare('DELETE FROM games').run();
    await month({ fog: true as unknown as FogMode });
    const plain = await anon.json(await anon.get('/games/current'));
    expect(plain.fog).toBeNull();
    expect(plain.rules.fog).toBeUndefined();
  });

  it('a month without fog is unchanged: mask and hash sent, fog null', async () => {
    const anon = new Client();
    const body = await anon.json(await anon.get('/games/current'));
    expect(body.fog).toBeNull();
    expect(body.rules.fog).toBeUndefined();
    expect(body.rules.mask.cells).toBe(DEFAULT_MASK.cells);
    expect(body.rulesHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

/** The same month with its fog removed from the stored rules: what players would see without fog. */
async function withoutFog(gameId: string): Promise<void> {
  await env.DB.prepare("UPDATE games SET rules_json = json_remove(rules_json, '$.fog') WHERE id = ?1").bind(gameId).run();
}

/** A player's board with the fields fog is allowed to change left out. */
function comparable(board: { game: unknown; cells: { blocked: boolean }[] } & Record<string, unknown>) {
  const { game: _g, cells, ...rest } = board;
  return { ...rest, cells: cells.map(({ blocked: _b, ...c }) => c) };
}

describe('fog: the board (spec 017, US1)', () => {
  afterEach(() => clearSettingsCache());

  it('no square is blocked, a blocked square is a plain miss, and every result is as without fog', async () => {
    await month({ fog: 'fog' });
    const p = await register('M0FOG');
    const other = await register('M0FOH');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const blocked = DEFAULT_MASK.cells.indexOf('0');
    const tank = machines.find((m) => m.type === 'tank')!;
    await p.client.post(
      '/imports',
      importBody([qso({ day: 2, grid: squareOf(blocked, rules) }), ...tank.cells.map((c, i) => qso({ day: 3 + i, grid: squareOf(c, rules) }))]),
    );
    await other.client.post('/imports', importBody([qso({ day: 2, grid: squareOf(tank.cells[0]!, rules) })]));

    const res = await p.client.get('/me/games/2026-11');
    const text = await res.text();
    const fogged = JSON.parse(text);
    expectNoMask(text);
    expect(fogged.cells.every((c: { blocked: boolean }) => c.blocked === false)).toBe(true);
    expect(fogged.cells[blocked]).toMatchObject({ state: 'miss', blocked: false });
    expect(fogged.cells[tank.cells[0]!]).toMatchObject({ state: 'destroyed', machineType: 'tank' });
    expect(fogged.counters).toMatchObject({ hits: tank.cells.length, machinesDestroyed: 1 });
    expect(fogged.game.fog).toBe('fog');
    const fogBoard = await (await new Client().get('/games/2026-11/leaderboard')).text();
    expectNoMask(fogBoard);

    // Hits, misses, scores, ranks and the leaderboard are exactly those of the month without fog.
    await withoutFog('2026-11');
    const clear = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(clear.cells[blocked].blocked).toBe(true);
    expect(comparable(fogged)).toEqual(comparable(clear));
    const clearBoard = await new Client().json(await new Client().get('/games/2026-11/leaderboard'));
    const { generatedAt: _a, ...fogLb } = JSON.parse(fogBoard);
    const { generatedAt: _b, ...clearLb } = clearBoard;
    expect(fogLb).toEqual(clearLb);
  });
});

/** Every response a player, another player and a visitor can get for the month, as text. */
type Responses = Record<'game' | 'current' | 'rules' | 'mine' | 'theirs' | 'leaderboard' | 'leaderboardSignedIn' | 'rebuild' | 'export', string>;
async function everything(p: Client, other: Client): Promise<Responses> {
  const anon = new Client();
  const strip = (t: string) => t.replace(/"(generatedAt|exportedAt)":"[^"]*"/g, '"$1":"-"');
  return {
    game: strip(await (await anon.get('/games/2026-11')).text()),
    current: strip(await (await anon.get('/games/current')).text()),
    rules: strip(await (await anon.get('/games/2026-11/rules')).text()),
    mine: strip(await (await p.get('/me/games/2026-11')).text()),
    theirs: strip(await (await other.get('/me/games/2026-11')).text()),
    leaderboard: strip(await (await anon.get('/games/2026-11/leaderboard')).text()),
    leaderboardSignedIn: strip(await (await other.get('/games/2026-11/leaderboard')).text()),
    rebuild: strip(await (await p.post('/me/games/2026-11/rebuild')).text()),
    export: strip(await (await p.get('/me/export')).text()),
  };
}

describe('thick fog: nothing reveals a hit (spec 017, US2)', () => {
  afterEach(() => clearSettingsCache());

  it.each(['individual', 'team'] as const)('%s month: only fired squares and log counts, the same whatever the fleet', async (hitMode) => {
    await month({ fog: 'thick', hideFleet: false, ...(hitMode === 'team' ? { hitMode: 'team', armour: 2 } : {}) });
    const p = await register('M0THK');
    const other = await register('M0THL');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    const blocked = DEFAULT_MASK.cells.indexOf('0');
    const sq = (c: number) => squareOf(c, rules);
    // Hits on the tank (destroying it), a repeat, a blocked square, and the other player on the tank too.
    await p.client.post(
      '/imports',
      importBody([
        ...tank.cells.map((c, i) => qso({ day: 2 + i, grid: sq(c) })),
        qso({ day: 6, grid: sq(tank.cells[0]!) }),
        qso({ day: 7, grid: sq(blocked) }),
      ]),
    );
    await other.client.post('/imports', importBody([qso({ day: 8, grid: sq(tank.cells[0]!) }), qso({ day: 9, grid: sq(tank.cells[1]!) })]));

    const before = await everything(p.client, other.client);
    const mine = JSON.parse(before.mine);
    const fired = new Set([...tank.cells, blocked]);
    for (const c of mine.cells) expect(c.state).toBe(fired.has(c.index) ? 'fired' : 'unplayed');
    expect(mine.counters).toMatchObject({
      onBoardContacts: tank.cells.length + 2,
      hits: null,
      machinesDestroyed: null,
      score: null,
      uniqueShots: null,
      duplicateSquareContacts: null,
      takenSquares: null,
    });
    expect(mine).toMatchObject({
      destroyed: [],
      achievements: [],
      rank: null,
      qsosToFinalScore: null,
      lastScoringAt: null,
      bestContact: null,
      fleetDestroyedAt: null,
    });
    expect(mine.fleetStatus.every((m: { destroyed: boolean }) => m.destroyed === false)).toBe(true);
    const lb = JSON.parse(before.leaderboard);
    expect(lb.fogged).toBe(true);
    expect(lb.entries.map((e: { callsign: string }) => e.callsign)).toEqual(['M0THK', 'M0THL']);
    expect(lb.entries[0]).toMatchObject({
      rank: null,
      score: null,
      hits: null,
      machinesDestroyed: null,
      uniqueShots: null,
      lastScoringAt: null,
      achievements: [],
      shotsFired: tank.cells.length + 2,
    });
    expect(JSON.parse(before.rebuild).score).toBeNull();
    const exported = JSON.parse(before.export);
    expect(exported.results.filter((r: { game_id: string }) => r.game_id === '2026-11')).toEqual([]);
    expect(exported.note).toContain('Results of months in thick fog are included once their fog clears.');
    for (const [name, text] of Object.entries(before)) {
      expect(text, name).not.toMatch(/"state":"(hit|miss|destroyed)"/);
      expect(text, name).not.toContain('machineName');
      expect(text, name).not.toContain('machineType');
      expect(text, name).not.toContain('hitBy');
      expect(text, name).not.toContain('claimedBy');
      expectNoMask(text);
    }

    // Move every machine to squares nobody fired at and rebuild: not one byte may change.
    const free = Array.from({ length: 100 }, (_, i) => i).filter((i) => !fired.has(i) && DEFAULT_MASK.cells[i] === '1');
    let k = 0;
    for (const m of machines) {
      const cells = m.cells.map(() => free[k++]!);
      await env.DB.prepare('UPDATE machines SET cells_json = ?1 WHERE game_id = ?2 AND ordinal = ?3').bind(JSON.stringify(cells), '2026-11', m.ordinal).run();
    }
    await other.client.post('/me/games/2026-11/rebuild');
    const after = await everything(p.client, other.client);
    for (const name of Object.keys(before) as (keyof Responses)[]) expect(after[name], name).toBe(before[name]);
  });

  it('fog (not thick): the leaderboard is not fogged and gains only shotsFired', async () => {
    await month({ fog: 'fog' });
    const p = await register('M0FLB');
    await p.client.get('/games/current');
    await p.client.post('/imports', importBody([qso({ day: 2, grid: 'JO20' })]));
    const lb = await new Client().json(await new Client().get('/games/2026-11/leaderboard'));
    expect(lb.fogged).toBe(false);
    expect(lb.entries[0]).toMatchObject({ rank: 1, shotsFired: 1 });
    expect(typeof lb.entries[0].score).toBe('number');
  });
});

describe('fog clears at finalisation (spec 017, US3)', () => {
  afterEach(() => clearSettingsCache());

  it('thick fog holds through the grace window, then every final response equals the month without fog', async () => {
    await month({ fog: 'thick', hitMode: 'team' });
    const p = await register('M0CLR');
    const other = await register('M0CLS');
    await p.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const tank = machines.find((m) => m.type === 'tank')!;
    await p.client.post('/imports', importBody(tank.cells.map((c, i) => qso({ day: 2 + i, grid: squareOf(c, rules) }))));
    await other.client.post('/imports', importBody([qso({ day: 9, grid: squareOf(tank.cells[0]!, rules) })]));

    // 2 December: the month has ended but uploads are still accepted. Still fogged everywhere.
    const grace = Date.UTC(2026, 11, 2, 12) / 1000;
    p.client.now = grace;
    other.client.now = grace;
    const inGrace = await p.client.json(await p.client.get('/me/games/2026-11'));
    expect(inGrace.game.state).toBe('closed');
    expect(inGrace.game.fog).toBe('thick');
    expect(inGrace.counters.score).toBeNull();
    expect((await new Client(grace).json(await new Client(grace).get('/games/2026-11/leaderboard'))).fogged).toBe(true);
    expect((await new Client(grace).get('/games/2026-11/summary')).status).toBe(403);

    // Final: the fog has cleared.
    p.client.now = DEC_10;
    other.client.now = DEC_10;
    const anon = new Client(DEC_10);
    const read = async () => ({
      mine: await p.client.json(await p.client.get('/me/games/2026-11')),
      leaderboard: await anon.json(await anon.get('/games/2026-11/leaderboard')),
      board: await anon.json(await anon.get('/games/2026-11/players/M0CLR')),
      summary: await anon.json(await anon.get('/games/2026-11/summary')),
      certificate: await anon.json(await anon.get('/games/2026-11/certificates/M0CLR')),
    });
    const final = await read();
    expect(final.mine.game.fog).toBeNull();
    expect(final.mine.counters.hits).toBe(tank.cells.length);
    expect(final.mine.cells[tank.cells[0]!].state).toBe('destroyed');
    expect(final.leaderboard.fogged).toBe(false);
    expect(final.leaderboard.entries[0]).toMatchObject({ rank: 1, callsign: 'M0CLR' });

    await withoutFog('2026-11');
    const clear = await read();
    const strip = (x: unknown) =>
      JSON.parse(JSON.stringify(x, (k, v) => (k === 'fog' || k === 'rulesHash' || k === 'generatedAt' || k === 'recalculatedAt' ? undefined : v)));
    for (const k of Object.keys(final) as (keyof typeof final)[]) expect(strip(final[k]), k).toEqual(strip(clear[k]));
  });
});
