/** Shared hits ("first come, first served") months: spec 010, ADR-0016. */
import { describe, expect, it } from 'vitest';
import { monthWindow, type GameRules } from '@war-machines/shared';
import { DEFAULT_RULES, computeGameResults, validateRules, type EngineQso, type FleetMachine, type GamePlayerInput } from '../src/index.js';

const WINDOW = monthWindow('2026-11')!;
const T0 = WINDOW.start;

// Tank B3-C3 (cells 21, 22); artillery E5-E6 (44, 54); the rest far away.
const FLEET: FleetMachine[] = [
  { ordinal: 0, type: 'tank', name: 'Tank', length: 2, cells: [21, 22] },
  { ordinal: 1, type: 'artillery', name: 'Artillery Battery', length: 2, cells: [44, 54] },
  { ordinal: 2, type: 'fighter', name: 'Fighter Squadron', length: 3, cells: [66, 67, 68] },
  { ordinal: 3, type: 'missile', name: 'Missile Launcher', length: 3, cells: [80, 81, 82] },
  { ordinal: 4, type: 'command', name: 'Command Vehicle', length: 4, cells: [7, 17, 27, 37] },
];

function loc(idx: number): string {
  const col = idx % 10;
  const row = Math.floor(idx / 10);
  const lon = 2 + col * 2 + 180;
  const lat = 53 - row - 1 + 90;
  return String.fromCharCode(65 + Math.floor(lon / 20)) + String.fromCharCode(65 + Math.floor(lat / 10)) + Math.floor((lon % 20) / 2) + (lat % 10);
}

let seq = 0;
/** A contact by station `st` at T0 + minute with the square of `cell` (or no locator). */
function q(st: string, minute: number, cell: number | null): EngineQso {
  seq++;
  const at = T0 + minute * 60;
  return {
    fingerprint: `${st}|W${seq}|${at}|20m|FT8`,
    workedCallsign: `DL${seq}AA`,
    qsoAt: at,
    band: '20m',
    locator: cell === null ? null : loc(cell),
    mode: 'FT8',
  };
}

const shared: GameRules = { ...DEFAULT_RULES, hitMode: 'shared' };
const run = (players: GamePlayerInput[], rules: GameRules = shared) => computeGameResults({ players, rules, fleet: FLEET, window: WINDOW });

describe('shared hits', () => {
  it('gives a machine square to the earliest QSO, whoever uploaded first', () => {
    const a = { playerId: 1, qsos: [q('A', 10, 21)] };
    const b = { playerId: 2, qsos: [q('B', 5, 21)] }; // B worked it earlier on the air
    const { results, shared: s } = run([a, b]);
    expect(s!.claims.get(21)).toMatchObject({ playerId: 2 });
    expect(results.get(2)).toMatchObject({ hits: 1, score: 1, takenSquares: 0 });
    expect(results.get(1)).toMatchObject({ hits: 0, score: 0, takenSquares: 1, consumedQsos: 1, uniqueShots: 0 });
    expect(results.get(1)!.outcomes.map((o) => o.kind)).toEqual(['taken']);
  });

  it('gives the destroy bonus to whoever completes the machine', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 21)] }; // first tank square
    const b = { playerId: 2, qsos: [q('B', 2, 22)] }; // completes the tank
    const { results, shared: s } = run([a, b]);
    expect(s!.completedBy.get(0)).toMatchObject({ playerId: 2, cell: 22 });
    expect(results.get(1)).toMatchObject({ hits: 1, machinesDestroyed: 0, score: 1 });
    expect(results.get(2)).toMatchObject({ hits: 1, machinesDestroyed: 1, score: 1 + DEFAULT_RULES.scoring.destroyBonus });
  });

  it('keeps misses private and repeat squares as repeats', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 0), q('A', 2, 21), q('A', 3, 21)] }; // miss, hit, repeat
    const b = { playerId: 2, qsos: [q('B', 4, 0)] }; // same miss square: still a miss for B
    const { results } = run([a, b]);
    expect(results.get(1)!.outcomes.map((o) => o.kind)).toEqual(['shot_miss', 'shot_hit', 'duplicate_square']);
    expect(results.get(2)!.outcomes.map((o) => o.kind)).toEqual(['shot_miss']);
  });

  it('breaks same-second ties deterministically, independent of input order', () => {
    const a = { playerId: 1, qsos: [q('A', 7, 44)] };
    const b = { playerId: 2, qsos: [q('B', 7, 44)] };
    const one = run([a, b]);
    const two = run([b, a]);
    expect(one.shared!.claims.get(44)!.playerId).toBe(two.shared!.claims.get(44)!.playerId);
    expect(one.shared!.claims.get(44)!.playerId).toBe(1); // fingerprint "A|…" sorts before "B|…"
  });

  it('gives identical results for any order of players and contacts (SC-1001)', () => {
    const players: GamePlayerInput[] = [1, 2, 3, 4].map((id) => ({
      playerId: id,
      qsos: [21, 22, 44, 54, 0, 7, 17, 27, 37, null].map((cell, i) => q(`P${id}`, (i * 7 + id * 3) % 50, cell)),
    }));
    const base = run(players);
    const key = (r: ReturnType<typeof run>) => JSON.stringify([...r.results.entries()].sort((x, y) => x[0] - y[0]));
    for (let k = 0; k < 20; k++) {
      const shuffled = [...players].sort(() => Math.random() - 0.5).map((p) => ({ ...p, qsos: [...p.qsos].sort(() => Math.random() - 0.5) }));
      expect(key(run(shuffled))).toBe(key(base));
    }
    // Every machine square is held by exactly one player, and hits add up to the claimed squares.
    const hits = [...base.results.values()].reduce((n, r) => n + r.hits, 0);
    expect(hits).toBe(base.shared!.claims.size);
  });

  it('only consumed contacts can claim: a contact beyond the allowance does not block others', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 0), q('A', 2, 21)] }; // with allowance 1, only the first counts
    const b = { playerId: 2, qsos: [q('B', 5, 21)] };
    const { results } = run([a, b], { ...shared, qsoAllowance: 1 });
    expect(results.get(2)).toMatchObject({ hits: 1 });
    expect(results.get(1)).toMatchObject({ hits: 0, consumedQsos: 1 });
  });

  it('leaves individual months exactly as before', () => {
    const a = { playerId: 1, qsos: [q('A', 10, 21)] };
    const b = { playerId: 2, qsos: [q('B', 5, 21)] };
    const { results, shared: s } = run([a, b], DEFAULT_RULES);
    expect(s).toBeNull();
    expect(results.get(1)).toMatchObject({ hits: 1, takenSquares: 0 });
    expect(results.get(2)).toMatchObject({ hits: 1, takenSquares: 0 });
  });
});

describe('band rule in scoring', () => {
  it('ignores contacts on bands the month does not count (no allowance, no shot)', () => {
    const p = { playerId: 1, qsos: [{ ...q('A', 1, 21), band: '40m' }, q('A', 2, 22)] };
    const r = computeGameResults({ players: [p], rules: { ...DEFAULT_RULES, bands: ['20m'] }, fleet: FLEET, window: WINDOW }).results.get(1)!;
    expect(r).toMatchObject({ eligibleQsos: 1, consumedQsos: 1, hits: 1 });
  });

  it('validates the band list', () => {
    expect(() => validateRules({ ...DEFAULT_RULES, bands: ['20m', '2m', '70cm'] })).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, bands: ['20M'] })).toThrow(/Unknown band/);
    expect(() => validateRules({ ...DEFAULT_RULES, bands: ['11m'] })).toThrow(/Unknown band/);
    expect(() => validateRules({ ...DEFAULT_RULES, bands: [] })).toThrow(/bands must be/);
  });
});
