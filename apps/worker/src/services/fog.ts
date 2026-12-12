/**
 * Fogged views (spec 017, ADR-0027). Results are computed and stored exactly as without fog; these
 * functions only decide what is sent while the fog is in force (`fogMode`, until finalisation).
 * Fog: no square says whether it is deployable. Thick fog: nothing that depends on a hit either.
 */
import type { FogHandicap, FogMode, GameRules, LeaderboardEntry, PlayerGameState } from '@war-machines/shared';
import { thickFogBoard, thickFogCounters, unmaskBoard, type PlayerResult } from '@war-machines/game-engine';
import { fogMode, type GameRow } from './games.js';

/** Thick beats fog beats none (spec 018). */
export function strongerFog(a: FogMode | null, b: FogMode | null): FogMode | null {
  if (a === 'thick' || b === 'thick') return 'thick';
  return a ?? b;
}

/** The handicap in force for this month: the player's current one until finalisation, then none (spec 018). */
export function handicapFog(g: Pick<GameRow, 'finalised_at'>, handicap: FogHandicap | null): FogMode | null {
  return g.finalised_at === null ? handicap : null;
}

/**
 * The fog one player's own view uses (spec 018, research R3): the stronger of the month's fog and
 * their handicap, both in force only until the month is finalised.
 */
export function effectiveFog(g: Pick<GameRow, 'finalised_at'>, rules: Pick<GameRules, 'fog'>, handicap: FogHandicap | null): FogMode | null {
  return strongerFog(fogMode(g, rules), handicapFog(g, handicap));
}

/** The player's own view of the month, as the fog allows. `null` mode: unchanged. */
export function fogPlayerState(state: PlayerGameState, result: PlayerResult, rules: GameRules, mode: FogMode | null): PlayerGameState {
  if (mode === null) return state;
  if (mode === 'fog') return { ...state, cells: unmaskBoard(state.cells) };
  return {
    ...state,
    cells: thickFogBoard(result.outcomes, rules),
    counters: thickFogCounters(result),
    destroyed: [],
    // With a hidden fleet nothing is listed until a machine is destroyed, and no destruction is known.
    fleetStatus: rules.hideFleet ? [] : state.fleetStatus.map((m) => ({ ...m, destroyed: false })),
    achievements: [],
    qsosToFinalScore: null,
    lastScoringAt: null,
    rank: null,
    bestContact: null,
    fleetDestroyedAt: null,
  };
}

/**
 * Leaderboard entries in thick fog: callsign, contacts used and shots fired only, sorted by callsign
 * (no ranking exists yet that may be shown). Fog and no fog: unchanged.
 */
/** A leaderboard row with every result withheld: only the callsign, contacts used and badge remain. */
export function withheldEntry(e: LeaderboardEntry): LeaderboardEntry {
  return {
    rank: null,
    callsign: e.callsign,
    score: null,
    uniqueShots: null,
    hits: null,
    machinesDestroyed: null,
    consumedQsos: e.consumedQsos,
    shotsFired: e.shotsFired,
    qsosToFinalScore: null,
    lastScoringAt: null,
    achievements: [],
    handicap: e.handicap,
  };
}

const byCallsign = (a: LeaderboardEntry, b: LeaderboardEntry): number =>
  a.callsign.toUpperCase() < b.callsign.toUpperCase() ? -1 : a.callsign.toUpperCase() > b.callsign.toUpperCase() ? 1 : 0;

/**
 * The leaderboard as sent. Thick fog (spec 017) withholds every row. Otherwise the rows without a
 * rank (players under a thick fog handicap in a live month, spec 018) are withheld and listed after
 * the ranked rows, by callsign.
 */
export function fogLeaderboard<E extends LeaderboardEntry>(entries: readonly E[], mode: FogMode | null): LeaderboardEntry[] {
  const ranked = mode === 'thick' ? [] : entries.filter((e) => e.rank !== null);
  const withheld = entries
    .filter((e) => mode === 'thick' || e.rank === null)
    .map(withheldEntry)
    .sort(byCallsign);
  return [...ranked, ...withheld];
}
