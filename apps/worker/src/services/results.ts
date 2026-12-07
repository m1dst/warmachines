/**
 * Server-authoritative recomputation of a player's game result from persisted QSOs and the
 * game's immutable rules + fleet (ADR-0005). Completed games are never rewritten.
 */
import type { GameRules } from '@war-machines/shared';
import {
  computeGameResults,
  computePlayerResult,
  isMonthWide,
  shotRecord,
  type EngineQso,
  type FleetMachine,
  type GamePlayerInput,
  type PlayerResult,
  type SharedHits,
} from '@war-machines/game-engine';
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
    .prepare('SELECT id, fingerprint, worked_callsign, qso_at, band, mode, locator, received_at FROM qsos WHERE game_id = ?1 AND player_id = ?2')
    .bind(gameId, playerId)
    .all<{
      id: number;
      fingerprint: string;
      worked_callsign: string;
      qso_at: number;
      band: string;
      mode: string;
      locator: string | null;
      received_at: number | null;
    }>();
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
      receivedAt: r.received_at,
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
export function upsertResultStatement(
  db: D1Database,
  gameId: string,
  playerId: number,
  r: PlayerResult,
  now: number,
  basis?: QsoBasis,
  /** 'game': the basis covers every player's QSOs in the game (shared-hits months). */
  basisScope: 'player' | 'game' = 'player',
): D1PreparedStatement {
  const scope = basisScope === 'game' ? 'game_id = ?1' : 'game_id = ?1 AND player_id = ?2';
  const guard = basis
    ? ` AND (SELECT COUNT(*) FROM qsos WHERE ${scope}) = ${basis.count}` + ` AND (SELECT COALESCE(MAX(id), 0) FROM qsos WHERE ${scope}) = ${basis.maxId}`
    : '';
  return db
    .prepare(
      `INSERT INTO game_results (game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts,
         missing_locator, out_of_board, hits, machines_destroyed, score, qsos_to_final_score, last_scoring_at, achievements_json, recalculated_at, shots_json)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
       ON CONFLICT (game_id, player_id) DO UPDATE SET
         eligible_qsos = excluded.eligible_qsos, consumed_qsos = excluded.consumed_qsos, on_board_contacts = excluded.on_board_contacts,
         unique_shots = excluded.unique_shots, duplicate_square_contacts = excluded.duplicate_square_contacts,
         missing_locator = excluded.missing_locator, out_of_board = excluded.out_of_board, hits = excluded.hits,
         machines_destroyed = excluded.machines_destroyed, score = excluded.score, qsos_to_final_score = excluded.qsos_to_final_score,
         last_scoring_at = excluded.last_scoring_at, achievements_json = excluded.achievements_json, recalculated_at = excluded.recalculated_at,
         shots_json = excluded.shots_json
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
      // While the month is open only: the finalise step builds the summary from it and clears it (ADR-0023).
      JSON.stringify(shotRecord(r)),
    );
}

/** Every active player's QSOs in a game (shared-hits months), their callsigns, and a game-wide basis. */
export async function loadGamePlayers(
  db: D1Database,
  gameId: string,
): Promise<{ players: GamePlayerInput[]; callsigns: Map<number, string>; basis: QsoBasis }> {
  const [qsoRows, memberRows, basisRows] = await db.batch([
    db
      .prepare(
        `SELECT q.player_id, q.fingerprint, q.worked_callsign, q.qso_at, q.band, q.mode, q.locator, q.received_at
           FROM qsos q JOIN players p ON p.id = q.player_id WHERE q.game_id = ?1 AND p.status = 'active'`,
      )
      .bind(gameId),
    db
      .prepare(
        `SELECT id, callsign FROM players WHERE status = 'active'
            AND (id IN (SELECT player_id FROM qsos WHERE game_id = ?1) OR id IN (SELECT player_id FROM game_results WHERE game_id = ?1))`,
      )
      .bind(gameId),
    db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(id), 0) AS m FROM qsos WHERE game_id = ?1').bind(gameId),
  ]);
  const byPlayer = new Map<number, EngineQso[]>();
  const callsigns = new Map<number, string>();
  for (const r of memberRows!.results as { id: number; callsign: string }[]) {
    callsigns.set(r.id, r.callsign);
    byPlayer.set(r.id, []);
  }
  for (const r of qsoRows!.results as {
    player_id: number;
    fingerprint: string;
    worked_callsign: string;
    qso_at: number;
    band: string;
    mode: string;
    locator: string | null;
    received_at: number | null;
  }[]) {
    byPlayer.get(r.player_id)?.push({
      fingerprint: r.fingerprint,
      workedCallsign: r.worked_callsign,
      qsoAt: r.qso_at,
      band: r.band,
      mode: r.mode,
      locator: r.locator,
      receivedAt: r.received_at,
    });
  }
  const b = basisRows!.results[0] as { n: number; m: number };
  return { players: [...byPlayer.entries()].map(([playerId, qsos]) => ({ playerId, qsos })), callsigns, basis: { count: b.n, maxId: b.m } };
}

/** Whole-month computation for a shared-hits (ADR-0016) or team (ADR-0021) game. */
export function computeGame(sc: ScoringContext, players: GamePlayerInput[]): { results: Map<number, PlayerResult>; shared: SharedHits | null } {
  return computeGameResults({ players, rules: sc.rules, fleet: sc.fleet, window: { start: sc.game.starts_at, end: sc.game.ends_at } });
}

/** Recomputes and stores every active player's result in a shared-hits or team game. */
export async function recomputeGame(
  db: D1Database,
  game: GameRow,
  now: number,
  sc?: ScoringContext,
): Promise<{ results: Map<number, PlayerResult>; shared: SharedHits | null }> {
  const ctx = sc ?? (await scoringContext(db, game));
  const { players, basis } = await loadGamePlayers(db, game.id);
  const out = computeGame(ctx, players);
  if (game.finalised_at === null && out.results.size)
    await db.batch([...out.results.entries()].map(([pid, r]) => upsertResultStatement(db, game.id, pid, r, now, basis, 'game')));
  return out;
}

/**
 * A player's result as they should see it, plus the month-wide claims in a shared-hits game. A player
 * outside the claim computation (e.g. suspended) is scored against the others' claims.
 */
export async function playerView(
  db: D1Database,
  sc: ScoringContext,
  playerId: number,
): Promise<{ result: PlayerResult; shared: { hits: SharedHits; callsigns: Map<number, string> } | null }> {
  if (!isMonthWide(sc.rules)) return { result: computeFor(sc, await loadPlayerQsos(db, sc.game.id, playerId)), shared: null };
  const { players, callsigns } = await loadGamePlayers(db, sc.game.id);
  const { results, shared } = computeGame(sc, players);
  const window = { start: sc.game.starts_at, end: sc.game.ends_at };
  const result =
    results.get(playerId) ??
    computePlayerResult({ qsos: await loadPlayerQsos(db, sc.game.id, playerId), rules: sc.rules, fleet: sc.fleet, window }, { playerId, hits: shared! });
  return { result, shared: { hits: shared!, callsigns } };
}

/** Recomputes and stores one player's result for an open game (the whole month in shared-hits and team games). */
export async function recomputePlayer(db: D1Database, game: GameRow, playerId: number, now: number): Promise<PlayerResult> {
  const sc = await scoringContext(db, game);
  if (isMonthWide(sc.rules)) {
    const { results } = await recomputeGame(db, game, now, sc);
    return results.get(playerId) ?? computeFor(sc, await loadPlayerQsos(db, game.id, playerId));
  }
  const { qsos, basis } = await loadPlayerQsosWithBasis(db, game.id, playerId);
  const result = computeFor(sc, qsos);
  if (game.finalised_at === null) await upsertResultStatement(db, game.id, playerId, result, now, basis).run();
  return result;
}
