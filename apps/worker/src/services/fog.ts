/**
 * Fogged views (spec 017, ADR-0027). Results are computed and stored exactly as without fog; these
 * functions only decide what is sent while the fog is in force (`fogMode`, until finalisation).
 * Fog: no square says whether it is deployable. Thick fog: nothing that depends on a hit either.
 */
import type { FogMode, GameRules, LeaderboardEntry, PlayerGameState } from '@war-machines/shared';
import { thickFogBoard, thickFogCounters, unmaskBoard, type PlayerResult } from '@war-machines/game-engine';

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
export function fogLeaderboard<E extends LeaderboardEntry>(entries: readonly E[], mode: FogMode | null): LeaderboardEntry[] {
  if (mode !== 'thick') return [...entries];
  return entries
    .map((e): LeaderboardEntry => ({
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
    }))
    .sort((a, b) => (a.callsign.toUpperCase() < b.callsign.toUpperCase() ? -1 : a.callsign.toUpperCase() > b.callsign.toUpperCase() ? 1 : 0));
}
