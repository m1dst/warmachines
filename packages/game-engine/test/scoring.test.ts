import { describe, expect, it } from 'vitest';
import { expandModeChoice, monthWindow } from '@war-machines/shared';
import type { GameRules } from '@war-machines/shared';
import {
  DEFAULT_RULES,
  type EngineQso,
  type FleetMachine,
  computePlayerResult,
  playerBoard,
  rankResults,
  selectConsumed,
  sortEligibleQsos,
} from '../src/index.js';

const WINDOW = monthWindow('2026-11')!;
const T0 = WINDOW.start;

// Fixed fleet on the default 10×10 board (cell index = row*10 + col).
// Tank B3–C3 (21,22); Artillery E5–E6 vertical (44,54); others far away.
const FLEET: FleetMachine[] = [
  { ordinal: 0, type: 'tank', name: 'Tank', length: 2, cells: [21, 22] },
  { ordinal: 1, type: 'artillery', name: 'Artillery Battery', length: 2, cells: [44, 54] },
  { ordinal: 2, type: 'fighter', name: 'Fighter Squadron', length: 3, cells: [66, 67, 68] },
  { ordinal: 3, type: 'missile', name: 'Missile Launcher', length: 3, cells: [80, 81, 82] },
  { ordinal: 4, type: 'command', name: 'Command Vehicle', length: 4, cells: [7, 17, 27, 37] },
];

/** Locator of a cell index on the default board. */
function loc(idx: number): string {
  const col = idx % 10;
  const row = Math.floor(idx / 10);
  const lon = 2 + col * 2 + 180;
  const lat = 53 - row - 1 + 90;
  return String.fromCharCode(65 + Math.floor(lon / 20)) + String.fromCharCode(65 + Math.floor(lat / 10)) + Math.floor((lon % 20) / 2) + (lat % 10);
}

let seq = 0;
function q(minute: number, locator: string | null, extra: Partial<EngineQso> = {}): EngineQso {
  seq++;
  const worked = extra.workedCallsign ?? `DL${seq}AA`;
  const band = extra.band ?? '20m';
  return {
    fingerprint: extra.fingerprint ?? `G4ZAM|${worked}|${T0 + minute * 60}|${band}|FT8`,
    workedCallsign: worked,
    qsoAt: extra.qsoAt ?? T0 + minute * 60,
    band,
    locator,
  };
}

const rules = (patch: Partial<GameRules> = {}): GameRules => ({ ...DEFAULT_RULES, ...patch });

describe('chronological allowance', () => {
  it('consumes the earliest N eligible QSOs regardless of input order', () => {
    const qsos = [q(5, loc(21)), q(1, null), q(3, 'IO91'), q(4, loc(22)), q(2, loc(99))];
    const r = rules({ qsoAllowance: 3, locatorRequired: false }); // legacy: missing locators use allowance
    const base = computePlayerResult({ qsos, rules: r, fleet: FLEET, window: WINDOW });
    expect(base.consumedQsos).toBe(3);
    expect(base.eligibleQsos).toBe(5);
    expect(base.remainingAllowance).toBe(0);
    expect(base.outcomes.map((o) => o.kind)).toEqual(['missing_locator', 'shot_miss', 'out_of_board']);
    expect(base.score).toBe(0);
    // every permutation gives byte-identical results
    const perms = [qsos.slice().reverse(), [qsos[2]!, qsos[0]!, qsos[4]!, qsos[1]!, qsos[3]!]];
    for (const p of perms) {
      expect(JSON.stringify(computePlayerResult({ qsos: p, rules: r, fleet: FLEET, window: WINDOW }))).toBe(JSON.stringify(base));
    }
  });

  it('recomputes when a late import predates counted contacts', () => {
    const r = rules({ qsoAllowance: 2 });
    const first = [q(10, loc(21)), q(11, loc(22))];
    const before = computePlayerResult({ qsos: first, rules: r, fleet: FLEET, window: WINDOW });
    expect(before.score).toBe(1 + 1 + 5); // tank destroyed
    const late = q(1, loc(99)); // earlier miss pushes C3 out of the allowance
    const after = computePlayerResult({ qsos: [...first, late], rules: r, fleet: FLEET, window: WINDOW });
    expect(after.consumedQsos).toBe(2);
    expect(after.score).toBe(1);
    expect(after.machinesDestroyed).toBe(0);
  });

  it('breaks identical timestamps by worked callsign, band, then fingerprint', () => {
    const a = q(1, loc(21), { workedCallsign: 'ZZ1ZZ' });
    const b = q(1, loc(99), { workedCallsign: 'AA1AA' });
    const c = q(1, loc(98), { workedCallsign: 'AA1AA', band: '40m', fingerprint: 'x' });
    const sorted = sortEligibleQsos([a, c, b]);
    expect(sorted.map((s) => s.workedCallsign + s.band)).toEqual(['AA1AA20m', 'AA1AA40m', 'ZZ1ZZ20m']);
  });

  it('ignores QSOs outside the game window (month boundaries are half-open)', () => {
    const before = q(0, loc(21), { qsoAt: WINDOW.start - 1 });
    const atStart = q(0, loc(22), { qsoAt: WINDOW.start });
    const lastSecond = q(0, loc(44), { qsoAt: WINDOW.end - 1 });
    const atEnd = q(0, loc(54), { qsoAt: WINDOW.end });
    const res = computePlayerResult({ qsos: [before, atStart, lastSecond, atEnd], rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.eligibleQsos).toBe(2);
    expect(res.hits).toBe(2);
    expect(res.machinesDestroyed).toBe(0);
  });

  it('deduplicates repeated fingerprints defensively', () => {
    const a = q(1, loc(21));
    const res = computePlayerResult({ qsos: [a, { ...a }], rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.eligibleQsos).toBe(1);
    expect(res.score).toBe(1);
  });
});

describe('shots and scoring', () => {
  it('gives one shot per square; repeats on other bands consume allowance without points', () => {
    const qsos = [q(1, loc(21)), q(2, loc(21), { band: '40m' }), q(3, loc(21).toLowerCase() + 'ab')];
    const res = computePlayerResult({ qsos, rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.uniqueShots).toBe(1);
    expect(res.duplicateSquareContacts).toBe(2);
    expect(res.consumedQsos).toBe(3);
    expect(res.score).toBe(1);
    expect(res.onBoardContacts).toBe(3);
  });

  it('awards hit points and a one-time destruction bonus', () => {
    const qsos = [q(1, loc(44)), q(2, loc(54)), q(3, loc(44), { band: '15m' })];
    const res = computePlayerResult({ qsos, rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.hits).toBe(2);
    expect(res.machinesDestroyed).toBe(1);
    expect(res.score).toBe(7);
    expect(res.destroyed).toEqual([{ ordinal: 1, qsoIndex: 2, at: T0 + 120 }]);
    expect(res.outcomes[1]).toMatchObject({ kind: 'shot_hit', points: 6, destroyedOrdinal: 1 });
    expect(res.qsosToFinalScore).toBe(2);
    expect(res.lastScoringAt).toBe(T0 + 120);
  });

  it('honours configurable scoring values', () => {
    const res = computePlayerResult({
      qsos: [q(1, loc(21)), q(2, loc(22))],
      rules: rules({ scoring: { hitPoints: 2, destroyBonus: 10 } }),
      fleet: FLEET,
      window: WINDOW,
    });
    expect(res.score).toBe(14);
  });

  it('counts missing and invalid locators and off-board contacts without shots (legacy rule)', () => {
    const qsos = [q(1, null), q(2, 'ZZ99'), q(3, 'FN20'), q(4, 'JO13')];
    const res = computePlayerResult({ qsos, rules: rules({ locatorRequired: false }), fleet: FLEET, window: WINDOW });
    expect(res.missingLocator).toBe(2);
    expect(res.outOfBoard).toBe(2);
    expect(res.uniqueShots).toBe(0);
    expect(res.consumedQsos).toBe(4);
    expect(res.outcomes.map((o) => o.kind)).toEqual(['missing_locator', 'invalid_locator', 'out_of_board', 'out_of_board']);
  });

  it('with locatorRequired, contacts without a valid locator use no allowance and fire no shot', () => {
    const qsos = [q(1, null), q(2, 'ZZ99'), q(3, loc(99)), q(4, 'IO91'), q(5, loc(98))];
    const res = computePlayerResult({ qsos, rules: rules({ qsoAllowance: 2 }), fleet: FLEET, window: WINDOW });
    expect(DEFAULT_RULES.locatorRequired).toBe(true);
    expect(res.eligibleQsos).toBe(3);
    expect(res.consumedQsos).toBe(2);
    expect(res.missingLocator).toBe(2); // reported, but ignored
    expect(res.outcomes.map((o) => o.kind)).toEqual(['shot_miss', 'out_of_board']);
    // The same contacts under the legacy rule: the two without a locator fill the allowance.
    const legacy = computePlayerResult({ qsos, rules: rules({ qsoAllowance: 2, locatorRequired: false }), fleet: FLEET, window: WINDOW });
    expect(legacy.outcomes.map((o) => o.kind)).toEqual(['missing_locator', 'invalid_locator']);
    expect(legacy.uniqueShots).toBe(0);
  });

  it('allows shots on mask-blocked cells, which are always misses (C-3)', () => {
    const cells = DEFAULT_RULES.mask.cells.split('');
    cells[0] = '0';
    const r = rules({ mask: { ...DEFAULT_RULES.mask, cells: cells.join('') } });
    const res = computePlayerResult({ qsos: [q(1, loc(0))], rules: r, fleet: FLEET, window: WINDOW });
    expect(res.uniqueShots).toBe(1);
    expect(res.outcomes[0]!.kind).toBe('shot_miss');
  });

  it('grants achievements for 1, 3 and all machines destroyed', () => {
    const all = FLEET.flatMap((m) => m.cells).map((c, i) => q(i + 1, loc(c)));
    const res = computePlayerResult({ qsos: all, rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.machinesDestroyed).toBe(5);
    expect(res.score).toBe(14 + 25);
    expect(res.achievements).toEqual(['first_destroyed', 'three_destroyed', 'fleet_destroyed']);
  });

  it('reports zero-score results with null tie-break keys', () => {
    const res = computePlayerResult({ qsos: [q(1, loc(99))], rules: rules(), fleet: FLEET, window: WINDOW });
    expect(res.qsosToFinalScore).toBeNull();
    expect(res.lastScoringAt).toBeNull();
  });

  it('is reproducible from a frozen JSON rules snapshot', () => {
    const qsos = [q(1, loc(21)), q(2, loc(22)), q(3, null)];
    const frozen = JSON.parse(JSON.stringify(DEFAULT_RULES)) as GameRules;
    const a = computePlayerResult({ qsos, rules: DEFAULT_RULES, fleet: FLEET, window: WINDOW });
    const b = computePlayerResult({ qsos, rules: frozen, fleet: FLEET, window: WINDOW });
    expect(b).toEqual(a);
  });
});

describe('ranking', () => {
  const e = (key: string, score: number, d: number, h: number, n: number | null, t: number | null) => ({
    key,
    score,
    machinesDestroyed: d,
    hits: h,
    qsosToFinalScore: n,
    lastScoringAt: t,
  });
  it('orders by score, destroyed, hits, fewer QSOs, earlier last score', () => {
    const ranked = rankResults([
      e('a', 10, 1, 5, 50, 100),
      e('b', 12, 0, 12, 90, 200),
      e('c', 10, 1, 5, 40, 300),
      e('d', 10, 1, 5, 40, 250),
      e('f', 10, 0, 10, 10, 10),
      e('g', 10, 1, 6, 99, 999),
    ]);
    expect(ranked.map((r) => [r.key, r.rank])).toEqual([
      ['b', 1],
      ['g', 2],
      ['d', 3],
      ['c', 4],
      ['a', 5],
      ['f', 6],
    ]);
  });
  it('shares ranks for exact ties (competition ranking 1,1,3)', () => {
    const ranked = rankResults([
      e('x', 5, 1, 2, 10, 100),
      e('y', 5, 1, 2, 10, 100),
      e('z', 1, 0, 1, 3, 50),
      e('w', 0, 0, 0, null, null),
      e('v', 0, 0, 0, null, null),
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3, 4, 4]);
  });
});

describe('player board view', () => {
  it('reveals only own shots; machine identity only once destroyed', () => {
    const res = computePlayerResult({ qsos: [q(1, loc(21)), q(2, loc(44)), q(3, loc(54)), q(4, loc(99))], rules: rules(), fleet: FLEET, window: WINDOW });
    const board = playerBoard(res, FLEET, DEFAULT_RULES);
    expect(board).toHaveLength(100);
    expect(board[21]).toMatchObject({ state: 'hit' });
    expect(board[21]!.machineType).toBeUndefined();
    expect(board[44]).toMatchObject({ state: 'destroyed', machineType: 'artillery' });
    expect(board[99]).toMatchObject({ state: 'miss' });
    // Unshot machine cells must look exactly like any other unplayed cell.
    expect(board[22]).toEqual({ ...board[23]!, index: 22, label: board[22]!.label, square: board[22]!.square, blocked: board[22]!.blocked });
    expect(JSON.stringify(board.filter((c) => c.state === 'unplayed'))).not.toMatch(/machine/);
  });
});

describe('duplicate locator preference (C-4)', () => {
  it('is order independent', async () => {
    const { preferLocator } = await import('../src/index.js');
    expect(preferLocator(null, 'JO20')).toBe('JO20');
    expect(preferLocator('ZZ99', 'JO20')).toBe('JO20');
    expect(preferLocator('JO20AB', 'JO20')).toBe('JO20');
    expect(preferLocator('JO20', 'JO20AB')).toBe('JO20');
    expect(preferLocator(null, null)).toBeNull();
  });
});

describe('mode groups (spec 019)', () => {
  const contacts = () =>
    ['SSB', 'FM', 'DIGITALVOICE', 'FT8', 'CW', 'SSTV'].map((mode, i) => ({
      ...q(i, loc(21), { fingerprint: `G4ZAM|DL${i}ZZ|${T0 + i * 60}|20m|${mode}` }),
      mode,
    }));
  const consumedModes = (rules: GameRules) => selectConsumed({ qsos: contacts(), rules, window: WINDOW }).consumed.map((c) => c.mode);

  it('scores a group month exactly like the same list written by hand', () => {
    const expanded = { ...DEFAULT_RULES, ...expandModeChoice(['phone']) };
    const byHand = { ...DEFAULT_RULES, modes: [...expanded.modes] };
    expect(consumedModes(expanded)).toEqual(consumedModes(byHand));
    expect(consumedModes(expanded)).toEqual(['SSB', 'FM', 'DIGITALVOICE']);
  });

  it("follows the month's saved list, not the installed kit (SC-1904)", () => {
    // A month saved when the phone group had no FM: FM contacts must still not count on replay.
    const older = expandModeChoice(['phone']).modes.filter((m) => m !== 'FM');
    const rules: GameRules = { ...DEFAULT_RULES, modeChoice: ['phone'], modes: older };
    expect(consumedModes(rules)).toEqual(['SSB', 'DIGITALVOICE']);
  });
});
