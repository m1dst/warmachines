/**
 * Monthly game lifecycle (ADR-0012): idempotent race-safe creation, effective state,
 * cheap finalisation. Hidden fleet data never leaves this module except via reveal.
 */
import type { GameDetail, GameRules, GameState, GameSummary, RulesChange } from '@war-machines/shared';
import { SECONDS_PER_DAY, addMonths, isoUtc, monthIdOf, monthWindow, randomHex } from '@war-machines/shared';
import { ENGINE_VERSION, RULES_VERSION, computeFleetCommitment, generateFleet, rankResults, rulesHash, type FleetMachine } from '@war-machines/game-engine';
import { auditStatement } from '../auth/guards.js';
import type { RequestContext } from '../http/router.js';
import { loadSettings } from './settings.js';
import { summaryStatements } from './summary.js';

export interface GameRow {
  id: string;
  starts_at: number;
  ends_at: number;
  submission_closes_at: number;
  rules_json: string;
  rules_hash: string;
  engine_version: string;
  fleet_seed: string;
  fleet_commitment: string;
  created_at: number;
  finalised_at: number | null;
  fleet_revealed: number;
  player_count?: number;
}

export function gameState(g: Pick<GameRow, 'starts_at' | 'ends_at' | 'finalised_at'>, now: number): GameState {
  if (g.finalised_at !== null) return 'completed';
  if (now < g.starts_at) return 'scheduled';
  if (now < g.ends_at) return 'active';
  return 'closed';
}

export function gameName(id: string): string {
  const w = monthWindow(id);
  if (!w) return id;
  return new Date(w.start * 1000).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function toSummary(g: GameRow, now: number): GameSummary {
  return {
    id: g.id,
    name: gameName(g.id),
    startsAt: isoUtc(g.starts_at),
    endsAt: isoUtc(g.ends_at),
    submissionClosesAt: isoUtc(g.submission_closes_at),
    state: gameState(g, now),
    finalisedAt: g.finalised_at === null ? null : isoUtc(g.finalised_at),
    fleetRevealed: g.fleet_revealed === 1,
    playerCount: g.player_count ?? 0,
  };
}

/**
 * The rules as the public may see them. With `hideFleet` (ADR-0021) the fleet's make-up stays secret
 * until the month is finalised: `fleet` is sent empty. The rules hash still covers the full rules, so
 * anyone can check it once the fleet is published.
 */
export function publicRules(g: GameRow): GameRules {
  const rules = JSON.parse(g.rules_json) as GameRules;
  return fleetSecret(g, rules) ? { ...rules, fleet: [] } : rules;
}

/** A hidden fleet stays secret until the month is finalised (ADR-0021). */
function fleetSecret(g: GameRow, rules: GameRules): boolean {
  return rules.hideFleet === true && g.finalised_at === null;
}

export function toDetail(g: GameRow, now: number, rulesChanges: RulesChange[] = []): GameDetail {
  const secret = fleetSecret(g, JSON.parse(g.rules_json) as GameRules);
  return {
    ...toSummary(g, now),
    rules: publicRules(g),
    // The full rules hash would let anyone test guesses of the hidden fleet; withheld until it is published.
    rulesHash: secret ? null : g.rules_hash,
    engineVersion: g.engine_version,
    fleetCommitment: g.fleet_commitment,
    committedAt: isoUtc(g.created_at),
    rulesChanges,
  };
}

/**
 * Counting-rule changes made by organisers after the game was created, from the audit log
 * (`game.set_modes`, `game.set_locator_rule`). Only the old and new values are exposed; the
 * organiser's free-text note is not.
 */
export async function loadRulesChanges(db: D1Database, game: Pick<GameRow, 'id' | 'starts_at'>): Promise<RulesChange[]> {
  // Changes made before the month started simply set its rules; only later ones are announced.
  const { results } = await db
    .prepare(
      "SELECT at, action, details_json FROM audit_log WHERE subject = ?1 AND at >= ?2 AND action IN ('game.set_modes', 'game.set_locator_rule') ORDER BY at, id",
    )
    .bind(game.id, game.starts_at)
    .all<{ at: number; action: string; details_json: string }>();
  const out: RulesChange[] = [];
  for (const r of results) {
    try {
      const d = JSON.parse(r.details_json) as { from?: RulesChange['from']; to?: RulesChange['to'] };
      if (d.to === undefined) continue;
      out.push({ at: isoUtc(r.at), rule: r.action === 'game.set_modes' ? 'modes' : 'locatorRequired', from: d.from ?? null, to: d.to });
    } catch {
      // Ignore malformed audit rows; they never affect scoring.
    }
  }
  return out;
}

const GAME_COLUMNS = `g.id, g.starts_at, g.ends_at, g.submission_closes_at, g.rules_json, g.rules_hash, g.engine_version, g.fleet_seed,
  g.fleet_commitment, g.created_at, g.finalised_at, g.fleet_revealed,
  (SELECT COUNT(*) FROM game_results r JOIN players p ON p.id = r.player_id WHERE r.game_id = g.id AND r.eligible_qsos > 0 AND p.status = 'active') AS player_count`;

export async function getGame(db: D1Database, id: string): Promise<GameRow | null> {
  return db.prepare(`SELECT ${GAME_COLUMNS} FROM games g WHERE g.id = ?1`).bind(id).first<GameRow>();
}

export async function listGames(db: D1Database): Promise<GameRow[]> {
  const { results } = await db.prepare(`SELECT ${GAME_COLUMNS} FROM games g ORDER BY g.id DESC LIMIT 120`).all<GameRow>();
  return results;
}

export async function loadFleet(db: D1Database, gameId: string): Promise<FleetMachine[]> {
  const { results } = await db
    .prepare('SELECT ordinal, type, name, length, cells_json FROM machines WHERE game_id = ?1 ORDER BY ordinal')
    .bind(gameId)
    .all<{ ordinal: number; type: string; name: string; length: number; cells_json: string }>();
  return results.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, cells: JSON.parse(m.cells_json) as number[] }));
}

/** Builds the insert batch for a new game. Used by the Worker and mirrored by the admin CLI. */
export async function buildGameCreation(
  db: D1Database,
  monthId: string,
  rulesTemplate: GameRules,
  now: number,
  actor: string,
): Promise<{ statements: D1PreparedStatement[]; seed: string }> {
  const window = monthWindow(monthId);
  if (!window) throw new Error(`Invalid month ${monthId}`);
  // A template seeded before these rules existed gets the current defaults: every mode counts, and
  // contacts without a valid locator use no allowance.
  const rules: GameRules = {
    ...rulesTemplate,
    modes: rulesTemplate.modes ?? 'all',
    locatorRequired: rulesTemplate.locatorRequired ?? true,
    engineVersion: ENGINE_VERSION,
    rulesVersion: RULES_VERSION,
  };
  const seed = randomHex(16);
  const fleet = generateFleet(seed, rules);
  const commitment = await computeFleetCommitment(seed, fleet);
  const hash = await rulesHash(rules);
  const closes = window.end + rules.submissionGraceDays * SECONDS_PER_DAY;
  const machines = JSON.stringify(fleet.map((m) => ({ o: m.ordinal, t: m.type, n: m.name, l: m.length, c: JSON.stringify(m.cells) })));
  return {
    seed,
    statements: [
      db
        .prepare(
          `INSERT OR IGNORE INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
        )
        .bind(monthId, window.start, window.end, closes, JSON.stringify(rules), hash, ENGINE_VERSION, seed, commitment, now, actor),
      // Only the creator whose seed won the race stores its machines (same transaction).
      db
        .prepare(
          `INSERT INTO machines (game_id, ordinal, type, name, length, cells_json)
           SELECT ?1, json_extract(value, '$.o'), json_extract(value, '$.t'), json_extract(value, '$.n'), json_extract(value, '$.l'), json_extract(value, '$.c')
             FROM json_each(?2) WHERE (SELECT fleet_seed FROM games WHERE id = ?1) = ?3`,
        )
        .bind(monthId, machines, seed),
      auditStatement(db, now, actor, 'game.create', monthId, { rulesHash: hash, commitment }),
    ],
  };
}

/** Months whose games the Worker may create on demand: current, and previous during grace. */
export async function ensureGame(c: RequestContext, monthId: string): Promise<GameRow | null> {
  const existing = await getGame(c.env.DB, monthId);
  if (existing) return existing;
  const current = monthIdOf(c.now);
  const settings = await loadSettings(c.env.DB);
  const window = monthWindow(monthId);
  if (!window) return null;
  const isCurrent = monthId === current;
  const isPrevInGrace = monthId === addMonths(current, -1) && c.now < window.end + settings.defaultRules.submissionGraceDays * SECONDS_PER_DAY;
  if (!isCurrent && !isPrevInGrace) return null;
  const { statements } = await buildGameCreation(c.env.DB, monthId, settings.defaultRules, c.now, 'system');
  await c.env.DB.batch(statements);
  c.log('info', 'game_created', { gameId: monthId });
  return getGame(c.env.DB, monthId);
}

/** Finalises a game once its submission window has closed. Idempotent and cheap (no replay). */
export async function maybeFinalise(db: D1Database, g: GameRow, now: number): Promise<GameRow> {
  if (g.finalised_at !== null || now < g.submission_closes_at) return g;
  const { results } = await db
    .prepare(
      `SELECT r.player_id, p.callsign, r.score, r.machines_destroyed, r.hits, r.qsos_to_final_score, r.last_scoring_at, r.shots_json
         FROM game_results r JOIN players p ON p.id = r.player_id
        WHERE r.game_id = ?1 AND r.eligible_qsos > 0 AND p.status = 'active'`,
    )
    .bind(g.id)
    .all<{
      player_id: number;
      callsign: string;
      score: number;
      machines_destroyed: number;
      hits: number;
      qsos_to_final_score: number | null;
      last_scoring_at: number | null;
      shots_json: string | null;
    }>();
  const ranked = rankResults(
    results.map((r) => ({ ...r, machinesDestroyed: r.machines_destroyed, qsosToFinalScore: r.qsos_to_final_score, lastScoringAt: r.last_scoring_at })),
    (a, b) => (a.callsign < b.callsign ? -1 : 1),
  );
  const payload = JSON.stringify(ranked.map((r) => ({ p: r.player_id, r: r.rank, c: r.callsign })));
  const rules = JSON.parse(g.rules_json) as GameRules;
  const fleet = await loadFleet(db, g.id);
  await db.batch([
    db
      .prepare(
        `UPDATE game_results SET
           final_rank = (SELECT json_extract(value, '$.r') FROM json_each(?2) WHERE json_extract(value, '$.p') = game_results.player_id),
           display_callsign = (SELECT callsign FROM players WHERE players.id = game_results.player_id)
         WHERE game_id = ?1`,
      )
      .bind(g.id, payload),
    db
      .prepare('UPDATE games SET finalised_at = ?2, fleet_revealed = ?3 WHERE id = ?1 AND finalised_at IS NULL')
      .bind(g.id, now, rules.revealFleetOnCompletion ? 1 : 0),
    // The month in numbers, built from the same rows as the standings; then the shot records go (ADR-0023).
    ...summaryStatements(db, g, results, fleet, now),
    auditStatement(db, now, 'system', 'game.finalise', g.id, { players: ranked.length }),
  ]);
  return (await getGame(db, g.id)) ?? g;
}

/** Whether imports for this game are currently accepted. */
export function isOpenForImports(g: GameRow, now: number): boolean {
  return g.finalised_at === null && now >= g.starts_at && now < g.submission_closes_at;
}
