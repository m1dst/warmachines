import type {
  CertificateResponse,
  Achievement,
  FleetRevealResponse,
  FogHandicap,
  GameRules,
  HealthResponse,
  LeaderboardEntry,
  LeaderboardResponse,
  MonthSummary,
  PublicConfig,
  PublicPlayerBoard,
  VersionResponse,
} from '@war-machines/shared';
import { MAX_IMPORT_BATCHES, MAX_IMPORT_RECORDS_PER_BATCH, MAX_REQUEST_BYTES, isGameId, isoUtc } from '@war-machines/shared';
import { ENGINE_VERSION, locatorToCell, playerBoard, rankResults } from '@war-machines/game-engine';
import { playerView, scoringContext } from '../services/results.js';
import { loadCertificate } from '../services/certificates.js';
import { getPrincipal } from '../auth/session.js';
import { ApiError } from '../http/errors.js';
import { API_SECURITY_HEADERS, json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import {
  currentGameRow,
  ensureGame,
  fogMode,
  getGame,
  isOpenForImports,
  listGames,
  openGamesAt,
  previousGameId,
  loadFleet,
  maybeFinalise,
  loadRulesChanges,
  toDetail,
  toSummary,
  type GameRow,
} from '../services/games.js';
import { loadClubLogo, loadSettings } from '../services/settings.js';
import { getSquareActivity } from '../services/activity.js';
import { loadSummary } from '../services/summary.js';
import { fogLeaderboard } from '../services/fog.js';

const PUBLIC_CACHE = 'public, max-age=30';

async function resolveGame(c: RequestContext, id: string): Promise<GameRow> {
  if (!isGameId(id)) throw new ApiError('VALIDATION_FAILED', 'Game id must look like YYYY-MM or YYYY-MMb');
  let g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
  if (!g) throw new ApiError('NOT_FOUND', `No game exists for ${id}`);
  g = await maybeFinalise(c.env.DB, g, c.now);
  return g;
}

const DELETED_PLAYER = 'Deleted player';

/** Players' boards are public once the month is final and its fleet revealed (they show hit squares). */
function boardsAvailable(g: GameRow): boolean {
  return g.finalised_at !== null && g.fleet_revealed === 1;
}

/** Enforces the leaderboard visibility setting; returns the Cache-Control value to use. */
async function leaderboardCache(c: RequestContext): Promise<string> {
  const s = await loadSettings(c.env.DB);
  if (s.leaderboardVisibility !== 'members') return PUBLIC_CACHE;
  if (!(await getPrincipal(c))) throw new ApiError('UNAUTHENTICATED', 'The leaderboard is visible to signed-in club members only.');
  return 'private, max-age=30';
}

export async function currentGame(c: RequestContext): Promise<GameRow> {
  const g = await currentGameRow(c);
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
  on_board_contacts: number;
  qsos_to_final_score: number | null;
  last_scoring_at: number | null;
  achievements_json: string;
  final_rank: number | null;
  display_callsign: string | null;
  fog_handicap: FogHandicap | null;
  final_handicap: FogHandicap | null;
}

/**
 * A standings entry with every result present: what the Worker works with. Thick fog (spec 017)
 * withholds results only when the leaderboard is sent (`fogLeaderboard`). In a live month a player
 * under a thick fog handicap (spec 018) has no rank: the others are ranked without them, and their
 * results are withheld when the leaderboard is sent.
 */
export interface StandingsEntry extends LeaderboardEntry {
  playerId: number;
  rank: number | null;
  score: number;
  uniqueShots: number;
  hits: number;
  machinesDestroyed: number;
}

/** Live or final leaderboard entries for a game (C-7: only active players with eligible QSOs). */
export async function leaderboardEntries(db: D1Database, g: GameRow): Promise<StandingsEntry[]> {
  const { results } = await db
    .prepare(
      `SELECT r.player_id, p.callsign, p.status, r.score, r.unique_shots, r.hits, r.machines_destroyed, r.consumed_qsos, r.on_board_contacts,
              r.qsos_to_final_score, r.last_scoring_at, r.achievements_json, r.final_rank, r.display_callsign,
              p.fog_handicap, r.fog_handicap AS final_handicap
         FROM game_results r JOIN players p ON p.id = r.player_id
        WHERE r.game_id = ?1 AND r.eligible_qsos > 0`,
    )
    .bind(g.id)
    .all<ResultRow>();
  const toEntry = (r: ResultRow, rank: number | null, callsign: string, handicap: FogHandicap | null): StandingsEntry => ({
    playerId: r.player_id,
    rank,
    callsign,
    score: r.score,
    uniqueShots: r.unique_shots,
    hits: r.hits,
    machinesDestroyed: r.machines_destroyed,
    consumedQsos: r.consumed_qsos,
    shotsFired: r.on_board_contacts,
    qsosToFinalScore: r.qsos_to_final_score,
    lastScoringAt: r.last_scoring_at === null ? null : isoUtc(r.last_scoring_at),
    achievements: JSON.parse(r.achievements_json) as Achievement[],
    handicap,
  });
  if (g.finalised_at !== null) {
    return results
      .filter((r) => r.final_rank !== null)
      .map((r) => toEntry(r, r.final_rank!, r.status === 'deleted' ? DELETED_PLAYER : (r.display_callsign ?? r.callsign), r.final_handicap))
      .sort((a, b) => a.rank! - b.rank! || (a.callsign < b.callsign ? -1 : 1));
  }
  // Live: a player under a thick fog handicap is not ranked, so no rank or gap gives their score away.
  const active = results.filter((r) => r.status === 'active');
  const live = active.filter((r) => r.fog_handicap !== 'thick');
  const unranked = active
    .filter((r) => r.fog_handicap === 'thick')
    .map((r) => toEntry(r, null, r.callsign, r.fog_handicap))
    .sort((a, b) => (a.callsign.toUpperCase() < b.callsign.toUpperCase() ? -1 : 1));
  const ranked = rankResults(
    live.map((r) => ({
      r,
      score: r.score,
      machinesDestroyed: r.machines_destroyed,
      hits: r.hits,
      qsosToFinalScore: r.qsos_to_final_score,
      lastScoringAt: r.last_scoring_at,
    })),
    (a, b) => (a.r.callsign < b.r.callsign ? -1 : 1),
  ).map((x) => toEntry(x.r, x.rank, x.r.callsign, x.r.fog_handicap));
  return [...ranked, ...unranked];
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
    const current = await currentGame(c);
    const openGames: PublicConfig['openGames'] = [];
    for (const g of await openGamesAt(c)) {
      if (isOpenForImports(g, c.now)) {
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
      analyticsToken: s.analyticsToken,
      qsoRetentionMonths: s.qsoRetentionMonths,
      privacyContact: s.privacyContact,
      privacyLegalBasis: s.privacyLegalBasis,
      currentGameId: current.id,
      previousGameId: await previousGameId(c.env.DB, current),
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
    const cache = await leaderboardCache(c);
    const g = await resolveGame(c, c.params.id!);
    const fog = fogMode(g, JSON.parse(g.rules_json) as GameRules);
    const entries = fogLeaderboard(
      (await leaderboardEntries(c.env.DB, g)).map(({ playerId: _p, ...e }) => e),
      fog,
    );
    const body: LeaderboardResponse = {
      game: { ...toSummary(g, c.now), playerCount: entries.length },
      provisional: g.finalised_at === null,
      entries,
      fogged: fog === 'thick',
      generatedAt: isoUtc(c.now),
      boardsAvailable: boardsAvailable(g),
    };
    return json(body, { cache });
  });

  // Another player's board, once the month is final and its fleet revealed: the squares they hit or
  // missed, never their contacts (no worked callsigns or contact times). Same visibility as the leaderboard.
  router.get('/games/:id/players/:callsign', async (c) => {
    const cache = await leaderboardCache(c);
    const g = await resolveGame(c, c.params.id!);
    if (!boardsAvailable(g)) throw new ApiError('FORBIDDEN', "Players' boards can be viewed once the month is final and its fleet revealed.");
    const callsign = c.params.callsign!.toUpperCase();
    const entry = (await leaderboardEntries(c.env.DB, g)).find((e) => e.callsign.toUpperCase() === callsign && e.callsign !== DELETED_PLAYER);
    if (!entry || entry.rank === null) throw new ApiError('NOT_FOUND', `${callsign} has no final result for ${g.id}`);
    const sc = await scoringContext(c.env.DB, g);
    const { result, shared } = await playerView(c.env.DB, sc, entry.playerId);
    const destroyed = shared ? new Set(shared.hits.completedBy.keys()) : new Set(result.destroyed.map((d) => d.ordinal));
    const cells = playerBoard(
      result,
      sc.fleet,
      sc.rules,
      shared ? { hits: shared.hits, playerId: entry.playerId, callsignOf: (id) => shared.callsigns.get(id) ?? 'another player' } : undefined,
    ).map(({ shotBy: _by, shotAt: _at, claimedAt: _claimed, ...cell }) => cell);
    const body: PublicPlayerBoard = {
      callsign: entry.callsign,
      rank: entry.rank,
      game: toDetail(g, c.now, await loadRulesChanges(c.env.DB, g)),
      counters: {
        consumedQsos: entry.consumedQsos,
        uniqueShots: entry.uniqueShots,
        hits: entry.hits,
        machinesDestroyed: entry.machinesDestroyed,
        score: entry.score,
      },
      cells,
      fleetStatus: sc.fleet.map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, destroyed: destroyed.has(m.ordinal) })),
      achievements: entry.achievements,
      handicap: entry.handicap,
    };
    return json(body, { cache: cache === PUBLIC_CACHE ? 'public, max-age=3600' : cache });
  });

  // The month in numbers (spec 014, ADR-0023): built when the month is finalised; same visibility as
  // the leaderboard. With the fleet unrevealed it names no square; it never names a worked station.
  router.get('/games/:id/summary', async (c) => {
    const cache = await leaderboardCache(c);
    const g = await resolveGame(c, c.params.id!);
    if (g.finalised_at === null) throw new ApiError('FORBIDDEN', 'The month in numbers is available once results are final.');
    const body: MonthSummary = await loadSummary(c.env.DB, g, await loadFleet(c.env.DB, g.id), c.now);
    return json(body, { cache: cache === PUBLIC_CACHE ? 'public, max-age=3600' : cache });
  });

  // A player's certificate for a finalised battle (spec 016): same visibility as the leaderboard.
  // Reads stored rows only; never a worked station, and no board or square for an unrevealed fleet.
  router.get('/games/:id/certificates/:callsign', async (c) => {
    const cache = await leaderboardCache(c);
    const g = await resolveGame(c, c.params.id!);
    if (g.finalised_at === null) throw new ApiError('FORBIDDEN', 'Certificates are issued once the results are final.');
    const body: CertificateResponse = await loadCertificate(c, g, c.params.callsign!, await leaderboardEntries(c.env.DB, g));
    return json(body, { cache: cache === PUBLIC_CACHE ? 'public, max-age=3600' : cache });
  });

  router.get('/games/:id/fleet', async (c) => {
    const g = await resolveGame(c, c.params.id!);
    if (g.finalised_at === null || g.fleet_revealed !== 1) throw new ApiError('FORBIDDEN', 'The fleet for this game has not been revealed.');
    const fleet = await loadFleet(c.env.DB, g.id);
    const body: FleetRevealResponse = { gameId: g.id, seed: g.fleet_seed, fleetCommitment: g.fleet_commitment, machines: fleet };
    return json(body, { cache: 'public, max-age=3600' });
  });
}
