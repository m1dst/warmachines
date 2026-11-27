/**
 * Pure scoring: chronological allowance, shots, hits, destruction, counters (ADR-0005).
 * Input QSOs must already be attributed to the player (station identity checked by the caller
 * using @war-machines/shared). QSOs outside the game window or in a mode the rules do not count
 * are ignored defensively.
 */
import { isModeAllowed, type Achievement, type GameRules } from '@war-machines/shared';
import type { FleetMachine } from './fleet.js';
import { cellIndex, locatorToCell } from './region.js';
import { parseLocator } from '@war-machines/shared';

export interface EngineQso {
  fingerprint: string;
  workedCallsign: string;
  /** Unix seconds, UTC. */
  qsoAt: number;
  band: string;
  /** Locator as logged (validated on replay); null when missing. */
  locator: string | null;
  /** Normalised mode; absent means FT8 (inputs from before modes were configurable). */
  mode?: string;
}

export interface GameWindow {
  start: number;
  end: number;
}

export type OutcomeKind = 'shot_hit' | 'shot_miss' | 'duplicate_square' | 'missing_locator' | 'invalid_locator' | 'out_of_board';

export interface QsoOutcome {
  /** 1-based position in the consumed sequence. */
  index: number;
  fingerprint: string;
  workedCallsign: string;
  qsoAt: number;
  band: string;
  locator: string | null;
  kind: OutcomeKind;
  cell?: number;
  points: number;
  destroyedOrdinal?: number;
}

export interface Shot {
  cell: number;
  qsoIndex: number;
  qsoAt: number;
  workedCallsign: string;
  hit: boolean;
  machineOrdinal: number | null;
}

export interface PlayerResult {
  eligibleQsos: number;
  consumedQsos: number;
  remainingAllowance: number;
  onBoardContacts: number;
  uniqueShots: number;
  duplicateSquareContacts: number;
  missingLocator: number;
  outOfBoard: number;
  hits: number;
  machinesDestroyed: number;
  score: number;
  qsosToFinalScore: number | null;
  lastScoringAt: number | null;
  achievements: Achievement[];
  shots: Shot[];
  destroyed: { ordinal: number; qsoIndex: number; at: number }[];
  outcomes: QsoOutcome[];
}

/** Stable total order: (qsoAt, workedCallsign, band, fingerprint). Returns a new array. */
export function sortEligibleQsos<T extends EngineQso>(qsos: readonly T[]): T[] {
  return [...qsos].sort((a, b) => a.qsoAt - b.qsoAt || cmp(a.workedCallsign, b.workedCallsign) || cmp(a.band, b.band) || cmp(a.fingerprint, b.fingerprint));
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function computePlayerResult(input: { qsos: readonly EngineQso[]; rules: GameRules; fleet: readonly FleetMachine[]; window: GameWindow }): PlayerResult {
  const { rules, fleet, window } = input;
  const seen = new Set<string>();
  const inWindow: EngineQso[] = [];
  // With `locatorRequired`, contacts without a valid locator are ignored before the allowance cap.
  let ignoredNoLocator = 0;
  for (const q of input.qsos) {
    if (q.qsoAt < window.start || q.qsoAt >= window.end) continue;
    if (!isModeAllowed(rules, q.mode ?? 'FT8')) continue;
    if (seen.has(q.fingerprint)) continue;
    seen.add(q.fingerprint);
    if (rules.locatorRequired && (q.locator === null || parseLocator(q.locator) === null)) {
      ignoredNoLocator++;
      continue;
    }
    inWindow.push(q);
  }
  const ordered = sortEligibleQsos(inWindow);
  const consumed = ordered.slice(0, rules.qsoAllowance);

  const machineAt = new Map<number, number>();
  for (const m of fleet) for (const c of m.cells) machineAt.set(c, m.ordinal);
  const remainingCells = new Map<number, number>(fleet.map((m) => [m.ordinal, m.cells.length]));

  const shotCells = new Set<number>();
  const shots: Shot[] = [];
  const destroyed: PlayerResult['destroyed'] = [];
  const outcomes: QsoOutcome[] = [];
  let score = 0;
  let hits = 0;
  let onBoard = 0;
  let duplicates = 0;
  let missing = 0;
  let outOfBoard = 0;
  let qsosToFinalScore: number | null = null;
  let lastScoringAt: number | null = null;

  consumed.forEach((q, i) => {
    const index = i + 1;
    const base = { index, fingerprint: q.fingerprint, workedCallsign: q.workedCallsign, qsoAt: q.qsoAt, band: q.band, locator: q.locator };
    if (q.locator === null || q.locator.trim() === '') {
      missing++;
      outcomes.push({ ...base, kind: 'missing_locator', points: 0 });
      return;
    }
    if (!parseLocator(q.locator)) {
      missing++;
      outcomes.push({ ...base, kind: 'invalid_locator', points: 0 });
      return;
    }
    const cellPos = locatorToCell(q.locator, rules.region);
    if (!cellPos) {
      outOfBoard++;
      outcomes.push({ ...base, kind: 'out_of_board', points: 0 });
      return;
    }
    onBoard++;
    const cell = cellIndex(cellPos, rules.region);
    if (shotCells.has(cell)) {
      duplicates++;
      outcomes.push({ ...base, kind: 'duplicate_square', cell, points: 0 });
      return;
    }
    shotCells.add(cell);
    const ordinal = machineAt.get(cell);
    if (ordinal === undefined) {
      shots.push({ cell, qsoIndex: index, qsoAt: q.qsoAt, workedCallsign: q.workedCallsign, hit: false, machineOrdinal: null });
      outcomes.push({ ...base, kind: 'shot_miss', cell, points: 0 });
      return;
    }
    hits++;
    let points = rules.scoring.hitPoints;
    const left = remainingCells.get(ordinal)! - 1;
    remainingCells.set(ordinal, left);
    let destroyedOrdinal: number | undefined;
    if (left === 0) {
      points += rules.scoring.destroyBonus;
      destroyed.push({ ordinal, qsoIndex: index, at: q.qsoAt });
      destroyedOrdinal = ordinal;
    }
    score += points;
    if (points > 0) {
      qsosToFinalScore = index;
      lastScoringAt = q.qsoAt;
    }
    shots.push({ cell, qsoIndex: index, qsoAt: q.qsoAt, workedCallsign: q.workedCallsign, hit: true, machineOrdinal: ordinal });
    outcomes.push({ ...base, kind: 'shot_hit', cell, points, ...(destroyedOrdinal !== undefined ? { destroyedOrdinal } : {}) });
  });

  const achievements: Achievement[] = [];
  if (destroyed.length >= 1) achievements.push('first_destroyed');
  if (destroyed.length >= 3) achievements.push('three_destroyed');
  if (fleet.length > 0 && destroyed.length === fleet.length) achievements.push('fleet_destroyed');

  return {
    eligibleQsos: ordered.length,
    consumedQsos: consumed.length,
    remainingAllowance: Math.max(0, rules.qsoAllowance - consumed.length),
    onBoardContacts: onBoard,
    uniqueShots: shotCells.size,
    duplicateSquareContacts: duplicates,
    missingLocator: missing + ignoredNoLocator,
    outOfBoard,
    hits,
    machinesDestroyed: destroyed.length,
    score,
    qsosToFinalScore,
    lastScoringAt,
    achievements,
    shots,
    destroyed,
    outcomes,
  };
}
