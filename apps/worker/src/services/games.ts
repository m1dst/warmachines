/**
 * Monthly game lifecycle (ADR-0012): idempotent race-safe creation, effective state,
 * cheap finalisation. Hidden fleet data never leaves this module except via reveal.
 */
import type { FogMode, GameDetail, GameRules, GameState, GameSummary, PublicGameRules, RulesChange } from '@war-machines/shared';
import {
  SECONDS_PER_DAY,
  addMonths,
  expandModeChoice,
  gameDisplayName,
  gameMonthWindow,
  isoUtc,
  monthIdOf,
  monthWindow,
  parseGameId,
  randomHex,
} from '@war-machines/shared';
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
  /** The game this one replaced (spec 015), or null. */
  replaces_game_id?: string | null;
  /** The game that replaced this one (derived), or null. */
  replaced_by?: string | null;
  player_count?: number;
}

export function gameState(g: Pick<GameRow, 'starts_at' | 'ends_at' | 'finalised_at'>, now: number): GameState {
  if (g.finalised_at !== null) return 'completed';
  if (now < g.starts_at) return 'scheduled';
  if (now < g.ends_at) return 'active';
  return 'closed';
}

/** "December 2026", or "December 2026 (game 2)" for a replacement (spec 015). */
export function gameName(id: string): string {
  return gameDisplayName(id);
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
    sequence: parseGameId(g.id)?.seq ?? 1,
    replacesGameId: g.replaces_game_id ?? null,
    replacedByGameId: g.replaced_by ?? null,
    // Replaced (its end was shortened) or finalised before its end (`game finalise --allow-early`).
    endedEarly: g.ends_at < (gameMonthWindow(g.id)?.end ?? g.ends_at) || (g.finalised_at !== null && g.finalised_at < g.ends_at),
  };
}

/**
 * The rules as the public may see them. With `hideFleet` (ADR-0021) the fleet's make-up stays secret
 * until the month is finalised: `fleet` is sent empty. With `fog` (spec 017) the mask is withheld
 * (`mask: null`) until then. The rules hash still covers the full rules, so anyone can check it once
 * everything is published.
 */
export function publicRules(g: GameRow, fog: FogMode | null = fogMode(g, JSON.parse(g.rules_json) as GameRules)): PublicGameRules {
  const rules = JSON.parse(g.rules_json) as GameRules;
  const out: PublicGameRules = fleetSecret(g, rules) ? { ...rules, fleet: [] } : rules;
  return fog !== null ? { ...out, mask: null } : out;
}

/** A hidden fleet stays secret until the month is finalised (ADR-0021). */
function fleetSecret(g: GameRow, rules: GameRules): boolean {
  return rules.hideFleet === true && g.finalised_at === null;
}

/** The fog in force for a month (spec 017): the month's `fog` setting until it is finalised, then none. */
export function fogMode(g: Pick<GameRow, 'finalised_at'>, rules: Pick<GameRules, 'fog'>): FogMode | null {
  return g.finalised_at === null ? (rules.fog ?? null) : null;
}

/**
 * A game as players and visitors see it. `fogOverride` (spec 018): the fog one viewer sees, when it
 * differs from the month's (a player's own view under a fog handicap); it also withholds the mask
 * and the rules hash. Omitted: the month's own fog, the same for everyone.
 */
export function toDetail(g: GameRow, now: number, rulesChanges: RulesChange[] = [], fogOverride?: FogMode | null): GameDetail {
  const rules = JSON.parse(g.rules_json) as GameRules;
  const fog = fogOverride === undefined ? fogMode(g, rules) : fogOverride;
  return {
    ...toSummary(g, now),
    rules: publicRules(g, fog),
    // The full rules hash would let anyone test guesses of the hidden fleet or the fogged mask;
    // withheld until they are published.
    rulesHash: fleetSecret(g, rules) || fog !== null ? null : g.rules_hash,
    fog,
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
  // Changes made before the month started simply set its rules; only later ones are announced. Only
  // organisers make them; the condition on `actor` is literal text so that the partial index of
  // migration 0008 is used, instead of reading every audit entry since the month began.
  const { results } = await db
    .prepare(
      "SELECT at, action, details_json FROM audit_log WHERE subject = ?1 AND at >= ?2 AND substr(actor, 1, 9) = 'organiser' AND action IN ('game.set_modes', 'game.set_locator_rule') ORDER BY at, id",
    )
    .bind(game.id, game.starts_at)
    .all<{ at: number; action: string; details_json: string }>();
  const out: RulesChange[] = [];
  for (const r of results) {
    try {
      const d = JSON.parse(r.details_json) as Pick<RulesChange, 'fromModes' | 'toModes'> & { from?: RulesChange['from']; to?: RulesChange['to'] };
      if (d.to === undefined) continue;
      out.push({
        at: isoUtc(r.at),
        rule: r.action === 'game.set_modes' ? 'modes' : 'locatorRequired',
        from: d.from ?? null,
        to: d.to,
        // Spec 019: the expanded lists when the change involved a mode group.
        ...(d.toModes !== undefined ? { fromModes: d.fromModes ?? null, toModes: d.toModes } : {}),
      });
    } catch {
      // Ignore malformed audit rows; they never affect scoring.
    }
  }
  return out;
}

const GAME_COLUMNS = `g.id, g.starts_at, g.ends_at, g.submission_closes_at, g.rules_json, g.rules_hash, g.engine_version, g.fleet_seed,
  g.fleet_commitment, g.created_at, g.finalised_at, g.fleet_revealed, g.replaces_game_id,
  (SELECT n.id FROM games n WHERE n.replaces_game_id = g.id) AS replaced_by,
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
  /** A replacement (spec 015): its own id, starting part-way through the month, linked to the game it replaced. */
  replacement?: { id: string; start: number; replacesGameId: string },
): Promise<{ statements: D1PreparedStatement[]; seed: string; hash: string; commitment: string }> {
  const month = monthWindow(monthId);
  if (!month) throw new Error(`Invalid month ${monthId}`);
  const window = replacement ? { start: replacement.start, end: month.end } : month;
  const id = replacement?.id ?? monthId;
  // A template seeded before these rules existed gets the current defaults: every mode counts, and
  // contacts without a valid locator use no allowance.
  // A template that counts a mode group (spec 019) is expanded again now, so a new month gets the
  // installed radio-kit's members, which are then frozen in its rules snapshot. A replacement keeps
  // the members of the month it continues.
  const rules: GameRules = {
    ...rulesTemplate,
    ...(rulesTemplate.modeChoice && !replacement ? expandModeChoice(rulesTemplate.modeChoice) : { modes: rulesTemplate.modes ?? 'all' }),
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
    hash,
    commitment,
    statements: [
      db
        .prepare(
          `INSERT OR IGNORE INTO games (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment, created_at, created_by, replaces_game_id)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
        )
        .bind(
          id,
          window.start,
          window.end,
          closes,
          JSON.stringify(rules),
          hash,
          ENGINE_VERSION,
          seed,
          commitment,
          now,
          actor,
          replacement?.replacesGameId ?? null,
        ),
      // Only the creator whose seed won the race stores its machines (same transaction).
      db
        .prepare(
          `INSERT INTO machines (game_id, ordinal, type, name, length, cells_json)
           SELECT ?1, json_extract(value, '$.o'), json_extract(value, '$.t'), json_extract(value, '$.n'), json_extract(value, '$.l'), json_extract(value, '$.c')
             FROM json_each(?2) WHERE (SELECT fleet_seed FROM games WHERE id = ?1) = ?3`,
        )
        .bind(id, machines, seed),
      auditStatement(db, now, actor, 'game.create', id, {
        rulesHash: hash,
        commitment,
        ...(replacement ? { replaces: replacement.replacesGameId } : {}),
      }),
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

/**
 * The current game (spec 015, ADR-0025): the unfinalised game whose window holds `now`, newest
 * first. When there is none (the usual case at a month's start), the month's first game, created
 * on demand as before. A month whose games were all finalised early keeps its newest game current
 * (completed), so the site shows the game that just ended, not one replaced earlier in the month.
 */
export async function currentGameRow(c: RequestContext): Promise<GameRow | null> {
  const live = await c.env.DB.prepare(
    `SELECT ${GAME_COLUMNS} FROM games g WHERE g.finalised_at IS NULL AND g.starts_at <= ?1 AND ?1 < g.ends_at ORDER BY g.starts_at DESC LIMIT 1`,
  )
    .bind(c.now)
    .first<GameRow>();
  if (live) return live;
  const month = monthIdOf(c.now);
  const latest = await c.env.DB.prepare(
    `SELECT ${GAME_COLUMNS} FROM games g WHERE (g.id = ?1 OR g.id GLOB ?1 || '[b-i]') AND g.starts_at <= ?2 ORDER BY g.starts_at DESC LIMIT 1`,
  )
    .bind(month, c.now)
    .first<GameRow>();
  return latest ?? ensureGame(c, month);
}

/**
 * Games accepting uploads now, oldest first: the current game and, during its grace days, the
 * previous one. Creates the current and previous-in-grace month games on demand, as before.
 */
export async function openGamesAt(c: RequestContext): Promise<GameRow[]> {
  const month = monthIdOf(c.now);
  await ensureGame(c, addMonths(month, -1));
  await ensureGame(c, month);
  const { results } = await c.env.DB.prepare(
    `SELECT ${GAME_COLUMNS} FROM games g WHERE g.finalised_at IS NULL AND g.starts_at <= ?1 AND ?1 < g.submission_closes_at ORDER BY g.starts_at LIMIT 5`,
  )
    .bind(c.now)
    .all<GameRow>();
  return results;
}

/** The game whose window `[starts_at, ends_at)` holds a contact's time, among the given games. */
export function gameForQso<G extends Pick<GameRow, 'starts_at' | 'ends_at'>>(games: readonly G[], qsoAt: number): G | undefined {
  return games.find((g) => g.starts_at <= qsoAt && qsoAt < g.ends_at);
}

/**
 * The game before `g`: the one it replaced, else the newest game of the previous month.
 */
export async function previousGameId(db: D1Database, g: GameRow): Promise<string | null> {
  if (g.replaces_game_id) return g.replaces_game_id;
  const p = parseGameId(g.id);
  if (!p) return null;
  const prev = addMonths(p.monthId, -1);
  const row = await db.prepare("SELECT id FROM games WHERE id = ?1 OR id GLOB ?1 || '[b-i]' ORDER BY id DESC LIMIT 1").bind(prev).first<{ id: string }>();
  return row?.id ?? null;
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
           display_callsign = (SELECT callsign FROM players WHERE players.id = game_results.player_id),
           -- Spec 018: each player's fog handicap at finalisation, the badge the month keeps for good.
           fog_handicap = (SELECT fog_handicap FROM players WHERE players.id = game_results.player_id)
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
