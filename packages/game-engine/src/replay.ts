/**
 * Pipelines shared by the Worker, browser preview, admin rebuild and simulator:
 * raw records → normalised, attributed, fingerprinted engine QSOs → ranked game results.
 */
import {
  monthIdOf,
  normalizeQso,
  qsoFingerprint,
  resolveStation,
  type GameRules,
  type PlayerIdentity,
  type QsoInput,
  type QsoRejectReason,
  type StationSource,
} from '@war-machines/shared';
import { parseLocator } from '@war-machines/shared';
import type { FleetMachine } from './fleet.js';
import { rankResults } from './ranking.js';
import { computePlayerResult, sortEligibleQsos, type EngineQso, type GameWindow, type PlayerResult } from './scoring.js';

export interface PreparedQso extends EngineQso {
  stationCallsign: string;
  stationSource: StationSource;
  mode: string;
  monthId: string;
  /** Index of the first input record that produced this QSO. */
  sourceIndex: number;
}

export interface PrepareOutcome {
  accepted: PreparedQso[];
  rejected: { index: number; reason: QsoRejectReason }[];
}

/**
 * Deterministic choice between two locators recorded for the same contact (C-4): a valid
 * locator beats an invalid or missing one; otherwise the alphabetically smaller wins. The
 * Worker's upsert applies the same rule in SQL, so stored data never depends on upload order.
 */
export function preferLocator(a: string | null, b: string | null): string | null {
  if (a === null) return b;
  if (b === null) return a;
  const va = parseLocator(a) !== null;
  const vb = parseLocator(b) !== null;
  if (va !== vb) return va ? a : b;
  return a <= b ? a : b;
}

/** Normalises and attributes raw records for a player. Duplicate fingerprints are collapsed. */
export function prepareQsos(records: readonly QsoInput[], player: PlayerIdentity): PrepareOutcome {
  const accepted: PreparedQso[] = [];
  const rejected: PrepareOutcome['rejected'] = [];
  const byFingerprint = new Map<string, PreparedQso>();
  records.forEach((rec, index) => {
    const n = normalizeQso(rec);
    if (!n.ok) {
      rejected.push({ index, reason: n.reason });
      return;
    }
    const station = resolveStation(n.qso, player);
    if (!station.ok) {
      rejected.push({ index, reason: station.reason });
      return;
    }
    const fingerprint = qsoFingerprint(n.qso, station.stationBase);
    const locator = n.qso.locator ?? (n.qso.locatorStatus === 'invalid' ? (rec.grid ?? '').trim().toUpperCase().slice(0, 10) : null);
    const prior = byFingerprint.get(fingerprint);
    if (prior) {
      prior.locator = preferLocator(prior.locator, locator);
      return;
    }
    const q: PreparedQso = {
      fingerprint,
      workedCallsign: n.qso.workedCallsign,
      qsoAt: n.qso.qsoAt,
      band: n.qso.band,
      locator,
      stationCallsign: station.stationCallsign,
      stationSource: station.source,
      mode: n.qso.mode,
      monthId: monthIdOf(n.qso.qsoAt),
      sourceIndex: index,
    };
    byFingerprint.set(fingerprint, q);
    accepted.push(q);
  });
  return { accepted, rejected };
}

/**
 * Client-side payload cap (C-5): keep only the earliest `allowance` QSOs per month. The union
 * of per-upload earliest-N sets always contains the global earliest N, so nothing that could
 * count is ever dropped.
 */
export function earliestPerMonth<T extends PreparedQso>(qsos: readonly T[], allowance: number): T[] {
  const byMonth = new Map<string, T[]>();
  for (const q of qsos) {
    const list = byMonth.get(q.monthId) ?? [];
    list.push(q);
    byMonth.set(q.monthId, list);
  }
  const out: T[] = [];
  for (const month of [...byMonth.keys()].sort()) out.push(...sortEligibleQsos(byMonth.get(month)!).slice(0, allowance));
  return out;
}

export interface ReplayPlayer {
  key: string;
  qsos: readonly EngineQso[];
}

export interface ReplayEntry {
  key: string;
  rank: number;
  result: PlayerResult;
}

/** Replays a whole game for all players and ranks those with at least one eligible QSO (C-7). */
export function replayGame(input: { rules: GameRules; fleet: readonly FleetMachine[]; window: GameWindow; players: readonly ReplayPlayer[] }): ReplayEntry[] {
  const computed = input.players
    .map((p) => ({ key: p.key, result: computePlayerResult({ qsos: p.qsos, rules: input.rules, fleet: input.fleet, window: input.window }) }))
    .filter((e) => e.result.eligibleQsos > 0);
  const ranked = rankResults(
    computed.map((e) => ({
      ...e,
      score: e.result.score,
      machinesDestroyed: e.result.machinesDestroyed,
      hits: e.result.hits,
      qsosToFinalScore: e.result.qsosToFinalScore,
      lastScoringAt: e.result.lastScoringAt,
    })),
    (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  return ranked.map((r) => ({ key: r.key, rank: r.rank, result: r.result }));
}
