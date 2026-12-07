/** End-of-month summary (spec 014, ADR-0023). */
import { describe, expect, it } from 'vitest';
import type { GameRules } from '@war-machines/shared';
import { DEFAULT_RULES, cellSquare, parseShotRecord, shotRecord, summariseMonth, type FleetMachine, type ShotRecord, type SummaryRow } from '../src/index.js';

const FLEET: FleetMachine[] = [
  { ordinal: 0, type: 'tank', name: 'Tank', length: 2, cells: [21, 22] },
  { ordinal: 1, type: 'command', name: 'Command Vehicle', length: 3, cells: [44, 54, 64] },
];
const RULES: GameRules = { ...DEFAULT_RULES, fleet: [] };
const sq = (c: number) => cellSquare(c, RULES.region);
const eligible = [...RULES.mask.cells].filter((c) => c === '1').length;

const row = (playerId: number, score: number, s: ShotRecord['s'], d: ShotRecord['d'] = []): SummaryRow => ({ playerId, score, shots: { s, d } });

describe('shotRecord', () => {
  it('keeps cell, hit and time for each shot in firing order, and destroyed machines, with no worked callsign', () => {
    const rec = shotRecord({
      shots: [
        { cell: 5, qsoIndex: 1, qsoAt: 100, workedCallsign: 'DL1AAA', hit: false, machineOrdinal: null, hits: 0 },
        { cell: 21, qsoIndex: 2, qsoAt: 200, workedCallsign: 'DL2BBB', hit: true, machineOrdinal: 0, hits: 1 },
      ],
      destroyed: [{ ordinal: 0, qsoIndex: 3, at: 300 }],
    });
    expect(rec).toEqual({
      s: [
        [5, 0, 100],
        [21, 1, 200],
      ],
      d: [[0, 300]],
    });
    expect(JSON.stringify(rec)).not.toMatch(/DL\d/);
    expect(parseShotRecord(JSON.stringify(rec))).toEqual(rec);
    expect(parseShotRecord(null)).toBeNull();
    expect(parseShotRecord('{broken')).toBeNull();
    expect(parseShotRecord('{"s":1}')).toBeNull();
  });
});

describe('summariseMonth', () => {
  it('counts the players in the final standings and their mean score to one decimal place', () => {
    const s = summariseMonth([row(1, 10, []), row(2, 3, []), row(3, 0, [])], FLEET, RULES, true);
    expect(s.players).toBe(3);
    expect(s.averageScore).toBe(4.3);
    expect(summariseMonth([], FLEET, RULES, true)).toMatchObject({ players: 0, averageScore: 0 });
  });

  it('rows without a shot record count only towards players and the average', () => {
    const legacy: SummaryRow[] = [
      { playerId: 1, score: 8, shots: null },
      { playerId: 2, score: 2, shots: null },
    ];
    expect(summariseMonth(legacy, FLEET, RULES, true)).toEqual({
      players: 2,
      averageScore: 5,
      squaresNeverPlayed: null,
      mostShot: null,
      firstHit: null,
      longestSurvivor: null,
      fleetDestroyed: null,
    });
    const mixed = summariseMonth([...legacy, row(3, 1, [[5, 0, 100]])], FLEET, RULES, true);
    expect(mixed.players).toBe(3);
    expect(mixed.squaresNeverPlayed).toBe(eligible - (RULES.mask.cells[5] === '1' ? 1 : 0));
  });

  it('names players by id only', () => {
    const s = summariseMonth([row(7, 1, [[21, 1, 100]])], FLEET, RULES, true);
    expect(s.firstHit).toEqual({ playerId: 7, at: 100, square: sq(21) });
    expect(JSON.stringify(s)).not.toMatch(/callsign/i);
  });

  it('squares never played, most-shot square (ties by board order), first hit and the longest survivor', () => {
    const rows = [
      row(
        1,
        7,
        [
          [30, 0, 50],
          [21, 1, 300],
          [22, 1, 400],
        ],
        [[0, 400]],
      ),
      row(2, 1, [
        [30, 0, 60],
        [44, 1, 200],
      ]),
      row(3, 0, [
        [31, 0, 70],
        [30, 0, 80],
      ]),
    ];
    const s = summariseMonth(rows, FLEET, RULES, true);
    const shotSquares = new Set([30, 21, 22, 44, 31].filter((c) => RULES.mask.cells[c] === '1'));
    expect(s.squaresNeverPlayed).toBe(eligible - shotSquares.size);
    expect(s.mostShot).toEqual({ square: sq(30), players: 3 });
    expect(s.firstHit).toEqual({ playerId: 2, at: 200, square: sq(44) });
    // The command vehicle was never destroyed by anyone.
    expect(s.longestSurvivor).toEqual({ type: 'command', name: 'Command Vehicle', squares: [44, 54, 64].map(sq), neverFound: true });
    expect(s.fleetDestroyed).toBeNull(); // individual month
  });

  it('longest survivor is the machine whose first destruction by anyone came last', () => {
    const rows = [
      row(
        1,
        20,
        [],
        [
          [0, 500],
          [1, 900],
        ],
      ),
      row(
        2,
        20,
        [],
        [
          [1, 700],
          [0, 800],
        ],
      ),
    ];
    const s = summariseMonth(rows, FLEET, RULES, true);
    // Tank first fell at 500, command vehicle at 700: the command vehicle survived longest.
    expect(s.longestSurvivor).toEqual({ type: 'command', name: 'Command Vehicle', squares: [44, 54, 64].map(sq), destroyedAt: 700, neverFound: false });
  });

  it('with the fleet unrevealed names no square and no machine', () => {
    const rows = [
      row(
        1,
        7,
        [
          [21, 1, 300],
          [30, 0, 50],
        ],
        [[0, 400]],
      ),
      row(2, 1, [[30, 0, 60]]),
    ];
    const s = summariseMonth(rows, FLEET, RULES, false);
    expect(s.mostShot).toBeNull();
    expect(s.longestSurvivor).toBeNull();
    expect(s.firstHit).toEqual({ playerId: 1, at: 300 });
    expect(typeof s.squaresNeverPlayed).toBe('number');
    const text = JSON.stringify(s);
    for (let c = 0; c < 100; c++) expect(text).not.toContain(`"${sq(c)}"`);
  });

  it('team and shared months: when the last machine fell and everyone credited with a hit', () => {
    const team: GameRules = { ...RULES, hitMode: 'team' };
    // Team: each player who hit a machine records their own last hit on it; the fall is the latest.
    const rows = [
      row(
        1,
        9,
        [
          [21, 1, 100],
          [44, 1, 300],
        ],
        [
          [0, 100],
          [1, 300],
        ],
      ),
      row(
        2,
        9,
        [
          [22, 1, 150],
          [54, 1, 250],
          [64, 1, 600],
        ],
        [
          [0, 150],
          [1, 600],
        ],
      ),
      row(3, 0, [[30, 0, 50]]),
    ];
    const s = summariseMonth(rows, FLEET, team, true);
    expect(s.fleetDestroyed).toEqual({ at: 600, by: [1, 2] });
    // Not every machine down: no fleet-destroyed entry.
    expect(summariseMonth([row(1, 6, [[21, 1, 100]], [[0, 100]])], FLEET, { ...RULES, hitMode: 'shared' }, true).fleetDestroyed).toBeNull();
    // Shared: only the completing claimant records each machine.
    const shared = summariseMonth([row(1, 1, [[21, 1, 100]], [[0, 120]]), row(2, 1, [[44, 1, 90]], [[1, 400]])], FLEET, { ...RULES, hitMode: 'shared' }, true);
    expect(shared.fleetDestroyed).toEqual({ at: 400, by: [2, 1] });
  });
});
