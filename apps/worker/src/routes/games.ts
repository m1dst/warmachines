import type {
  Achievement,
  FleetRevealResponse,
  GameRules,
  HealthResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  PublicConfig,
  VersionResponse,
} from '@war-machines/shared';
import { MAX_IMPORT_BATCHES, MAX_IMPORT_RECORDS_PER_BATCH, MAX_REQUEST_BYTES, addMonths, isMonthId, isoUtc, monthIdOf } from '@war-machines/shared';
import { ENGINE_VERSION, locatorToCell, rankResults } from '@war-machines/game-engine';
import { getPrincipal } from '../auth/session.js';
import { ApiError } from '../http/errors.js';
import { API_SECURITY_HEADERS, json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import {
  ensureGame,
  getGame,
  isOpenForImports,
  listGames,
  loadFleet,
  maybeFinalise,
  loadRulesChanges,
  toDetail,
  toSummary,
  type GameRow,
} from '../services/games.js';
import { loadClubLogo, loadSettings } from '../services/settings.js';
import { getSquareActivity } from '../services/activity.js';

const PUBLIC_CACHE = 'public, max-age=30';

async function resolveGame(c: RequestContext, id: string): Promise<GameRow> {
  if (!isMonthId(id)) throw new ApiError('VALIDATION_FAILED', 'Game id must look like YYYY-MM');
  let g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
  if (!g) throw new ApiError('NOT_FOUND', `No game exists for ${id}`);
  g = await maybeFinalise(c.env.DB, g, c.now);
  return g;
}

export async function currentGame(c: RequestContext): Promise<GameRow> {
  const g = await ensureGame(c, monthIdOf(c.now));
  if (!g) throw new ApiError('INTERNAL_ERROR', 'Could not create the current game');
  return g;
}

interface ResultRow {
  player_id: number;
  callsign: string;
  status: string;
  score: number;
  unique_shots: number;
  hits: number;
  machines_destroyed: number;
  consumed_qsos: number;
  qsos_to_final_score: number | null;
  last_scoring_at: number | null;
  achievements_json: string;
  final_rank: number | null;
  display_callsign: string | null;
}

/** Live or final leaderboard entries for a game (C-7: only active players with eligible QSOs). */
export async function leaderboardEntries(db: D1Database, g: GameRow): Promise<(LeaderboardEntry & { playerId: number })[]> {
  const { results } = await db
    .prepare(
      `SELECT r.player_id, p.callsign, p.status, r.score, r.unique_shots, r.hits, r.machines_destroyed, r.consumed_qsos,
              r.qsos_to_final_score, r.last_scoring_at, r.achievements_json, r.final_rank, r.display_callsign
         FROM game_results r JOIN players p ON p.id = r.player_id
        WHERE r.game_id = ?1 AND r.eligible_qsos > 0`,
    )
    .bind(g.id)
    .all<ResultRow>();
  const toEntry = (r: ResultRow, rank: number, callsign: string): LeaderboardEntry & { playerId: number } => ({
    playerId: r.player_id,
    rank,
    callsign,
    score: r.score,
    uniqueShots: r.unique_shots,
    hits: r.hits,
    machinesDestroyed: r.machines_destroyed,
    consumedQsos: r.consumed_qsos,
    qsosToFinalScore: r.qsos_to_final_score,
    lastScoringAt: r.last_scoring_at === null ? null : isoUtc(r.last_scoring_at),
    achievements: JSON.parse(r.achievements_json) as Achievement[],
  });
  if (g.finalised_at !== null) {
    return results
      .filter((r) => r.final_rank !== null)
      .map((r) => toEntry(r, r.final_rank!, r.status === 'deleted' ? 'Deleted player' : (r.display_callsign ?? r.callsign)))
      .sort((a, b) => a.rank - b.rank || (a.callsign < b.callsign ? -1 : 1));
  }
  const live = results.filter((r) => r.status === 'active');
  return rankResults(
    live.map((r) => ({
      r,
      score: r.score,
      machinesDestroyed: r.machines_destroyed,
      hits: r.hits,
      qsosToFinalScore: r.qsos_to_final_score,
      lastScoringAt: r.last_scoring_at,
    })),
    (a, b) => (a.r.callsign < b.r.callsign ? -1 : 1),
  ).map((x) => toEntry(x.r, x.rank, x.r.callsign));
}

export function registerGameRoutes(router: Router): void {
  router.get('/health', async (c) => {
    let database: HealthResponse['database'] = 'ok';
    try {
      await c.env.DB.prepare('SELECT 1').first();
    } catch {
      database = 'error';
    }
    const body: HealthResponse = { status: database === 'ok' ? 'ok' : 'degraded', database, time: isoUtc(c.now) };
    return json(body, { status: database === 'ok' ? 200 : 503 });
  });

  router.get('/version', (c) => {
    const body: VersionResponse = {
      version: c.env.APP_VERSION ?? '0.0.0-dev',
      build: c.env.BUILD_ID ?? 'local',
      builtAt: c.env.BUILD_TIME && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?Z$/.test(c.env.BUILD_TIME) ? c.env.BUILD_TIME : null,
      engineVersion: ENGINE_VERSION,
      apiVersion: 'v1',
    };
    return json(body, { cache: PUBLIC_CACHE });
  });

  // Club logo (setting `club.logo`). /config links it with ?v=<version>; that URL never changes
  // content, so it is cached for a year. Raster images only, served with the API security headers.
  router.get('/club/logo', async (c) => {
    const logo = await loadClubLogo(c.env.DB, (msg) => c.log('warn', 'settings', { msg }));
    if (!logo) throw new ApiError('NOT_FOUND', 'No club logo is configured.');
    const s = await loadSettings(c.env.DB);
    const versioned = s.clubLogoVersion !== null && c.url.searchParams.get('v') === String(s.clubLogoVersion);
    return new Response(logo.bytes, {
      headers: {
        ...API_SECURITY_HEADERS,
        'Content-Type': logo.type,
        'Content-Length': String(logo.bytes.length),
        'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      },
    });
  });

  // Recent activity in a board square from PSKReporter (ADR-0015). Only squares on the current
  // board are accepted, so this is never a general-purpose proxy; results are shared and cached.
  router.get('/activity/:square', async (c) => {
    const s = await loadSettings(c.env.DB);
    if (!s.activityEnabled) throw new ApiError('NOT_FOUND', 'Activity is not enabled for this installation.');
    const square = (c.params.square ?? '').toUpperCase();
    if (!/^[A-R]{2}[0-9]{2}$/.test(square)) throw new ApiError('VALIDATION_FAILED', 'Square must be a four-character locator such as JO31');
    const rules = JSON.parse((await currentGame(c)).rules_json) as GameRules;
    if (!locatorToCell(square, rules.region)) throw new ApiError('NOT_FOUND', `${square} is not on this board.`);
    const body = await getSquareActivity(c.env.DB, square, c.now, s.pskReporterContact, (msg) => c.log('warn', 'activity', { msg }));
    return json(body, { cache: body.available ? 'public, max-age=300' : 'no-store' });
  });

  router.get('/config', async (c) => {
    const s = await loadSettings(c.env.DB);
    const openGames: PublicConfig['openGames'] = [];
    for (const id of [addMonths(monthIdOf(c.now), -1), monthIdOf(c.now)]) {
      const g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
      if (g && isOpenForImports(g, c.now)) {
        const rules = JSON.parse(g.rules_json) as GameRules;
        openGames.push({
          id: g.id,
          startsAt: isoUtc(g.starts_at),
          endsAt: isoUtc(g.ends_at),
          submissionClosesAt: isoUtc(g.submission_closes_at),
          qsoAllowance: rules.qsoAllowance,
        });
      }
    }
    const body: PublicConfig = {
      openGames,
      clubName: s.clubName,
      clubUrl: s.clubUrl,
      activityEnabled: s.activityEnabled,
      liveActivityEnabled: s.liveActivityEnabled,
      clubLogoUrl: s.clubLogoVersion === null ? null : `/api/v1/club/logo?v=${s.clubLogoVersion}`,
      installationId: c.env.INSTALLATION_ID ?? 'local',
      registrationMode: s.registrationMode,
      leaderboardVisibility: s.leaderboardVisibility,
      turnstileSiteKey: c.env.TURNSTILE_SECRET_KEY ? s.turnstileSiteKey : null,
      currentGameId: monthIdOf(c.now),
      apiVersion: 'v1',
      limits: { maxRecordsPerBatch: MAX_IMPORT_RECORDS_PER_BATCH, maxBatches: MAX_IMPORT_BATCHES, maxRequestBytes: MAX_REQUEST_BYTES },
    };
    return json(body, { cache: 'public, max-age=60' });
  });

  router.get('/games/current', async (c) => {
    const g = await currentGame(c);
    return json(toDetail(g, c.now, await loadRulesChanges(c.env.DB, g)), { cache: PUBLIC_CACHE });
  });

  router.get('/games/history', async (c) => {
    const games = await listGames(c.env.DB);
    const refreshed: GameRow[] = [];
    for (const g of games.slice(0, 3)) refreshed.push(await maybeFinalise(c.env.DB, g, c.now));
    return json({ games: [...refreshed, ...games.slice(3)].map((g) => toSummary(g, c.now)) }, { cache: PUBLIC_CACHE });
  });

  router.get('/games/:id', async (c) => {
    const g = await resolveGame(c, c.params.id!);
    return json(toDetail(g, c.now, await loadRulesChanges(c.env.DB, g)), { cache: PUBLIC_CACHE });
  });

  router.get('/games/:id/rules', async (c) => {
    const g = await resolveGame(c, c.params.id!);
    const d = toDetail(g, c.now);
    return json(
      { gameId: g.id, rules: d.rules, rulesHash: d.rulesHash, engineVersion: d.engineVersion, fleetCommitment: d.fleetCommitment },
      { cache: 'public, max-age=300' },
    );
  });

  router.get('/games/:id/leaderboard', async (c) => {
    const s = await loadSettings(c.env.DB);
    let cache = PUBLIC_CACHE;
    if (s.leaderboardVisibility === 'members') {
      const p = await getPrincipal(c);
      if (!p) throw new ApiError('UNAUTHENTICATED', 'The leaderboard is visible to signed-in club members only.');
      cache = 'private, max-age=30';
    }
    const g = await resolveGame(c, c.params.id!);
    const entries = (await leaderboardEntries(c.env.DB, g)).map(({ playerId: _p, ...e }) => e);
    const body: LeaderboardResponse = {
      game: { ...toSummary(g, c.now), playerCount: entries.length },
      provisional: g.finalised_at === null,
      entries,
      generatedAt: isoUtc(c.now),
    };
    return json(body, { cache });
  });

  router.get('/games/:id/fleet', async (c) => {
    const g = await resolveGame(c, c.params.id!);
    if (g.finalised_at === null || g.fleet_revealed !== 1) throw new ApiError('FORBIDDEN', 'The fleet for this game has not been revealed.');
    const fleet = await loadFleet(c.env.DB, g.id);
    const body: FleetRevealResponse = { gameId: g.id, seed: g.fleet_seed, fleetCommitment: g.fleet_commitment, machines: fleet };
    return json(body, { cache: 'public, max-age=3600' });
  });
}
