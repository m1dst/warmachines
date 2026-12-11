import type { BestContact, DestroyedMachine, GameRules, MyCertificatesResponse, MyQsosResponse, PlayerGameState } from '@war-machines/shared';
import { certificatePath, gameDisplayName, isGameId, isoUtc, medalFor } from '@war-machines/shared';
import { cellSquare, isMonthWide, playerBoard, type FleetMachine, type PlayerResult } from '@war-machines/game-engine';
import { LIMITS, assertSameOrigin, auditStatement, consumeLimit } from '../auth/guards.js';
import { requirePrincipal } from '../auth/session.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import { currentGameRow, ensureGame, fogMode, getGame, maybeFinalise, loadRulesChanges, toDetail, type GameRow } from '../services/games.js';
import { playerView, recomputeGame, scoringContext, upsertResultStatement } from '../services/results.js';
import { leaderboardEntries } from './games.js';
import { fogPlayerState } from '../services/fog.js';

async function gameFor(c: RequestContext, id: string): Promise<GameRow> {
  if (!isGameId(id)) throw new ApiError('VALIDATION_FAILED', 'Game id must look like YYYY-MM or YYYY-MMb');
  const g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
  if (!g) throw new ApiError('NOT_FOUND', `No game exists for ${id}`);
  return maybeFinalise(c.env.DB, g, c.now);
}

async function myGame(c: RequestContext): Promise<Response> {
  const p = await requirePrincipal(c, { allowSuspended: true });
  const g = await gameFor(c, c.params.id!);
  const sc = await scoringContext(c.env.DB, g);
  const { result, shared } = await playerView(c.env.DB, sc, p.playerId);
  // Shared-hits months: machines destroyed by anyone are shown to everyone (ADR-0016).
  const destroyedSet = shared
    ? new Map([...shared.hits.completedBy.entries()].map(([ordinal, claim]) => [ordinal, { ordinal, at: claim.qsoAt, by: claim.playerId }]))
    : new Map(result.destroyed.map((d) => [d.ordinal, { ...d, by: undefined as number | undefined }]));
  // Only destroyed machines are described — never positions of machines still hidden.
  const destroyed: DestroyedMachine[] = sc.fleet
    .filter((m) => destroyedSet.has(m.ordinal))
    .map((m) => {
      const d = destroyedSet.get(m.ordinal)!;
      // Shared and team months: who is credited with the destroying hit (spec 014 honour roll).
      const by = shared && d.by !== undefined ? (shared.callsigns.get(d.by) ?? 'another player') : undefined;
      return {
        ordinal: m.ordinal,
        type: m.type,
        name: m.name,
        length: m.length,
        cells: m.cells,
        destroyedAt: isoUtc(d.at),
        ...(by ? { destroyedBy: by } : {}),
      };
    });
  // Every machine on the board the player sees is destroyed (spec 014): when the last one fell.
  const fleetDestroyedAt =
    sc.fleet.length > 0 && destroyedSet.size === sc.fleet.length ? isoUtc(Math.max(...[...destroyedSet.values()].map((d) => d.at))) : null;
  const lastUpload = await c.env.DB.prepare("SELECT MAX(completed_at) AS at FROM imports WHERE player_id = ?1 AND status = 'completed'")
    .bind(p.playerId)
    .first<{ at: number | null }>();
  const entries = await leaderboardEntries(c.env.DB, g);
  const mine = entries.find((e) => e.playerId === p.playerId);
  const stored = await c.env.DB.prepare('SELECT recalculated_at FROM game_results WHERE game_id = ?1 AND player_id = ?2')
    .bind(g.id, p.playerId)
    .first<{ recalculated_at: number }>();
  const body: PlayerGameState = {
    game: toDetail(g, c.now, await loadRulesChanges(c.env.DB, g)),
    counters: {
      eligibleQsos: result.eligibleQsos,
      consumedQsos: result.consumedQsos,
      remainingAllowance: result.remainingAllowance,
      onBoardContacts: result.onBoardContacts,
      uniqueShots: result.uniqueShots,
      duplicateSquareContacts: result.duplicateSquareContacts,
      missingLocator: result.missingLocator,
      outOfBoard: result.outOfBoard,
      takenSquares: result.takenSquares,
      lateUploads: result.lateUploads,
      hits: result.hits,
      machinesDestroyed: result.machinesDestroyed,
      score: result.score,
    },
    cells: playerBoard(
      result,
      sc.fleet,
      sc.rules,
      shared ? { hits: shared.hits, playerId: p.playerId, callsignOf: (id) => shared.callsigns.get(id) ?? 'another player' } : undefined,
    ),
    destroyed,
    // Hidden fleet (ADR-0021): until the month is finalised, only destroyed machines are listed.
    fleetStatus: sc.fleet
      .filter((m) => !sc.rules.hideFleet || g.finalised_at !== null || destroyedSet.has(m.ordinal))
      .map((m) => ({ ordinal: m.ordinal, type: m.type, name: m.name, length: m.length, destroyed: destroyedSet.has(m.ordinal) })),
    achievements: result.achievements,
    qsosToFinalScore: result.qsosToFinalScore,
    lastScoringAt: result.lastScoringAt === null ? null : isoUtc(result.lastScoringAt),
    rank: mine?.rank ?? null,
    recalculatedAt: stored ? isoUtc(stored.recalculated_at) : null,
    // The player's own; never sent on public boards (spec 014 clarification 2).
    bestContact: bestContact(result, sc.fleet, sc.rules.region),
    lastUploadAt: lastUpload?.at ? isoUtc(lastUpload.at) : null,
    fleetDestroyedAt,
  };
  // Fog (spec 017): no square says whether machines may be placed there; thick fog, no result either.
  return json(fogPlayerState(body, result, sc.rules, fogMode(g, sc.rules)));
}

/**
 * The contact that destroyed the player's first machine, otherwise their first hit (spec 014).
 * From the player's own result only.
 */
export function bestContact(result: PlayerResult, fleet: readonly FleetMachine[], region: Parameters<typeof cellSquare>[1]): BestContact | null {
  const first = [...result.destroyed].sort((a, b) => a.at - b.at || a.qsoIndex - b.qsoIndex)[0];
  if (first) {
    const o = result.outcomes.find((x) => x.index === first.qsoIndex);
    if (o && o.cell !== undefined) {
      const machine = fleet.find((m) => m.ordinal === first.ordinal);
      return { workedCallsign: o.workedCallsign, square: cellSquare(o.cell, region), at: isoUtc(o.qsoAt), ...(machine ? { machineName: machine.name } : {}) };
    }
  }
  const hit = result.shots.find((s) => s.hit);
  return hit ? { workedCallsign: hit.workedCallsign, square: cellSquare(hit.cell, region), at: isoUtc(hit.qsoAt) } : null;
}

async function rebuild(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const p = await requirePrincipal(c);
  // Counted before any work, so a refused request costs one small write.
  await consumeLimit(c, LIMITS.rebuildPerPlayer, String(p.playerId));
  const g = await gameFor(c, c.params.id!);
  const sc = await scoringContext(c.env.DB, g);
  const { result } = await playerView(c.env.DB, sc, p.playerId);
  if (g.finalised_at !== null) {
    // Completed games are immutable: verify only.
    const stored = await c.env.DB.prepare('SELECT score, hits, machines_destroyed, consumed_qsos FROM game_results WHERE game_id = ?1 AND player_id = ?2')
      .bind(g.id, p.playerId)
      .first<{ score: number; hits: number; machines_destroyed: number; consumed_qsos: number }>();
    const matches =
      !!stored &&
      stored.score === result.score &&
      stored.hits === result.hits &&
      stored.machines_destroyed === result.machinesDestroyed &&
      stored.consumed_qsos === result.consumedQsos;
    return json({ gameId: g.id, rebuilt: false, verified: matches, score: result.score });
  }
  if (isMonthWide(sc.rules)) await recomputeGame(c.env.DB, g, c.now, sc);
  else await upsertResultStatement(c.env.DB, g.id, p.playerId, result, c.now).run();
  // Thick fog (spec 017): the rebuild runs, but the score stays hidden until the month is final.
  return json({ gameId: g.id, rebuilt: true, verified: true, score: fogMode(g, sc.rules) === 'thick' ? null : result.score });
}

async function myQsos(c: RequestContext): Promise<Response> {
  const p = await requirePrincipal(c, { allowSuspended: true });
  const gameId = c.url.searchParams.get('game') ?? (await currentGameRow(c))?.id ?? '';
  if (!isGameId(gameId)) throw new ApiError('VALIDATION_FAILED', 'game must look like YYYY-MM or YYYY-MMb');
  const limit = Math.min(500, Math.max(1, Number(c.url.searchParams.get('limit') ?? '250') || 250));
  const offset = Math.max(0, Number(c.url.searchParams.get('offset') ?? '0') || 0);
  const total = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM qsos WHERE player_id = ?1 AND game_id = ?2').bind(p.playerId, gameId).first<{ n: number }>();
  const { results } = await c.env.DB.prepare(
    `SELECT game_id, worked_callsign, qso_at, band, mode, locator, station_callsign, station_source FROM qsos
      WHERE player_id = ?1 AND game_id = ?2 ORDER BY qso_at, worked_callsign, band, fingerprint LIMIT ?3 OFFSET ?4`,
  )
    .bind(p.playerId, gameId, limit, offset)
    .all<{
      game_id: string;
      worked_callsign: string;
      qso_at: number;
      band: string;
      mode: string;
      locator: string | null;
      station_callsign: string;
      station_source: string;
    }>();
  const body: MyQsosResponse = {
    gameId,
    total: total?.n ?? 0,
    qsos: results.map((r) => ({
      gameId: r.game_id,
      workedCallsign: r.worked_callsign,
      qsoAt: isoUtc(r.qso_at),
      band: r.band,
      mode: r.mode,
      locator: r.locator,
      stationCallsign: r.station_callsign,
      stationSource: r.station_source,
    })),
  };
  return json(body);
}

async function exportData(c: RequestContext): Promise<Response> {
  const p = await requirePrincipal(c, { allowSuspended: true });
  const db = c.env.DB;
  const [player, aliases, qsos, imports, results] = await db.batch([
    db.prepare('SELECT callsign, status, created_at, deletion_requested_at FROM players WHERE id = ?1').bind(p.playerId),
    db.prepare('SELECT callsign, status, created_at FROM player_aliases WHERE player_id = ?1').bind(p.playerId),
    db
      .prepare(
        'SELECT game_id, worked_callsign, qso_at, band, mode, locator, station_callsign, station_source, created_at FROM qsos WHERE player_id = ?1 ORDER BY qso_at',
      )
      .bind(p.playerId),
    db
      .prepare(
        'SELECT id, mode, source, status, records_received, records_accepted, records_duplicate, records_rejected, records_removed, created_at, completed_at FROM imports WHERE player_id = ?1 ORDER BY created_at',
      )
      .bind(p.playerId),
    db
      .prepare(
        'SELECT r.game_id, r.score, r.hits, r.machines_destroyed, r.unique_shots, r.consumed_qsos, r.final_rank, g.rules_json, g.finalised_at FROM game_results r JOIN games g ON g.id = r.game_id WHERE r.player_id = ?1 ORDER BY r.game_id',
      )
      .bind(p.playerId),
  ]);
  // Thick fog (spec 017): results of a month still in thick fog stay out until its fog clears.
  type ResultExportRow = Record<string, unknown> & { rules_json: string; finalised_at: number | null };
  const resultRows = ((results?.results ?? []) as ResultExportRow[])
    .filter((r) => fogMode(r, JSON.parse(r.rules_json) as GameRules) !== 'thick')
    .map(({ rules_json: _r, finalised_at: _f, ...row }) => row);
  const body = {
    exportedAt: isoUtc(c.now),
    note:
      'Personal data held by this War Machines installation. Credentials and sessions are stored only as one-way hashes and are not included.' +
      ' Results of months in thick fog are included once their fog clears.',
    player: player?.results[0] ?? null,
    aliases: aliases?.results ?? [],
    qsos: qsos?.results ?? [],
    imports: imports?.results ?? [],
    results: resultRows,
  };
  return json(body, { headers: { 'Content-Disposition': `attachment; filename="war-machines-${p.callsign}-export.json"` } });
}

/** GET /me/certificates (spec 016): my ranked results in finalised battles, newest first, in one query. */
async function myCertificates(c: RequestContext): Promise<Response> {
  const p = await requirePrincipal(c, { allowSuspended: true });
  const { results } = await c.env.DB.prepare(
    `SELECT g.id, g.starts_at, g.ends_at, r.final_rank, r.score, COALESCE(r.display_callsign, ?2) AS callsign,
            (SELECT COUNT(*) FROM game_results o WHERE o.game_id = g.id AND o.final_rank IS NOT NULL) AS operators
       FROM game_results r JOIN games g ON g.id = r.game_id
      WHERE r.player_id = ?1 AND r.final_rank IS NOT NULL AND g.finalised_at IS NOT NULL
      ORDER BY g.starts_at DESC, g.id DESC`,
  )
    .bind(p.playerId, p.callsign)
    .all<{ id: string; starts_at: number; ends_at: number; final_rank: number; score: number; callsign: string; operators: number }>();
  const body: MyCertificatesResponse = {
    certificates: results.map((r) => ({
      gameId: r.id,
      name: gameDisplayName(r.id),
      startsAt: isoUtc(r.starts_at),
      endsAt: isoUtc(r.ends_at),
      rank: r.final_rank,
      operators: r.operators,
      score: r.score,
      medal: medalFor(r.final_rank),
      path: certificatePath(r.id, r.callsign),
    })),
  };
  return json(body, { headers: { 'Cache-Control': 'private, no-store' } });
}

async function deletionRequest(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const p = await requirePrincipal(c, { allowSuspended: true });
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE players SET deletion_requested_at = COALESCE(deletion_requested_at, ?2), updated_at = ?2 WHERE id = ?1').bind(p.playerId, c.now),
    auditStatement(c.env.DB, c.now, `player:${p.playerId}`, 'player.deletion_requested', p.callsign),
  ]);
  return json({ ok: true, message: 'Your deletion request has been recorded. The club organiser will process it and remove your QSOs and credentials.' });
}

export function registerMeRoutes(router: Router): void {
  router.get('/me/games/:id', myGame);
  router.post('/me/games/:id/rebuild', rebuild);
  router.get('/me/qsos', myQsos);
  router.get('/me/export', exportData);
  router.get('/me/certificates', myCertificates);
  router.post('/me/deletion-request', deletionRequest);
}
