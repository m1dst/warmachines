/**
 * End-of-month summary ("Month in numbers", spec 014, ADR-0023). While a month is open each player's
 * result row keeps a compact shot record; when the month is finalised these records are added up
 * here, with no replay of any contact. Pure: no I/O, deterministic for the same input.
 *
 * Privacy: a shot record holds no worked callsign, and the summary names players by id only (the
 * Worker turns ids into callsigns when the summary is read, so a later account deletion shows as
 * "Deleted player"). With the fleet unrevealed the summary names no square (Principle V).
 */
import type { GameRules } from '@war-machines/shared';
import type { FleetMachine } from './fleet.js';
import { cellSquare } from './region.js';
import { isMonthWide, type PlayerResult } from './scoring.js';

/** `s`: shots in firing order as [cell, hit 0/1, qsoAt]; `d`: machines destroyed as [ordinal, at]. */
export interface ShotRecord {
  s: [number, 0 | 1, number][];
  d: [number, number][];
}

export function shotRecord(result: Pick<PlayerResult, 'shots' | 'destroyed'>): ShotRecord {
  return {
    s: result.shots.map((x) => [x.cell, x.hit ? 1 : 0, x.qsoAt]),
    d: result.destroyed.map((x) => [x.ordinal, x.at]),
  };
}

/** Reads a stored record; anything malformed counts as no record. */
export function parseShotRecord(json: string | null | undefined): ShotRecord | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as Partial<ShotRecord>;
    if (!Array.isArray(v.s) || !Array.isArray(v.d)) return null;
    return { s: v.s, d: v.d } as ShotRecord;
  } catch {
    return null;
  }
}

export interface SummaryRow {
  playerId: number;
  score: number;
  /** Null for rows saved before shot records existed: they count only in `players` and `averageScore`. */
  shots: ShotRecord | null;
}

/** The stored form: players by id, times in Unix seconds. */
export interface StoredMonthSummary {
  players: number;
  averageScore: number;
  squaresNeverPlayed: number | null;
  mostShot: { square: string; players: number } | null;
  firstHit: { playerId: number; at: number; square?: string } | null;
  longestSurvivor: { type: string; name: string; squares: string[]; destroyedAt?: number; neverFound: boolean } | null;
  fleetDestroyed: { at: number; by: number[] } | null;
}

/**
 * Adds up the shot records of the players in the final standings. `revealed`: the fleet is public,
 * so statistics may name squares and machines.
 */
export function summariseMonth(rows: readonly SummaryRow[], fleet: readonly FleetMachine[], rules: GameRules, revealed: boolean): StoredMonthSummary {
  const players = rows.length;
  const averageScore = players ? Math.round((rows.reduce((a, r) => a + r.score, 0) / players) * 10) / 10 : 0;
  const recorded = rows.filter((r) => r.shots !== null);
  if (recorded.length === 0)
    return { players, averageScore, squaresNeverPlayed: null, mostShot: null, firstHit: null, longestSurvivor: null, fleetDestroyed: null };

  const square = (cell: number) => cellSquare(cell, rules.region);
  const total = rules.region.cols * rules.region.rows;

  // Which players shot each square.
  const shooters = new Map<number, Set<number>>();
  for (const r of recorded) for (const [cell] of r.shots!.s) (shooters.get(cell) ?? shooters.set(cell, new Set()).get(cell)!).add(r.playerId);
  let squaresNeverPlayed = 0;
  for (let i = 0; i < total; i++) if (rules.mask.cells[i] === '1' && !shooters.has(i)) squaresNeverPlayed++;

  let mostShot: StoredMonthSummary['mostShot'] = null;
  if (revealed) {
    let best = -1;
    let count = 0;
    for (let i = 0; i < total; i++) {
      const n = shooters.get(i)?.size ?? 0;
      if (n > count) {
        best = i;
        count = n;
      }
    }
    if (best >= 0) mostShot = { square: square(best), players: count };
  }

  // First hit of the month: earliest contact time, then board order, then player id.
  let first: { playerId: number; at: number; cell: number } | null = null;
  for (const r of recorded)
    for (const [cell, hit, at] of r.shots!.s) {
      if (!hit) continue;
      if (!first || at < first.at || (at === first.at && (cell < first.cell || (cell === first.cell && r.playerId < first.playerId))))
        first = { playerId: r.playerId, at, cell };
    }
  const firstHit = first ? { playerId: first.playerId, at: first.at, ...(revealed ? { square: square(first.cell) } : {}) } : null;

  // When each machine fell. Individual months: the first time anyone destroyed it. Shared and team
  // months: one fall, credited to whoever completed it; in team months every player who hit it records
  // their own last hit, so the fall is the latest of those.
  const monthWide = isMonthWide(rules);
  const fell = new Map<number, number>();
  for (const r of recorded)
    for (const [ordinal, at] of r.shots!.d) {
      const held = fell.get(ordinal);
      if (held === undefined || (monthWide ? at > held : at < held)) fell.set(ordinal, at);
    }

  let longestSurvivor: StoredMonthSummary['longestSurvivor'] = null;
  if (revealed && fleet.length) {
    const neverFound = fleet.find((m) => !fell.has(m.ordinal));
    const pick = neverFound ?? [...fleet].sort((a, b) => fell.get(b.ordinal)! - fell.get(a.ordinal)! || a.ordinal - b.ordinal)[0]!;
    longestSurvivor = {
      type: pick.type,
      name: pick.name,
      squares: pick.cells.map(square),
      ...(neverFound ? {} : { destroyedAt: fell.get(pick.ordinal)! }),
      neverFound: !!neverFound,
    };
  }

  let fleetDestroyed: StoredMonthSummary['fleetDestroyed'] = null;
  if (monthWide && fleet.length && fleet.every((m) => fell.has(m.ordinal))) {
    const firstHitOf = new Map<number, number>();
    for (const r of recorded)
      for (const [, hit, at] of r.shots!.s) if (hit && (!firstHitOf.has(r.playerId) || at < firstHitOf.get(r.playerId)!)) firstHitOf.set(r.playerId, at);
    const by = [...firstHitOf.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]).map(([id]) => id);
    fleetDestroyed = { at: Math.max(...fleet.map((m) => fell.get(m.ordinal)!)), by };
  }

  return { players, averageScore, squaresNeverPlayed, mostShot, firstHit, longestSurvivor, fleetDestroyed };
}
