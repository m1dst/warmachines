/**
 * POST /api/v1/imports: bounded, idempotent, resumable QSO batches on radio-kit's import protocol
 * (ADR-0011, ADR-0020; spec 011-adopt-radio-kit, contracts/import-api.md). The kit owns the
 * envelope, idempotency and completion; War Machines' store re-validates every record with the
 * shared normalisers, applies the month and rules filters, stores the QSOs, and the route then
 * recomputes the player's results for every affected open game (never trusting client results).
 *
 * Uploads only add (ADR-0024): a player cannot remove contacts or move a stored square, so a shot,
 * once its result has been seen, stays. Organisers correct logs with `admin qso remove`.
 */
import { handleImportBatch, importStatus, parseImportBatch, recentImports, type ImportStore } from '@sdarc/radio-kit/imports';
import type { ImportBatchResponse, QsoRejectReason } from '@war-machines/shared';
import { MAX_IMPORT_BATCHES, MAX_IMPORT_RECORDS_PER_BATCH, isBandAllowed, isModeAllowed, isQsoInputShape, type GameRules } from '@war-machines/shared';
import { prepareQsos } from '@war-machines/game-engine';
import { LIMITS, assertSameOrigin, auditStatement, consumeLimit } from '../auth/guards.js';
import { requirePrincipal, type SessionPrincipal } from '../auth/session.js';
import { readJson, requireObject } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import { gameForQso, isOpenForImports, openGamesAt, type GameRow } from '../services/games.js';
import { recomputePlayer } from '../services/results.js';

const FUTURE_TOLERANCE_SECONDS = 3600;
/** The kit's envelope limit on scopes; War Machines refuses replace uploads, so none are used. */
const MAX_REPLACE_MONTHS = 3;

type Prepared = ReturnType<typeof prepareQsos>['accepted'][number];

const rulesCache = new WeakMap<GameRow, GameRules>();
function rulesOf(game: GameRow): GameRules {
  let r = rulesCache.get(game);
  if (!r) rulesCache.set(game, (r = JSON.parse(game.rules_json) as GameRules));
  return r;
}

/**
 * The games accepting uploads now, by id; creates current/previous-in-grace month games on demand.
 * Contacts are attributed by time to the game whose window holds them (spec 015, ADR-0025).
 */
async function openGames(c: RequestContext): Promise<Map<string, GameRow>> {
  const open = new Map<string, GameRow>();
  for (const g of await openGamesAt(c)) if (isOpenForImports(g, c.now)) open.set(g.id, g);
  return open;
}

type Attributed = Prepared & { gameId: string };

/** War Machines' side of the protocol: which records count and how they are stored. */
function warMachinesStore(c: RequestContext, principal: SessionPrincipal, open: Map<string, GameRow>): ImportStore<Attributed> {
  const db = c.env.DB;
  return {
    async prepare(records) {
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

      if (prepared.accepted.length) for (const [id, g] of await openGames(c)) open.set(id, g);
      const games = [...open.values()];
      const reject = (code: QsoRejectReason) => (rejections.push({ index: -1, code }), []);
      const accepted = prepared.accepted.flatMap((q): Attributed[] => {
        if (q.qsoAt > c.now + FUTURE_TOLERANCE_SECONDS) return reject('INVALID_DATETIME');
        const game = gameForQso(games, q.qsoAt);
        if (!game) return reject('OUTSIDE_OPEN_GAMES');
        // Only modes and bands the game's rules count are stored (data minimisation).
        if (!isModeAllowed(rulesOf(game), q.mode)) return reject('MODE_NOT_ALLOWED');
        if (!isBandAllowed(rulesOf(game), q.band)) return reject('BAND_NOT_ALLOWED');
        return [{ ...q, gameId: game.id }];
      });
      return {
        accepted,
        rejections,
        fingerprints: accepted.map((q) => q.fingerprint),
        affectedScopes: [...new Set(accepted.map((q) => q.gameId))].sort(),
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
          g: q.gameId,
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
            // A valid stored square never changes either (ADR-0024): re-sending a contact with another
            // square would move a shot after its result was seen. A missing or invalid one may be filled.
            `INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at, received_at)
             SELECT ?1, json_extract(value, '$.g'), json_extract(value, '$.f'), json_extract(value, '$.s'), json_extract(value, '$.ss'), json_extract(value, '$.w'),
                    json_extract(value, '$.t'), json_extract(value, '$.b'), json_extract(value, '$.m'), json_extract(value, '$.l'), ?2, ?2, ?3, ?3
               FROM json_each(?4)
              WHERE (SELECT finalised_at FROM games WHERE id = json_extract(value, '$.g')) IS NULL
             ON CONFLICT (player_id, fingerprint) DO UPDATE SET last_import_id = excluded.last_import_id,
               locator = CASE
                 WHEN qsos.locator GLOB '[A-R][A-R][0-9][0-9]*' THEN qsos.locator
                 WHEN excluded.locator GLOB '[A-R][A-R][0-9][0-9]*' THEN excluded.locator
                 ELSE COALESCE(qsos.locator, excluded.locator) END`,
          )
          .bind(ctx.playerId, ctx.importId, ctx.now, payload),
      ];
    },

    finaliseReplaceStatements() {
      // Never reached: postBatch refuses replace uploads (ADR-0024). Removes nothing if it were.
      return [];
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
  // Uploads only add (ADR-0024): replacing a month's contacts would let a player withdraw misses.
  if (req.mode === 'replace')
    throw new ApiError(
      'VALIDATION_FAILED',
      'Uploads add to the contacts you sent before; they cannot replace them. If your log had a mistake, ask your club organiser to correct it.',
      { field: 'mode' },
    );
  await consumeLimit(c, LIMITS.importPerPlayer, String(principal.playerId));
  const db = c.env.DB;
  const open = new Map<string, GameRow>();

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
