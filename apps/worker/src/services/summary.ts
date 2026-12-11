/**
 * End-of-month summary storage (spec 014, ADR-0023). The summary is built in the batch that
 * finalises a month, from the ranked players' shot records (no replay), and stored once. It names
 * players by id; callsigns are resolved on each read with the standings' rule, so a player who
 * later deletes their account shows as "Deleted player" and no callsign is kept for them.
 */
import type { GameRules, MonthSummary } from '@war-machines/shared';
import { isoUtc } from '@war-machines/shared';
import {
  ENGINE_VERSION,
  certificateRecord,
  parseShotRecord,
  summariseMonth,
  type CertificateRecord,
  type FleetMachine,
  type StoredMonthSummary,
  type SummaryRow,
} from '@war-machines/game-engine';
import type { GameRow } from './games.js';

const DELETED_PLAYER = 'Deleted player';

/** A ranked player's result row as the finalise step reads it. */
export interface FinalRow {
  player_id: number;
  score: number;
  shots_json: string | null;
}

export function toSummaryRows(rows: readonly FinalRow[]): SummaryRow[] {
  return rows.map((r) => ({ playerId: r.player_id, score: r.score, shots: parseShotRecord(r.shots_json) }));
}

/** `{"<playerId>": CertificateRecord}` for every row with a shot record; json_extract of a missing key leaves NULL (built later on first view). */
export function certificateRecordsJson(rows: readonly SummaryRow[], fleet: readonly FleetMachine[]): string {
  const out: Record<string, CertificateRecord> = {};
  for (const r of rows) if (r.shots) out[String(r.playerId)] = certificateRecord(r.shots, fleet);
  return JSON.stringify(out);
}

/**
 * The statements that store the month's summary and then clear its shot records. Part of the
 * finalise batch; `INSERT OR IGNORE`, so a second finalisation racing this one changes nothing.
 */
export function summaryStatements(
  db: D1Database,
  game: Pick<GameRow, 'id' | 'rules_json'>,
  rows: readonly FinalRow[],
  fleet: readonly FleetMachine[],
  now: number,
): D1PreparedStatement[] {
  const rules = JSON.parse(game.rules_json) as GameRules;
  const summaryRows = toSummaryRows(rows);
  const stored = summariseMonth(summaryRows, fleet, rules, rules.revealFleetOnCompletion);
  return [
    db
      .prepare('INSERT OR IGNORE INTO game_summaries (game_id, summary_json, engine_version, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(game.id, JSON.stringify(stored), ENGINE_VERSION, now),
    // Certificate records (spec 016, ADR-0026), from the shot records before they go: one statement
    // for every player, so finalising 250 players stays one D1 query. Runs after the ranks are set.
    db
      .prepare(
        `UPDATE game_results SET certificate_json = json_extract(?2, '$."' || player_id || '"')
          WHERE game_id = ?1 AND final_rank IS NOT NULL AND certificate_json IS NULL`,
      )
      .bind(game.id, certificateRecordsJson(summaryRows, fleet)),
    // Shot records exist only while the month is open (Principle VI).
    db.prepare('UPDATE game_results SET shots_json = NULL WHERE game_id = ?1').bind(game.id),
  ];
}

/**
 * The month in numbers for a finalised month, with callsigns resolved. A month finalised before
 * summaries existed gets one built now from its result rows (player count and average only).
 */
export async function loadSummary(db: D1Database, game: GameRow, fleet: readonly FleetMachine[], now: number): Promise<MonthSummary> {
  let row = await db.prepare('SELECT summary_json FROM game_summaries WHERE game_id = ?1').bind(game.id).first<{ summary_json: string }>();
  if (!row) {
    const { results } = await db
      .prepare('SELECT player_id, score, shots_json FROM game_results WHERE game_id = ?1 AND final_rank IS NOT NULL')
      .bind(game.id)
      .all<FinalRow>();
    const rules = JSON.parse(game.rules_json) as GameRules;
    const stored = summariseMonth(toSummaryRows(results), fleet, rules, game.fleet_revealed === 1);
    await db
      .prepare('INSERT OR IGNORE INTO game_summaries (game_id, summary_json, engine_version, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(game.id, JSON.stringify(stored), ENGINE_VERSION, now)
      .run();
    row = (await db.prepare('SELECT summary_json FROM game_summaries WHERE game_id = ?1').bind(game.id).first<{ summary_json: string }>()) ?? {
      summary_json: JSON.stringify(stored),
    };
  }
  const s = JSON.parse(row.summary_json) as StoredMonthSummary;
  const ids = [...new Set([...(s.firstHit ? [s.firstHit.playerId] : []), ...(s.fleetDestroyed?.by ?? [])])];
  const names = await callsignsFor(db, game.id, ids);
  const name = (id: number) => names.get(id) ?? DELETED_PLAYER;
  return {
    gameId: game.id,
    players: s.players,
    averageScore: s.averageScore,
    squaresNeverPlayed: s.squaresNeverPlayed,
    mostShot: s.mostShot,
    firstHit: s.firstHit
      ? { callsign: name(s.firstHit.playerId), at: isoUtc(s.firstHit.at), ...(s.firstHit.square ? { square: s.firstHit.square } : {}) }
      : null,
    longestSurvivor: s.longestSurvivor
      ? {
          type: s.longestSurvivor.type,
          name: s.longestSurvivor.name,
          squares: s.longestSurvivor.squares,
          ...(s.longestSurvivor.destroyedAt !== undefined ? { destroyedAt: isoUtc(s.longestSurvivor.destroyedAt) } : {}),
          neverFound: s.longestSurvivor.neverFound,
        }
      : null,
    fleetDestroyed: s.fleetDestroyed ? { at: isoUtc(s.fleetDestroyed.at), by: s.fleetDestroyed.by.map(name) } : null,
  };
}

/** Callsigns as the final standings show them: the callsign frozen at finalisation, or "Deleted player". */
async function callsignsFor(db: D1Database, gameId: string, ids: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (!ids.length) return out;
  const { results } = await db
    .prepare(
      `SELECT r.player_id, p.status, p.callsign, r.display_callsign FROM game_results r JOIN players p ON p.id = r.player_id
        WHERE r.game_id = ?1 AND r.player_id IN (SELECT value FROM json_each(?2))`,
    )
    .bind(gameId, JSON.stringify(ids))
    .all<{ player_id: number; status: string; callsign: string; display_callsign: string | null }>();
  for (const r of results) out.set(r.player_id, r.status === 'deleted' ? DELETED_PLAYER : (r.display_callsign ?? r.callsign));
  return out;
}
