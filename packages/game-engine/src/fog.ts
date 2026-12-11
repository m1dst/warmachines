/**
 * Fog and thick fog (spec 017, ADR-0027): what a player may see of a month while its fog is in force.
 * Pure functions applied after scoring; they never change a result, only what is sent. The decision
 * of whether the fog is in force (until the month is finalised) belongs to the caller.
 */
import { isoUtc, type BoardCell, type GameRules, type PlayerCounters } from '@war-machines/shared';
import { cellLabel, cellSquare } from './region.js';
import type { PlayerResult, QsoOutcome } from './scoring.js';

/** The board with every `blocked` flag cleared, so it says nothing about the mask (fog and thick fog). */
export function unmaskBoard(cells: readonly BoardCell[]): BoardCell[] {
  return cells.map((c) => (c.blocked ? { ...c, blocked: false } : c));
}

/** Outcomes that put a shot on the board, whatever it hit (research R6): every one is "fired". */
const ON_BOARD: ReadonlySet<QsoOutcome['kind']> = new Set(['shot_hit', 'shot_miss', 'duplicate_square', 'taken']);

/**
 * The board as a player in thick fog may see it: each square they fired at is `fired`, with their
 * first contact on it, and every other square is `unplayed`. Built from the player's outcomes and
 * the rules only, never the fleet, so it cannot depend on where the machines are.
 */
export function thickFogBoard(outcomes: readonly QsoOutcome[], rules: Pick<GameRules, 'region'>): BoardCell[] {
  const first = new Map<number, QsoOutcome>();
  for (const o of outcomes) if (o.cell !== undefined && ON_BOARD.has(o.kind) && !first.has(o.cell)) first.set(o.cell, o);
  const { cols, rows } = rules.region;
  return Array.from({ length: cols * rows }, (_, index): BoardCell => {
    const base: BoardCell = { index, label: cellLabel(index, rules.region), square: cellSquare(index, rules.region), state: 'unplayed', blocked: false };
    const o = first.get(index);
    return o ? { ...base, state: 'fired', shotAt: isoUtc(o.qsoAt), shotBy: o.workedCallsign } : base;
  });
}

/** The player's counters in thick fog (research R5): every count a hit can change is withheld. */
export function thickFogCounters(r: PlayerResult): PlayerCounters {
  return {
    eligibleQsos: r.eligibleQsos,
    consumedQsos: r.consumedQsos,
    remainingAllowance: r.remainingAllowance,
    onBoardContacts: r.onBoardContacts,
    uniqueShots: null,
    duplicateSquareContacts: null,
    missingLocator: r.missingLocator,
    outOfBoard: r.outOfBoard,
    takenSquares: null,
    lateUploads: r.lateUploads,
    hits: null,
    machinesDestroyed: null,
    score: null,
  };
}
