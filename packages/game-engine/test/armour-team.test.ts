/** Armoured machines and team months: ADR-0021. */
import { describe, expect, it } from 'vitest';
import { monthWindow, type GameRules } from '@war-machines/shared';
import {
  DEFAULT_RULES,
  computeGameResults,
  computePlayerResult,
  playerBoard,
  validateRules,
  type EngineQso,
  type FleetMachine,
  type GamePlayerInput,
} from '../src/index.js';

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
/** A contact by station `st` at T0 + minute with the square of `cell`, working `worked` (default: a new station). */
function q(st: string, minute: number, cell: number, worked?: string): EngineQso {
  seq++;
  const at = T0 + minute * 60;
  const call = worked ?? `DL${seq}AA`;
  return { fingerprint: `${st}|${call}|${seq}|${at}|20m|FT8`, workedCallsign: call, qsoAt: at, band: '20m', locator: loc(cell), mode: 'FT8' };
}

const solo = (qsos: EngineQso[], rules: GameRules) => computePlayerResult({ qsos, rules, fleet: FLEET, window: WINDOW });
const BONUS = DEFAULT_RULES.scoring.destroyBonus;

describe('armour in individual months', () => {
  const armoured: GameRules = { ...DEFAULT_RULES, armour: 2 };

  it('needs every square hit twice, by contacts with different stations', () => {
    const r = solo([q('A', 1, 21), q('A', 2, 21), q('A', 3, 22), q('A', 4, 22)], armoured);
    expect(r).toMatchObject({ hits: 4, machinesDestroyed: 1, uniqueShots: 2, duplicateSquareContacts: 0, score: 4 + BONUS });
    expect(r.outcomes.map((o) => o.kind)).toEqual(['shot_hit', 'shot_hit', 'shot_hit', 'shot_hit']);
    expect(r.outcomes[3]!.destroyedOrdinal).toBe(0);
    expect(r.shots.map((s) => [s.cell, s.hits])).toEqual([
      [21, 2],
      [22, 2],
    ]);
  });

  it('does not destroy a machine until every square is knocked out', () => {
    const r = solo([q('A', 1, 21), q('A', 2, 21), q('A', 3, 22)], armoured);
    expect(r).toMatchObject({ hits: 3, machinesDestroyed: 0, score: 3 });
  });

  it('counts the same station again, a full square or a repeat miss as repeat squares', () => {
    const r = solo([q('A', 1, 21, 'DL1XX'), q('A', 2, 21, 'DL1XX'), q('A', 3, 21), q('A', 4, 21), q('A', 5, 0), q('A', 6, 0)], armoured);
    expect(r.outcomes.map((o) => o.kind)).toEqual(['shot_hit', 'duplicate_square', 'shot_hit', 'duplicate_square', 'shot_miss', 'duplicate_square']);
    expect(r).toMatchObject({ hits: 2, duplicateSquareContacts: 3 });
  });

  it('shows the damage on the board', () => {
    const r = solo([q('A', 1, 21), q('A', 2, 22), q('A', 3, 22)], armoured);
    const board = playerBoard(r, FLEET, armoured);
    expect(board[21]).toMatchObject({ state: 'hit', damage: { hits: 1, needed: 2 } });
    expect(board[22]).toMatchObject({ state: 'hit', damage: { hits: 2, needed: 2 } });
    expect(board[0]!.damage).toBeUndefined();
  });

  it('leaves unarmoured months exactly as before', () => {
    const r = solo([q('A', 1, 21), q('A', 2, 21), q('A', 3, 22)], DEFAULT_RULES);
    expect(r.outcomes.map((o) => o.kind)).toEqual(['shot_hit', 'duplicate_square', 'shot_hit']);
    expect(r).toMatchObject({ hits: 2, machinesDestroyed: 1, score: 2 + BONUS });
    expect(playerBoard(r, FLEET, DEFAULT_RULES)[21]!.damage).toBeUndefined();
  });
});

describe('team months', () => {
  const team: GameRules = { ...DEFAULT_RULES, hitMode: 'team', armour: 2 };
  const run = (players: GamePlayerInput[], rules: GameRules = team) => computeGameResults({ players, rules, fleet: FLEET, window: WINDOW });

  it('takes each square’s hits from different players, earliest first, and all of them score', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 21), q('A', 2, 21)] }; // A's second contact is a repeat
    const b = { playerId: 2, qsos: [q('B', 5, 21)] };
    const c = { playerId: 3, qsos: [q('C', 9, 21)] }; // square already full
    const { results, shared } = run([a, b, c]);
    expect(shared!.hitsByCell.get(21)!.map((h) => h.playerId)).toEqual([1, 2]);
    expect(results.get(1)).toMatchObject({ hits: 1, score: 1, duplicateSquareContacts: 1 });
    expect(results.get(2)).toMatchObject({ hits: 1, score: 1 });
    expect(results.get(3)).toMatchObject({ hits: 0, score: 0, takenSquares: 1 });
  });

  it('gives the destroy bonus to everyone who hit the machine, on their own last hit', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 21), q('A', 2, 22)] };
    const b = { playerId: 2, qsos: [q('B', 3, 21), q('B', 4, 22)] }; // B's hit on 22 completes the tank
    const c = { playerId: 3, qsos: [q('C', 5, 44)] }; // did not touch the tank
    const { results, shared } = run([a, b, c]);
    expect(shared!.completedBy.get(0)).toMatchObject({ playerId: 2, cell: 22 });
    expect(results.get(1)).toMatchObject({ hits: 2, machinesDestroyed: 1, score: 2 + BONUS });
    expect(results.get(1)!.outcomes[1]!.destroyedOrdinal).toBe(0);
    expect(results.get(2)).toMatchObject({ hits: 2, machinesDestroyed: 1, score: 2 + BONUS });
    expect(results.get(3)).toMatchObject({ hits: 1, machinesDestroyed: 0, score: 1 });
  });

  it('shows everyone’s hits and the damage on each board, but not other players’ misses', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 21), q('A', 2, 0)] };
    const b = { playerId: 2, qsos: [q('B', 3, 21), q('B', 4, 22)] };
    const { results, shared } = run([a, b]);
    const names = new Map([
      [1, 'M0AAA'],
      [2, 'M0BBB'],
    ]);
    const boardOf = (id: number) => playerBoard(results.get(id)!, FLEET, team, { hits: shared!, playerId: id, callsignOf: (p) => names.get(p)! });
    expect(boardOf(1)[21]).toMatchObject({ state: 'hit', hitBy: ['M0AAA', 'M0BBB'], damage: { hits: 2, needed: 2 } });
    expect(boardOf(1)[22]).toMatchObject({ state: 'hit', claimedBy: 'M0BBB', hitBy: ['M0BBB'], damage: { hits: 1, needed: 2 } });
    expect(boardOf(2)[0]!.state).toBe('unplayed');
  });

  it('gives identical results for any order of players and contacts', () => {
    const players: GamePlayerInput[] = [1, 2, 3, 4].map((id) => ({
      playerId: id,
      qsos: [21, 22, 44, 54, 0, 7, 17, 27, 37].map((cell, i) => q(`P${id}`, (i * 7 + id * 3) % 50, cell)),
    }));
    const base = run(players);
    const key = (r: ReturnType<typeof run>) => JSON.stringify([...r.results.entries()].sort((x, y) => x[0] - y[0]));
    for (let k = 0; k < 20; k++) {
      const shuffled = [...players].sort(() => Math.random() - 0.5).map((p) => ({ ...p, qsos: [...p.qsos].sort(() => Math.random() - 0.5) }));
      expect(key(run(shuffled))).toBe(key(base));
    }
    const hits = [...base.results.values()].reduce((n, r) => n + r.hits, 0);
    expect(hits).toBe([...base.shared!.hitsByCell.values()].reduce((n, l) => n + l.length, 0));
  });

  it('with armour 1, the first hit holds the square and all contributors share the bonus', () => {
    const a = { playerId: 1, qsos: [q('A', 1, 21)] };
    const b = { playerId: 2, qsos: [q('B', 2, 22), q('B', 3, 21)] };
    const { results } = run([a, b], { ...DEFAULT_RULES, hitMode: 'team' });
    expect(results.get(1)).toMatchObject({ hits: 1, machinesDestroyed: 1, score: 1 + BONUS });
    expect(results.get(2)).toMatchObject({ hits: 1, takenSquares: 1, machinesDestroyed: 1, score: 1 + BONUS });
  });
});

describe('rule validation', () => {
  it('accepts the new rules and rejects bad combinations', () => {
    expect(() => validateRules({ ...DEFAULT_RULES, armour: 3, hitMode: 'team', hideFleet: true })).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, armour: 2 })).not.toThrow();
    expect(() => validateRules({ ...DEFAULT_RULES, armour: 0 })).toThrow(/armour/);
    expect(() => validateRules({ ...DEFAULT_RULES, armour: 6 })).toThrow(/armour/);
    expect(() => validateRules({ ...DEFAULT_RULES, armour: 2, hitMode: 'shared' })).toThrow(/team/);
    expect(() => validateRules({ ...DEFAULT_RULES, hideFleet: 'yes' as unknown as boolean })).toThrow(/hideFleet/);
  });
});
