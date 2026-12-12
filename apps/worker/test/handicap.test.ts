/**
 * Fog handicaps through the Worker (spec 018, ADR-0028). One player plays in fog or thick fog while
 * everyone else plays the month as its rules say. A thick handicap hides the player's results from
 * everyone until the month is final; nothing ever changes a result.
 */
import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_MASK, DEFAULT_RULES } from '@war-machines/game-engine';
import type { FogHandicap, FogMode, GameRules } from '@war-machines/shared';
import { effectiveFog, handicapFog, strongerFog } from '../src/services/fog.js';
import { getGame, toDetail } from '../src/services/games.js';
import { clearSettingsCache } from '../src/services/settings.js';
import { Client, NOV_15, importBody, qso, register, secretFleet, seededRandom, setHandicap, squareOf } from './helpers.js';

const OPEN = { finalised_at: null };
const FINAL = { finalised_at: 1_800_000_000 };

describe('effective fog (spec 018)', () => {
  it('strongerFog: thick beats fog beats none', () => {
    expect(strongerFog(null, null)).toBeNull();
    expect(strongerFog('fog', null)).toBe('fog');
    expect(strongerFog(null, 'fog')).toBe('fog');
    expect(strongerFog('fog', 'thick')).toBe('thick');
    expect(strongerFog('thick', 'fog')).toBe('thick');
    expect(strongerFog('thick', null)).toBe('thick');
    expect(strongerFog('fog', 'fog')).toBe('fog');
  });

  it('handicapFog: the handicap while the month is open, none once it is final', () => {
    expect(handicapFog(OPEN, 'thick')).toBe('thick');
    expect(handicapFog(OPEN, 'fog')).toBe('fog');
    expect(handicapFog(OPEN, null)).toBeNull();
    expect(handicapFog(FINAL, 'thick')).toBeNull();
  });

  const months: (FogMode | undefined)[] = [undefined, 'fog', 'thick'];
  const handicaps: (FogHandicap | null)[] = [null, 'fog', 'thick'];
  const expected: Record<string, FogMode | null> = {
    'none/none': null,
    'none/fog': 'fog',
    'none/thick': 'thick',
    'fog/none': 'fog',
    'fog/fog': 'fog',
    'fog/thick': 'thick',
    'thick/none': 'thick',
    'thick/fog': 'thick',
    'thick/thick': 'thick',
  };
  for (const m of months)
    for (const h of handicaps) {
      const key = `${m ?? 'none'}/${h ?? 'none'}`;
      it(`effectiveFog, month ${m ?? 'none'}, handicap ${h ?? 'none'}: ${expected[key] ?? 'none'} while open, none when final`, () => {
        const rules = m ? { fog: m } : {};
        expect(effectiveFog(OPEN, rules, h)).toBe(expected[key]);
        expect(effectiveFog(FINAL, rules, h)).toBeNull();
      });
    }
});

describe('toDetail with a fog override (spec 018)', () => {
  it('no override: the same as the public game; an override withholds the mask and hash for one viewer', async () => {
    const anon = new Client();
    const pub = await anon.json(await anon.get('/games/current'));
    const g = (await getGame(env.DB, pub.id))!;
    const strip = (d: unknown) => JSON.parse(JSON.stringify(d));
    expect(strip(toDetail(g, NOV_15))).toEqual(pub);
    expect(strip(toDetail(g, NOV_15, [], null))).toEqual(pub);
    for (const fog of ['fog', 'thick'] as const) {
      const viewer = toDetail(g, NOV_15, [], fog);
      expect(viewer.fog).toBe(fog);
      expect(viewer.rules.mask).toBeNull();
      expect(viewer.rulesHash).toBeNull();
      expect(viewer.rules.fog).toBeUndefined();
    }
  });
});

async function month(extra: Partial<GameRules> = {}) {
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value_json, updated_at) VALUES ('game.defaultRules', ?1, 0)")
    .bind(JSON.stringify({ ...DEFAULT_RULES, hideFleet: false, ...extra }))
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

/** Sets the month's own fog in its stored rules (as if it had been prepared with it). */
async function setMonthFog(gameId: string, fog: FogMode | null): Promise<void> {
  await env.DB.prepare(
    fog === null
      ? "UPDATE games SET rules_json = json_remove(rules_json, '$.fog') WHERE id = ?1"
      : "UPDATE games SET rules_json = json_set(rules_json, '$.fog', ?2) WHERE id = ?1",
  )
    .bind(gameId, ...(fog === null ? [] : [fog]))
    .run();
}

/**
 * Three players in one month: A (thick fog handicap), B (fog handicap) and C (none). A destroys the
 * tank and fires at a blocked square; B hits the tank and the blocked square; C hits the tank once
 * and misses once. Callsigns carry a prefix so each test has its own players.
 */
async function threePlayers(prefix: string, rules: Partial<GameRules> = {}) {
  await month(rules);
  const [a, b, c] = await Promise.all(['A', 'B', 'C'].map((x) => register(`${prefix}${x}`)));
  await a!.client.get('/games/current');
  const { rules: r, machines } = await secretFleet('2026-11');
  const sq = (cell: number) => squareOf(cell, r);
  const tank = machines.find((m) => m.type === 'tank')!;
  const blocked = DEFAULT_MASK.cells.indexOf('0');
  const used = new Set(machines.flatMap((m) => m.cells));
  const miss = Array.from({ length: 100 }, (_, i) => i).find((i) => !used.has(i) && DEFAULT_MASK.cells[i] === '1')!;
  await c!.client.post('/imports', importBody([qso({ day: 2, grid: sq(tank.cells[0]!) }), qso({ day: 2, grid: sq(miss) })]));
  await a!.client.post('/imports', importBody([...tank.cells.map((cell, i) => qso({ day: 3 + i, grid: sq(cell) })), qso({ day: 9, grid: sq(blocked) })]));
  await b!.client.post('/imports', importBody([qso({ day: 4, grid: sq(tank.cells[1]!) }), qso({ day: 4, grid: sq(blocked) })]));
  await setHandicap(`${prefix}A`, 'thick');
  await setHandicap(`${prefix}B`, 'fog');
  return { a: a!.client, b: b!.client, c: c!.client, A: `${prefix}A`, B: `${prefix}B`, C: `${prefix}C`, tank, blocked, miss, machines };
}

const own = async (p: Client) => p.json(await p.get('/me/games/2026-11'));
/** A player's own view without the fields the handicap may change. */
function comparable(s: Record<string, unknown>, drop: string[] = []) {
  const { game: _g, handicap: _h, cells, ...rest } = s as { game: unknown; handicap: unknown; cells: { blocked: boolean }[] };
  for (const k of drop) delete (rest as Record<string, unknown>)[k];
  return { ...rest, cells: cells.map(({ blocked: _b, ...c }) => c) };
}

describe("a handicapped player's own view (spec 018, US1)", () => {
  afterEach(() => clearSettingsCache());

  it('thick: a thick-fog board, nothing that depends on a hit; fog: no mask; none: unchanged', async () => {
    const t = await threePlayers('M0U');
    const aRes = await t.a.get('/me/games/2026-11');
    const aText = await aRes.text();
    const a = JSON.parse(aText);
    expectNoMask(aText);
    expect(a.handicap).toBe('thick');
    expect(a.game).toMatchObject({ fog: 'thick', rulesHash: null });
    expect(a.game.rules.mask).toBeNull();
    const fired = new Set([...t.tank.cells, t.blocked]);
    for (const c of a.cells) expect(c.state).toBe(fired.has(c.index) ? 'fired' : 'unplayed');
    expect(a.counters).toMatchObject({ hits: null, machinesDestroyed: null, score: null, uniqueShots: null, takenSquares: null });
    expect(a).toMatchObject({ destroyed: [], achievements: [], rank: null, bestContact: null, fleetDestroyedAt: null, qsosToFinalScore: null });
    for (const word of ['"state":"hit"', '"state":"destroyed"', 'machineName', 'machineType', 'hitBy', 'claimedBy']) expect(aText).not.toContain(word);

    const bText = await (await t.b.get('/me/games/2026-11')).text();
    const b = JSON.parse(bText);
    expectNoMask(bText);
    expect(b.handicap).toBe('fog');
    expect(b.game).toMatchObject({ fog: 'fog', rulesHash: null });
    expect(b.game.rules.mask).toBeNull();
    expect(b.cells[t.blocked]).toMatchObject({ state: 'miss', blocked: false });
    expect(b.counters.hits).toBe(1);

    const c = await own(t.c);
    expect(c.handicap).toBeNull();
    expect(c.game.fog).toBeNull();
    expect(c.game.rules.mask.cells).toBe(DEFAULT_MASK.cells);

    // A's view equals A's view in a thick-fog month; B's and C's equal their views with no handicaps.
    expect(JSON.parse(JSON.stringify(a.game.rules.fog ?? null))).toBeNull();
    await setHandicap(t.A, null);
    await setHandicap(t.B, null);
    const bClear = await own(t.b);
    const cClear = await own(t.c);
    // Ranks move once A is ranked again (US2: a thick-handicapped player is not ranked).
    expect(comparable(b, ['recalculatedAt', 'rank'])).toEqual(comparable(bClear, ['recalculatedAt', 'rank']));
    expect(comparable(c, ['recalculatedAt', 'rank'])).toEqual(comparable(cClear, ['recalculatedAt', 'rank']));
    expect(cClear.handicap).toBeNull();
    await setMonthFog('2026-11', 'thick');
    const aThickMonth = await own(t.a);
    expect(comparable(a, ['recalculatedAt'])).toEqual(comparable(aThickMonth, ['recalculatedAt']));
  });

  it('rebuild and export: hidden under a thick handicap only', async () => {
    const t = await threePlayers('M0R');
    expect((await t.a.json(await t.a.post('/me/games/2026-11/rebuild'))).score).toBeNull();
    expect(typeof (await t.b.json(await t.b.post('/me/games/2026-11/rebuild'))).score).toBe('number');
    expect(typeof (await t.c.json(await t.c.post('/me/games/2026-11/rebuild'))).score).toBe('number');
    const aExport = await t.a.json(await t.a.get('/me/export'));
    expect(aExport.results.filter((r: { game_id: string }) => r.game_id === '2026-11')).toEqual([]);
    expect(aExport.note).toContain('Results of months in thick fog are included once their fog clears.');
    const bExport = await t.b.json(await t.b.get('/me/export'));
    expect(bExport.results.filter((r: { game_id: string }) => r.game_id === '2026-11')).toHaveLength(1);
  });

  it('the stronger of the month fog and the handicap applies', async () => {
    const t = await threePlayers('M0S', { fog: 'fog' });
    expect((await own(t.a)).game.fog).toBe('thick');
    expect((await own(t.b)).game.fog).toBe('fog');
    expect((await own(t.c)).game.fog).toBe('fog');
    await setMonthFog('2026-11', 'thick');
    for (const p of [t.a, t.b, t.c]) expect((await own(p)).game.fog).toBe('thick');
  });

  it("/auth/me carries the signed-in player's handicap", async () => {
    const t = await threePlayers('M0M');
    const me = async (p: Client) => (await p.json(await p.get('/auth/me'))).principal;
    expect((await me(t.a)).fogHandicap).toBe('thick');
    expect((await me(t.b)).fogHandicap).toBe('fog');
    expect((await me(t.c)).fogHandicap).toBeNull();
    // When the handicap was set, so the banner can show again after a change.
    expect((await me(t.a)).fogHandicapSince).toBe(new Date(NOV_15 * 1000).toISOString().replace('.000Z', 'Z'));
    expect((await me(t.c)).fogHandicapSince).toBeNull();
    const anon = await new Client().json(await new Client().get('/auth/me'));
    expect(anon).toEqual({ authenticated: false, principal: null });
  });
});

describe('team and shared-hit months (spec 018, FR-1808)', () => {
  afterEach(() => clearSettingsCache());

  it.each(['team', 'shared'] as const)("%s: others still see the handicapped player's hits; the player sees none", async (hitMode) => {
    const t = await threePlayers(hitMode === 'team' ? 'M0T' : 'M0H', { hitMode });
    const cWith = await own(t.c);
    await setHandicap(t.A, null);
    const cWithout = await own(t.c);
    expect(comparable(cWith, ['recalculatedAt', 'rank'])).toEqual(comparable(cWithout, ['recalculatedAt', 'rank']));
    expect(JSON.stringify(cWith.cells)).toContain(t.A);
    await setHandicap(t.A, 'thick');
    const aText = await (await t.a.get('/me/games/2026-11')).text();
    for (const word of ['"state":"hit"', '"state":"destroyed"', 'hitBy', 'claimedBy', 'machineName']) expect(aText).not.toContain(word);
    // C hit tank cell 0 before A: A's contact there was too late, and shows only as fired.
    expect(JSON.parse(aText).cells[t.tank.cells[0]!].state).toBe('fired');
  });
});

const strip = (t: string) => t.replace(/"(generatedAt|exportedAt)":"[^"]*"/g, '"$1":"-"');
type Entry = { callsign: string; rank: number | null; score: number | null; handicap: FogHandicap | null } & Record<string, unknown>;

describe('the leaderboard (spec 018, US2)', () => {
  afterEach(() => clearSettingsCache());

  it('withholds a thick-handicapped row for everyone and ranks the others without it', async () => {
    const t = await threePlayers('M0L');
    const anon = new Client();
    const bodies = await Promise.all([anon, t.a, t.b, t.c].map(async (p) => strip(await (await p.get('/games/2026-11/leaderboard')).text())));
    for (const b of bodies) expect(b).toBe(bodies[0]);
    const lb = JSON.parse(bodies[0]!) as { fogged: boolean; entries: Entry[] };
    expect(lb.fogged).toBe(false);
    const a = lb.entries.find((e) => e.callsign === t.A)!;
    expect(a).toMatchObject({
      handicap: 'thick',
      rank: null,
      score: null,
      uniqueShots: null,
      hits: null,
      machinesDestroyed: null,
      qsosToFinalScore: null,
      lastScoringAt: null,
      achievements: [],
      shotsFired: t.tank.cells.length + 1,
    });
    expect(lb.entries.find((e) => e.callsign === t.B)).toMatchObject({ handicap: 'fog' });
    expect(typeof lb.entries.find((e) => e.callsign === t.B)!.score).toBe('number');
    expect(lb.entries.find((e) => e.callsign === t.C)).toMatchObject({ handicap: null });
    // Ranked entries first, then the withheld one.
    expect(lb.entries.map((e) => e.callsign)).toEqual([...lb.entries.filter((e) => e.rank !== null).map((e) => e.callsign), t.A]);
    // C's own rank is C's leaderboard rank.
    expect((await own(t.c)).rank).toBe(lb.entries.find((e) => e.callsign === t.C)!.rank);

    // The ranks are those of the same month without A: no gap and no order gives A's score away.
    const ranked = lb.entries.filter((e) => e.rank !== null).map((e) => [e.callsign, e.rank]);
    const aId = (await env.DB.prepare('SELECT id FROM players WHERE callsign = ?1').bind(t.A).first<{ id: number }>())!.id;
    await env.DB.prepare('DELETE FROM game_results WHERE player_id = ?1').bind(aId).run();
    const withoutA = (await anon.json(await anon.get('/games/2026-11/leaderboard'))) as { entries: Entry[] };
    expect(withoutA.entries.map((e) => [e.callsign, e.rank])).toEqual(ranked);
  });

  it('a month in thick fog withholds every row, and each keeps its badge', async () => {
    const t = await threePlayers('M0K', { fog: 'thick' });
    const lb = (await new Client().json(await new Client().get('/games/2026-11/leaderboard'))) as { fogged: boolean; entries: Entry[] };
    expect(lb.fogged).toBe(true);
    expect(lb.entries.every((e) => e.rank === null && e.score === null)).toBe(true);
    expect(Object.fromEntries(lb.entries.map((e) => [e.callsign, e.handicap]))).toEqual({ [t.A]: 'thick', [t.B]: 'fog', [t.C]: null });
  });
});

describe('a thick handicap: nothing leaks (spec 018, SC-1801)', () => {
  afterEach(() => clearSettingsCache());

  it("no response shows A's results, and A's responses are the same whatever the fleet", async () => {
    const t = await threePlayers('M0X');
    const anon = new Client();
    const others = async () => {
      const out: Record<string, string> = {};
      for (const [who, p] of [
        ['anon', anon],
        ['B', t.b],
        ['C', t.c],
      ] as const) {
        for (const path of ['/games/current', '/games/2026-11', '/games/2026-11/rules', '/games/2026-11/leaderboard', '/auth/me', '/me/games/2026-11'])
          out[`${who} ${path}`] = strip(await (await p.get(path)).text());
        if (who !== 'anon') out[`${who} export`] = strip(await (await p.get('/me/export')).text());
      }
      return out;
    };
    const mine = async () => ({
      board: strip(await (await t.a.get('/me/games/2026-11')).text()),
      rebuild: strip(await (await t.a.post('/me/games/2026-11/rebuild')).text()),
      export: strip(await (await t.a.get('/me/export')).text()),
    });
    const aEntry = async () => {
      const lb = (await anon.json(await anon.get('/games/2026-11/leaderboard'))) as { entries: Entry[] };
      return { a: lb.entries.find((e) => e.callsign === t.A), withheld: lb.entries.filter((e) => e.rank === null) };
    };

    // Other viewers: A appears only as a withheld leaderboard row (individual month).
    for (const [name, text] of Object.entries(await others())) {
      if (name.endsWith('/leaderboard')) {
        const lb = JSON.parse(text) as { entries: Entry[] };
        expect(
          lb.entries.find((e) => e.callsign === t.A),
          name,
        ).toMatchObject({ rank: null, score: null, hits: null, achievements: [] });
      } else expect(text, name).not.toContain(t.A);
    }
    // A's own responses: no result, no mask, no hash.
    const before = await mine();
    for (const [name, text] of Object.entries(before)) {
      for (const word of ['"state":"hit"', '"state":"destroyed"', 'machineName', 'machineType', 'hitBy', 'claimedBy']) expect(text, name).not.toContain(word);
      expectNoMask(text);
    }
    expect(JSON.parse(before.board).game.rulesHash).toBeNull();
    const entryBefore = await aEntry();

    // Move every machine to squares nobody fired at: A's responses and row must not change.
    const fired = new Set([...t.tank.cells, t.blocked, t.miss]);
    const free = Array.from({ length: 100 }, (_, i) => i).filter((i) => !fired.has(i) && DEFAULT_MASK.cells[i] === '1');
    let k = 0;
    for (const m of t.machines) {
      const cells = m.cells.map(() => free[k++]!);
      await env.DB.prepare('UPDATE machines SET cells_json = ?1 WHERE game_id = ?2 AND ordinal = ?3').bind(JSON.stringify(cells), '2026-11', m.ordinal).run();
    }
    await t.c.post('/me/games/2026-11/rebuild');
    const after = await mine();
    for (const k of Object.keys(before) as (keyof typeof before)[]) expect(after[k], k).toBe(before[k]);
    expect(await aEntry()).toEqual(entryBefore);
  });
});

describe('finalisation: the fog lifts (spec 018, US3)', () => {
  afterEach(() => clearSettingsCache());
  const DEC_2 = Date.UTC(2026, 11, 2, 12) / 1000; // after the month ends, before submissions close
  const DEC_10 = Date.UTC(2026, 11, 10, 12) / 1000;

  it('the grace window is still handicapped; once final, everything shows and the badge is the snapshot', async () => {
    const t = await threePlayers('M0F');
    const before = { a: comparable(await own(t.a)), b: comparable(await own(t.b)) };
    for (const p of [t.a, t.b, t.c]) p.now = DEC_2;
    const aGrace = await t.a.get('/me/games/2026-11');
    const aGraceText = await aGrace.text();
    expectNoMask(aGraceText);
    expect(JSON.parse(aGraceText)).toMatchObject({ handicap: 'thick', game: { fog: 'thick' }, rank: null });
    const lbGrace = (await new Client(DEC_2).json(await new Client(DEC_2).get('/games/2026-11/leaderboard'))) as { entries: Entry[] };
    expect(lbGrace.entries.find((e) => e.callsign === t.A)).toMatchObject({ rank: null, score: null });

    // Finalise.
    const later = new Client(DEC_10);
    await later.get('/games/2026-11');
    const snap = (
      await env.DB.prepare(
        "SELECT p.callsign, r.fog_handicap FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = '2026-11' ORDER BY p.callsign",
      ).all<{ callsign: string; fog_handicap: string | null }>()
    ).results;
    expect(snap).toEqual([
      { callsign: t.A, fog_handicap: 'thick' },
      { callsign: t.B, fog_handicap: 'fog' },
      { callsign: t.C, fog_handicap: null },
    ]);

    const check = async () => {
      for (const p of [t.a, t.b, t.c]) p.now = DEC_10;
      const aText = await (await t.a.get('/me/games/2026-11')).text();
      const a = JSON.parse(aText);
      expect(a.handicap).toBe('thick');
      expect(a.game.fog).toBeNull();
      expect(a.game.rules.mask).not.toBeNull();
      expect(a.rank).toEqual(expect.any(Number));
      expect(a.counters.score).toEqual(expect.any(Number));
      expect(a.cells.some((c: { state: string }) => c.state === 'destroyed')).toBe(true);
      const b = await own(t.b);
      expect(b.handicap).toBe('fog');
      expect(b.game.rules.mask).not.toBeNull();
      // Nothing the handicap hid changed the result: the same view minus fog fields and ranks.
      expect(comparable(b, ['recalculatedAt', 'rank', 'fleetRevealed', 'state'])).toMatchObject(
        Object.fromEntries(Object.entries(before.b).filter(([k]) => ['counters', 'destroyed', 'achievements'].includes(k))),
      );
      const lb = (await later.json(await later.get('/games/2026-11/leaderboard'))) as { entries: Entry[] };
      expect(lb.entries.every((e) => e.rank !== null && e.score !== null)).toBe(true);
      expect(Object.fromEntries(lb.entries.map((e) => [e.callsign, e.handicap]))).toEqual({ [t.A]: 'thick', [t.B]: 'fog', [t.C]: null });
      expect((await later.json(await later.get(`/games/2026-11/players/${t.A}`))).handicap).toBe('thick');
      expect((await later.json(await later.get(`/games/2026-11/certificates/${t.A}`))).handicap).toBe('thick');
      expect((await later.json(await later.get(`/games/2026-11/certificates/${t.C}`))).handicap).toBeNull();
    };
    await check();
    // Removing the handicap later does not rewrite the finalised month.
    await setHandicap(t.A, null);
    await setHandicap(t.B, 'thick');
    await check();
  });

  it('a handicap never changes a final result (SC-1803, 50 seeds)', { timeout: 120_000 }, async () => {
    await month({});
    const first = await register('M0ZERO');
    await first.client.get('/games/current');
    const { rules, machines } = await secretFleet('2026-11');
    const targets = [...machines.flatMap((m) => m.cells), ...Array.from({ length: 100 }, (_, i) => i).filter((i) => DEFAULT_MASK.cells[i] === '1')];
    const strengths: (FogHandicap | null)[] = [null, 'fog', 'thick'];
    const pairs: { x: string; y: string; handicap: FogHandicap | null }[] = [];
    for (let seed = 0; seed < 50; seed++) {
      const rnd = seededRandom(seed + 1);
      const contacts = Array.from({ length: 1 + Math.floor(rnd() * 8) }, (_, k) => ({
        day: 1 + Math.floor(rnd() * 14), // before NOV_15, the test clock
        time: `${String(Math.floor(rnd() * 24)).padStart(2, '0')}${String(Math.floor(rnd() * 60)).padStart(2, '0')}00`,
        call: `DL${1 + (k % 9)}S${String.fromCharCode(65 + (seed % 26))}${String.fromCharCode(65 + k)}`,
        grid: squareOf(targets[Math.floor(rnd() * targets.length)]!, rules),
      }));
      const handicap = strengths[Math.floor(rnd() * 3)]!;
      const x = `M${seed}HX`;
      const y = `M${seed}HY`;
      // Twins: the same contacts, so the same result and a shared rank; only X has a handicap.
      for (const call of [x, y]) {
        const p = await register(call);
        await p.client.post('/imports', importBody(contacts.map((q) => qso(q))));
      }
      await setHandicap(x, handicap);
      pairs.push({ x, y, handicap });
    }
    expect(new Set(pairs.map((p) => p.handicap)).size).toBe(3);
    await new Client(DEC_10).get('/games/2026-11');
    const rows = new Map(
      (
        await env.DB.prepare(
          `SELECT p.callsign, r.final_rank, r.score, r.hits, r.machines_destroyed, r.achievements_json, r.fog_handicap
             FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = '2026-11'`,
        ).all<Record<string, unknown> & { callsign: string; fog_handicap: string | null }>()
      ).results.map((r) => [r.callsign, r]),
    );
    for (const { x, y, handicap } of pairs) {
      if (!rows.get(x) || !rows.get(y)) throw new Error(`${x}/${y} missing; have ${[...rows.keys()].join(',')}`);
      const { callsign: _x, fog_handicap: hx, ...rx } = rows.get(x)!;
      const { callsign: _y, fog_handicap: hy, ...ry } = rows.get(y)!;
      expect(rx, `${x} vs ${y}`).toEqual(ry);
      expect(hx).toBe(handicap);
      expect(hy).toBeNull();
    }
  });
});
