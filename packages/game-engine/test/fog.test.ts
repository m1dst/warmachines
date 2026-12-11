import { describe, expect, it } from 'vitest';
import { monthWindow, type GameRules } from '@war-machines/shared';
import {
  DEFAULT_RULES,
  ENGINE_VERSION,
  RULES_VERSION,
  RulesError,
  cellSquare,
  computeGameResults,
  computePlayerResult,
  playerBoard,
  thickFogBoard,
  thickFogCounters,
  unmaskBoard,
  validateRules,
  type EngineQso,
  type FleetMachine,
  type GamePlayerInput,
} from '../src/index.js';

describe('fog rule (spec 017)', () => {
  it('accepts no fog, fog and thick fog', () => {
    expect(() => validateRules(DEFAULT_RULES)).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, fog: 'fog' })).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, fog: 'thick', hideFleet: true, hitMode: 'team', armour: 2 })).not.toThrow();
  });

  it.each([true, 'light', '', 1])('rejects fog %j', (bad) => {
    const rules = { ...DEFAULT_RULES, fog: bad } as unknown as GameRules;
    expect(() => validateRules(rules)).toThrow(RulesError);
    expect(() => validateRules(rules)).toThrow('fog must be "fog" or "thick"');
  });

  it('is a rules change, not an engine change', () => {
    expect(RULES_VERSION).toBe('1.6.0');
    expect(ENGINE_VERSION).toBe('1.0.0');
  });
});

describe('unmaskBoard', () => {
  it('clears every blocked flag and changes nothing else', () => {
    const cells = playerBoard(computePlayerResult({ qsos: [], rules: DEFAULT_RULES, fleet: [], window: { start: 0, end: 1 } }), [], DEFAULT_RULES);
    expect(cells.some((c) => c.blocked)).toBe(true);
    const clear = unmaskBoard(cells);
    expect(clear.every((c) => !c.blocked)).toBe(true);
    expect(clear.map(({ blocked: _b, ...c }) => c)).toEqual(cells.map(({ blocked: _b, ...c }) => c));
  });
});

const WINDOW = monthWindow('2026-11')!;

/** Small deterministic generator (mulberry32), so a failing seed can be replayed. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random fleet of straight machines on the rules' fleet sizes, no overlap. */
function randomFleet(rnd: () => number, rules: GameRules): FleetMachine[] {
  const { cols, rows } = rules.region;
  const used = new Set<number>();
  return rules.fleet.map((spec, ordinal) => {
    for (;;) {
      const across = rnd() < 0.5;
      const c0 = Math.floor(rnd() * (across ? cols - spec.length + 1 : cols));
      const r0 = Math.floor(rnd() * (across ? rows : rows - spec.length + 1));
      const cells = Array.from({ length: spec.length }, (_, i) => (r0 + (across ? 0 : i)) * cols + c0 + (across ? i : 0));
      if (cells.some((c) => used.has(c))) continue;
      cells.forEach((c) => used.add(c));
      return { ordinal, type: spec.type, name: spec.name, length: spec.length, cells };
    }
  });
}

/** Random contacts for several players, some on the same squares, some repeated, some off the board. */
function randomPlayers(rnd: () => number, rules: GameRules): GamePlayerInput[] {
  const n = rules.region.cols * rules.region.rows;
  return [1, 2, 3].map((playerId) => ({
    playerId,
    qsos: Array.from({ length: 30 }, (_, i): EngineQso => {
      const cell = Math.floor(rnd() * n);
      const call = `DL${Math.floor(rnd() * 6)}AA`;
      const at = WINDOW.start + Math.floor(rnd() * 20 * 86400);
      const locator = rnd() < 0.1 ? 'FN31' : cellSquare(cell, rules.region);
      return { fingerprint: `${playerId}|${call}|${i}|${at}`, workedCallsign: call, qsoAt: at, band: '20m', locator, mode: 'FT8' };
    }),
  }));
}

const MODES: [string, GameRules][] = [
  ['individual', { ...DEFAULT_RULES, fog: 'thick' }],
  ['individual, armour 2', { ...DEFAULT_RULES, fog: 'thick', armour: 2 }],
  ['team, armour 2', { ...DEFAULT_RULES, fog: 'thick', hitMode: 'team', armour: 2 }],
  ['shared', { ...DEFAULT_RULES, fog: 'thick', hitMode: 'shared' }],
];

describe('thickFogBoard and thickFogCounters', () => {
  const FLEET: FleetMachine[] = [{ ordinal: 0, type: 'tank', name: 'Tank', length: 2, cells: [21, 22] }];
  const rules: GameRules = { ...DEFAULT_RULES, fog: 'thick' };
  const at = (d: number) => WINDOW.start + d * 86400;
  const q = (d: number, cell: number, call = `DL${d}AA`): EngineQso => ({
    fingerprint: `x|${d}|${cell}|${call}`,
    workedCallsign: call,
    qsoAt: at(d),
    band: '20m',
    locator: cellSquare(cell, rules.region),
    mode: 'FT8',
  });

  it('shows fired squares only, with the first contact on each, and nothing about hits', () => {
    const result = computePlayerResult({ qsos: [q(1, 21), q(2, 0), q(3, 21), q(4, 5)], rules, fleet: FLEET, window: WINDOW });
    expect(result.hits).toBe(1);
    const cells = thickFogBoard(result.outcomes, rules);
    expect(cells).toHaveLength(100);
    expect(cells.filter((c) => c.state === 'fired').map((c) => c.index)).toEqual([0, 5, 21]);
    expect(cells.every((c) => c.state === 'fired' || c.state === 'unplayed')).toBe(true);
    expect(cells.every((c) => !c.blocked)).toBe(true);
    expect(cells[21]).toEqual({
      index: 21,
      label: 'B3',
      square: cellSquare(21, rules.region),
      state: 'fired',
      blocked: false,
      shotAt: new Date(at(1) * 1000).toISOString().replace('.000Z', 'Z'),
      shotBy: 'DL1AA',
    });
    for (const c of cells) for (const k of ['machineType', 'machineName', 'claimedBy', 'claimedAt', 'hitBy', 'damage']) expect(c).not.toHaveProperty(k);
  });

  it('keeps counts from the log and withholds every count a hit changes', () => {
    const result = computePlayerResult({ qsos: [q(1, 21), q(2, 0), q(3, 21), q(4, 5)], rules, fleet: FLEET, window: WINDOW });
    expect(thickFogCounters(result)).toEqual({
      eligibleQsos: result.eligibleQsos,
      consumedQsos: result.consumedQsos,
      remainingAllowance: result.remainingAllowance,
      onBoardContacts: 4,
      uniqueShots: null,
      duplicateSquareContacts: null,
      missingLocator: result.missingLocator,
      outOfBoard: result.outOfBoard,
      takenSquares: null,
      lateUploads: result.lateUploads,
      hits: null,
      machinesDestroyed: null,
      score: null,
    });
  });

  for (const [name, base] of MODES)
    it(`${name}: the fogged view is the same whatever the fleet (200 seeds, SC-1702)`, () => {
      for (let seed = 1; seed <= 200; seed++) {
        const rnd = random(seed);
        const players = randomPlayers(rnd, base);
        const view = (fleet: FleetMachine[]) => {
          const { results } = computeGameResults({ players, rules: base, fleet, window: WINDOW });
          return JSON.stringify([...results.entries()].map(([id, r]) => [id, thickFogBoard(r.outcomes, base), thickFogCounters(r)]));
        };
        expect(view(randomFleet(rnd, base)), `seed ${seed}`).toBe(view(randomFleet(rnd, base)));
      }
    });

  for (const [name, base] of MODES)
    it(`${name}: fog never changes a result (SC-1703)`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        const rnd = random(seed);
        const players = randomPlayers(rnd, base);
        const fleet = randomFleet(rnd, base);
        const run = (rules: GameRules) => JSON.stringify([...computeGameResults({ players, rules, fleet, window: WINDOW }).results.entries()]);
        const { fog: _f, ...none } = base;
        const plain = run(none);
        expect(run({ ...base, fog: 'fog' }), `seed ${seed}`).toBe(plain);
        expect(run({ ...base, fog: 'thick' }), `seed ${seed}`).toBe(plain);
      }
    });
});
