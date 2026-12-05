/**
 * POST /api/v1/imports: bounded, idempotent, resumable QSO batches on radio-kit's import protocol
 * (ADR-0011, ADR-0020; spec 011-adopt-radio-kit, contracts/import-api.md). The kit owns the
 * envelope, idempotency and completion; War Machines' store re-validates every record with the
 * shared normalisers, applies the month and rules filters, stores the QSOs, and the route then
 * recomputes the player's results for every affected open game (never trusting client results).
 */
import { handleImportBatch, importStatus, parseImportBatch, recentImports, type ImportStore } from '@sdarc/radio-kit/imports';
import type { ImportBatchResponse, QsoRejectReason } from '@war-machines/shared';
import {
  MAX_IMPORT_BATCHES,
  MAX_IMPORT_RECORDS_PER_BATCH,
  isBandAllowed,
  isModeAllowed,
  isMonthId,
  isQsoInputShape,
  type GameRules,
} from '@war-machines/shared';
import { prepareQsos } from '@war-machines/game-engine';
import { LIMITS, assertSameOrigin, auditStatement, consumeLimit } from '../auth/guards.js';
import { requirePrincipal, type SessionPrincipal } from '../auth/session.js';
import { readJson, requireObject } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import { ensureGame, getGame, isOpenForImports, type GameRow } from '../services/games.js';
import { recomputePlayer } from '../services/results.js';

const FUTURE_TOLERANCE_SECONDS = 3600;
/** A replace names 1–3 months (scopes). */
const MAX_REPLACE_MONTHS = 3;

type Prepared = ReturnType<typeof prepareQsos>['accepted'][number];

const rulesCache = new WeakMap<GameRow, GameRules>();
function rulesOf(game: GameRow): GameRules {
  let r = rulesCache.get(game);
  if (!r) rulesCache.set(game, (r = JSON.parse(game.rules_json) as GameRules));
  return r;
}

/** Resolves which month games are open; creates current/previous-in-grace games on demand. */
async function openGames(c: RequestContext, monthIds: string[]): Promise<Map<string, GameRow>> {
  const open = new Map<string, GameRow>();
  for (const id of monthIds) {
    const g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
    if (g && isOpenForImports(g, c.now)) open.set(id, g);
  }
  return open;
}

/** Every month a replace names must be open for corrections. */
async function requireOpenForReplace(c: RequestContext, months: string[], open: Map<string, GameRow>): Promise<void> {
  for (const g of months) {
    const game = (await getGame(c.env.DB, g)) ?? (await ensureGame(c, g));
    if (!game || !isOpenForImports(game, c.now)) throw new ApiError('GAME_NOT_OPEN', `Game ${g} is not open for corrections.`, { gameId: g });
    open.set(g, game);
  }
}

/** War Machines' side of the protocol: which records count, how they are stored and replaced. */
function warMachinesStore(c: RequestContext, principal: SessionPrincipal, open: Map<string, GameRow>): ImportStore<Prepared> {
  const db = c.env.DB;
  return {
    async prepare(records, ctx) {
      // Validate record shapes strictly, then normalise and attribute with the shared code.
      const rejections: { index: number; code: QsoRejectReason }[] = [];
      const indexMap: number[] = [];
      const valid = records.flatMap((r, index) => {
        if (isQsoInputShape(r)) return (indexMap.push(index), [r]);
        rejections.push({ index, code: 'MALFORMED_RECORD' });
        return [];
      });
      const prepared = prepareQsos(valid, { callsign: principal.callsign, aliases: principal.aliases });
      for (const rej of prepared.rejected) rejections.push({ index: indexMap[rej.index]!, code: rej.reason });

      const months = [...new Set(prepared.accepted.map((q) => q.monthId))].sort();
      for (const [id, g] of await openGames(c, months)) open.set(id, g);
      const reject = (code: QsoRejectReason) => (rejections.push({ index: -1, code }), false);
      const accepted = prepared.accepted.filter((q) => {
        if (q.qsoAt > c.now + FUTURE_TOLERANCE_SECONDS) return reject('INVALID_DATETIME');
        const game = open.get(q.monthId);
        if (!game) return reject('OUTSIDE_OPEN_GAMES');
        // Only modes and bands the month's rules count are stored (data minimisation).
        if (!isModeAllowed(rulesOf(game), q.mode)) return reject('MODE_NOT_ALLOWED');
        if (!isBandAllowed(rulesOf(game), q.band)) return reject('BAND_NOT_ALLOWED');
        return true;
      });
      if (ctx.request.mode === 'replace') await requireOpenForReplace(c, ctx.request.scopes, open);
      return {
        accepted,
        rejections,
        fingerprints: accepted.map((q) => q.fingerprint),
        affectedScopes: [...new Set([...accepted.map((q) => q.monthId), ...ctx.request.scopes])].sort(),
      };
    },

    async countExisting(d, playerId, fingerprints) {
      const r = await d
        .prepare('SELECT COUNT(*) AS n FROM qsos WHERE player_id = ?1 AND fingerprint IN (SELECT value FROM json_each(?2))')
        .bind(playerId, JSON.stringify(fingerprints))
        .first<{ n: number }>();
      return r?.n ?? 0;
    },

    async applyStatements(accepted, ctx) {
      if (!accepted.length) return [];
      const payload = JSON.stringify(
        accepted.map((q) => ({
          g: q.monthId,
          f: q.fingerprint,
          s: q.stationCallsign,
          ss: q.stationSource,
          w: q.workedCallsign,
          t: q.qsoAt,
          b: q.band,
          m: q.mode,
          l: q.locator,
        })),
      );
      return [
        db
          .prepare(
            // received_at (upload deadlines, ADR-0022) is set on first receipt only: the upsert below never changes it.
            `INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at, received_at)
             SELECT ?1, json_extract(value, '$.g'), json_extract(value, '$.f'), json_extract(value, '$.s'), json_extract(value, '$.ss'), json_extract(value, '$.w'),
                    json_extract(value, '$.t'), json_extract(value, '$.b'), json_extract(value, '$.m'), json_extract(value, '$.l'), ?2, ?2, ?3, ?3
               FROM json_each(?4)
              WHERE (SELECT finalised_at FROM games WHERE id = json_extract(value, '$.g')) IS NULL
             ON CONFLICT (player_id, fingerprint) DO UPDATE SET last_import_id = excluded.last_import_id,
               locator = CASE
                 WHEN qsos.locator IS NULL THEN excluded.locator
                 WHEN excluded.locator IS NULL THEN qsos.locator
                 WHEN (excluded.locator GLOB '[A-R][A-R][0-9][0-9]*') <> (qsos.locator GLOB '[A-R][A-R][0-9][0-9]*')
                   THEN CASE WHEN excluded.locator GLOB '[A-R][A-R][0-9][0-9]*' THEN excluded.locator ELSE qsos.locator END
                 WHEN excluded.locator < qsos.locator THEN excluded.locator
                 ELSE qsos.locator END`,
          )
          .bind(ctx.playerId, ctx.importId, ctx.now, payload),
      ];
    },

    finaliseReplaceStatements({ playerId, importId, scopes, guard }) {
      // The replaced months' contacts that this import didn't send again.
      return [
        db
          .prepare(`DELETE FROM qsos WHERE player_id = ? AND last_import_id <> ? AND game_id IN (SELECT value FROM json_each(?)) AND ${guard.sql}`)
          .bind(playerId, importId, JSON.stringify(scopes), ...guard.params),
      ];
    },
  };
}

async function postBatch(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const principal = await requirePrincipal(c);
  const req = parseImportBatch(requireObject(await readJson(c.request)), {
    maxRecords: MAX_IMPORT_RECORDS_PER_BATCH,
    maxBatches: MAX_IMPORT_BATCHES,
    maxScopes: MAX_REPLACE_MONTHS,
  });
  if (!req.scopes.every(isMonthId)) throw new ApiError('VALIDATION_FAILED', 'A replace names 1–3 months as scopes, such as 2026-11.', { field: 'scopes' });
  await consumeLimit(c, LIMITS.importPerPlayer, String(principal.playerId));
  const db = c.env.DB;
  const open = new Map<string, GameRow>();
  // A new replace upload naming a closed month is refused before anything is stored.
  if (req.mode === 'replace') {
    const known = await db
      .prepare('SELECT 1 AS known FROM imports WHERE player_id = ?1 AND client_token = ?2')
      .bind(principal.playerId, req.importToken)
      .first();
    if (!known) await requireOpenForReplace(c, req.scopes, open);
  }

  const result = await handleImportBatch(db, req, { playerId: principal.playerId, now: c.now }, warMachinesStore(c, principal, open));
  if (result.completedNow)
    await auditStatement(db, c.now, `player:${principal.playerId}`, 'import.completed', result.status.id, {
      mode: req.mode,
      removed: result.removed ?? 0,
    }).run();

  // Recompute the player's results for every affected open game, from scratch.
  if (!result.batch.alreadyReceived)
    for (const gameId of result.status.affectedScopes) {
      const game = open.get(gameId);
      if (game) await recomputePlayer(db, game, principal.playerId, c.now);
    }

  c.log('info', 'import_batch', {
    batch: req.batchIndex,
    of: req.batchCount,
    accepted: result.batch.accepted,
    duplicate: result.batch.duplicate,
    rejected: result.batch.rejected,
    removed: result.removed ?? 0,
  });
  const res: ImportBatchResponse = { import: result.status, batch: result.batch, rejections: result.rejections };
  return json(res);
}

async function getImport(c: RequestContext, principal: SessionPrincipal): Promise<Response> {
  const id = c.params.id!;
  if (!/^[0-9a-f]{32}$/.test(id)) throw new ApiError('NOT_FOUND', 'Import not found');
  const status = await importStatus(c.env.DB, id, principal.playerId);
  if (!status) throw new ApiError('NOT_FOUND', 'Import not found');
  return json(status);
}

export function registerImportRoutes(router: Router): void {
  router.post('/imports', postBatch);
  router.get('/imports/:id', async (c) => getImport(c, await requirePrincipal(c, { allowSuspended: true })));
  router.get('/me/imports', async (c) => {
    const p = await requirePrincipal(c, { allowSuspended: true });
    return json({ imports: await recentImports(c.env.DB, p.playerId, 25) });
  });
}
