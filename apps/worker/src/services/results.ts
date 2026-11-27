/**
 * Server-authoritative recomputation of a player's game result from persisted QSOs and the
 * game's immutable rules + fleet (ADR-0005). Completed games are never rewritten.
 */
import type { GameRules } from '@war-machines/shared';
import { computePlayerResult, type EngineQso, type FleetMachine, type PlayerResult } from '@war-machines/game-engine';
import { loadFleet, type GameRow } from './games.js';

export interface ScoringContext {
  game: GameRow;
  rules: GameRules;
  fleet: FleetMachine[];
}

export async function scoringContext(db: D1Database, game: GameRow): Promise<ScoringContext> {
  return { game, rules: JSON.parse(game.rules_json) as GameRules, fleet: await loadFleet(db, game.id) };
}

/** Snapshot of the rows a computation saw; used to reject stale writes from concurrent requests. */
export interface QsoBasis {
  count: number;
  maxId: number;
}

export async function loadPlayerQsosWithBasis(db: D1Database, gameId: string, playerId: number): Promise<{ qsos: EngineQso[]; basis: QsoBasis }> {
  const { results } = await db
    .prepare('SELECT id, fingerprint, worked_callsign, qso_at, band, mode, locator FROM qsos WHERE game_id = ?1 AND player_id = ?2')
    .bind(gameId, playerId)
    .all<{ id: number; fingerprint: string; worked_callsign: string; qso_at: number; band: string; mode: string; locator: string | null }>();
  let maxId = 0;
  for (const r of results) if (r.id > maxId) maxId = r.id;
  return {
    qsos: results.map((r) => ({
      fingerprint: r.fingerprint,
      workedCallsign: r.worked_callsign,
      qsoAt: r.qso_at,
      band: r.band,
      mode: r.mode,
      locator: r.locator,
    })),
    basis: { count: results.length, maxId },
  };
}

export async function loadPlayerQsos(db: D1Database, gameId: string, playerId: number): Promise<EngineQso[]> {
  return (await loadPlayerQsosWithBasis(db, gameId, playerId)).qsos;
}

export function computeFor(sc: ScoringContext, qsos: EngineQso[]): PlayerResult {
  return computePlayerResult({ qsos, rules: sc.rules, fleet: sc.fleet, window: { start: sc.game.starts_at, end: sc.game.ends_at } });
}

/**
 * Upserts the projection. With a `basis`, the write only happens if the player's QSO rows are
 * still exactly those the computation saw: a concurrent request that changed them recomputes
 * from the newer data itself, so a stale result can never overwrite a fresh one.
 */
export function upsertResultStatement(db: D1Database, gameId: string, playerId: number, r: PlayerResult, now: number, basis?: QsoBasis): D1PreparedStatement {
  const guard = basis
    ? ` AND (SELECT COUNT(*) FROM qsos WHERE game_id = ?1 AND player_id = ?2) = ${basis.count}` +
      ` AND (SELECT COALESCE(MAX(id), 0) FROM qsos WHERE game_id = ?1 AND player_id = ?2) = ${basis.maxId}`
    : '';
  return db
    .prepare(
      `INSERT INTO game_results (game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts,
         missing_locator, out_of_board, hits, machines_destroyed, score, qsos_to_final_score, last_scoring_at, achievements_json, recalculated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
       ON CONFLICT (game_id, player_id) DO UPDATE SET
         eligible_qsos = excluded.eligible_qsos, consumed_qsos = excluded.consumed_qsos, on_board_contacts = excluded.on_board_contacts,
         unique_shots = excluded.unique_shots, duplicate_square_contacts = excluded.duplicate_square_contacts,
         missing_locator = excluded.missing_locator, out_of_board = excluded.out_of_board, hits = excluded.hits,
         machines_destroyed = excluded.machines_destroyed, score = excluded.score, qsos_to_final_score = excluded.qsos_to_final_score,
         last_scoring_at = excluded.last_scoring_at, achievements_json = excluded.achievements_json, recalculated_at = excluded.recalculated_at
       WHERE (SELECT finalised_at FROM games WHERE id = ?1) IS NULL${guard}`,
    )
    .bind(
      gameId,
      playerId,
      r.eligibleQsos,
      r.consumedQsos,
      r.onBoardContacts,
      r.uniqueShots,
      r.duplicateSquareContacts,
      r.missingLocator,
      r.outOfBoard,
      r.hits,
      r.machinesDestroyed,
      r.score,
      r.qsosToFinalScore,
      r.lastScoringAt,
      JSON.stringify(r.achievements),
      now,
    );
}

/** Recomputes and stores one player's result for an open game. */
export async function recomputePlayer(db: D1Database, game: GameRow, playerId: number, now: number): Promise<PlayerResult> {
  const sc = await scoringContext(db, game);
  const { qsos, basis } = await loadPlayerQsosWithBasis(db, game.id, playerId);
  const result = computeFor(sc, qsos);
  if (game.finalised_at === null) await upsertResultStatement(db, game.id, playerId, result, now, basis).run();
  return result;
}
