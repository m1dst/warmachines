/**
 * POST /api/v1/imports — bounded, idempotent, resumable QSO batches (ADR-0011).
 * The server re-validates every record with the shared normalisers and recomputes the
 * player's results from scratch for every affected game (never trusts client results).
 */
import type { ImportBatchResponse, ImportMode, ImportRejection, ImportStatus, QsoRejectReason } from '@war-machines/shared';
import {
  MAX_IMPORT_BATCHES,
  MAX_IMPORT_RECORDS_PER_BATCH,
  isBandAllowed,
  isModeAllowed,
  isMonthId,
  isQsoInputShape,
  isoUtc,
  type GameRules,
} from '@war-machines/shared';
import { prepareQsos } from '@war-machines/game-engine';
import { LIMITS, assertSameOrigin, auditStatement, consumeLimit } from '../auth/guards.js';
import { requirePrincipal, type SessionPrincipal } from '../auth/session.js';
import { randomId } from '../auth/crypto.js';
import { readJson, requireObject } from '../http/body.js';
import { ApiError } from '../http/errors.js';
import { json } from '../http/response.js';
import type { RequestContext, Router } from '../http/router.js';
import { ensureGame, getGame, isOpenForImports, type GameRow } from '../services/games.js';
import { recomputePlayer } from '../services/results.js';

const FUTURE_TOLERANCE_SECONDS = 3600;

interface ImportRow {
  id: string;
  player_id: number;
  client_token: string;
  mode: ImportMode;
  replace_games_json: string;
  source: string | null;
  status: 'receiving' | 'completed';
  batch_count: number;
  records_received: number;
  records_accepted: number;
  records_duplicate: number;
  records_rejected: number;
  records_removed: number;
  affected_games_json: string;
  created_at: number;
  completed_at: number | null;
}

async function loadImport(db: D1Database, where: string, ...binds: unknown[]): Promise<ImportRow | null> {
  return db
    .prepare(`SELECT * FROM imports WHERE ${where}`)
    .bind(...binds)
    .first<ImportRow>();
}

async function toStatus(db: D1Database, row: ImportRow): Promise<ImportStatus> {
  const { results } = await db
    .prepare('SELECT batch_index FROM import_batches WHERE import_id = ?1 ORDER BY batch_index')
    .bind(row.id)
    .all<{ batch_index: number }>();
  return {
    id: row.id,
    importToken: row.client_token,
    mode: row.mode,
    status: row.status,
    source: row.source,
    batchCount: row.batch_count,
    batchesReceived: results.map((r) => r.batch_index),
    recordsReceived: row.records_received,
    recordsAccepted: row.records_accepted,
    recordsDuplicate: row.records_duplicate,
    recordsRejected: row.records_rejected,
    recordsRemoved: row.records_removed,
    affectedGames: JSON.parse(row.affected_games_json) as string[],
    createdAt: isoUtc(row.created_at),
    completedAt: row.completed_at === null ? null : isoUtc(row.completed_at),
  };
}

interface ParsedBatch {
  importToken: string;
  batchIndex: number;
  batchCount: number;
  mode: ImportMode;
  replaceGames: string[];
  source: string | null;
  records: unknown[];
}

function parseBatch(body: Record<string, unknown>): ParsedBatch {
  const fail = (msg: string, field: string) => new ApiError('VALIDATION_FAILED', msg, { field });
  const importToken = body.importToken;
  if (typeof importToken !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(importToken))
    throw fail('importToken must be 8–64 letters, digits or dashes', 'importToken');
  const batchCount = body.batchCount;
  if (!Number.isInteger(batchCount) || (batchCount as number) < 1 || (batchCount as number) > MAX_IMPORT_BATCHES)
    throw fail(`batchCount must be 1–${MAX_IMPORT_BATCHES}`, 'batchCount');
  const batchIndex = body.batchIndex;
  if (!Number.isInteger(batchIndex) || (batchIndex as number) < 0 || (batchIndex as number) >= (batchCount as number))
    throw fail('batchIndex out of range', 'batchIndex');
  const mode = body.mode ?? 'merge';
  if (mode !== 'merge' && mode !== 'replace') throw fail('mode must be merge or replace', 'mode');
  let replaceGames: string[] = [];
  if (mode === 'replace') {
    const rg = body.replaceGames;
    if (!Array.isArray(rg) || rg.length < 1 || rg.length > 3 || !rg.every((g) => typeof g === 'string' && isMonthId(g)))
      throw fail('replace mode requires replaceGames: 1–3 month ids', 'replaceGames');
    replaceGames = [...new Set(rg as string[])].sort();
  }
  const source = typeof body.source === 'string' ? body.source.replace(/[^\w .()+-]/g, '').slice(0, 120) || null : null;
  const records = body.records;
  if (!Array.isArray(records) || records.length > MAX_IMPORT_RECORDS_PER_BATCH)
    throw fail(`records must be an array of at most ${MAX_IMPORT_RECORDS_PER_BATCH} items`, 'records');
  return { importToken, batchIndex: batchIndex as number, batchCount: batchCount as number, mode, replaceGames, source, records };
}

/** Resolves which month games are open; creates current/previous-in-grace games on demand. */
const rulesCache = new WeakMap<GameRow, GameRules>();
function rulesOf(game: GameRow): GameRules {
  let r = rulesCache.get(game);
  if (!r) rulesCache.set(game, (r = JSON.parse(game.rules_json) as GameRules));
  return r;
}

async function openGames(c: RequestContext, monthIds: string[]): Promise<Map<string, GameRow>> {
  const open = new Map<string, GameRow>();
  for (const id of monthIds) {
    const g = (await getGame(c.env.DB, id)) ?? (await ensureGame(c, id));
    if (g && isOpenForImports(g, c.now)) open.set(id, g);
  }
  return open;
}

async function postBatch(c: RequestContext): Promise<Response> {
  assertSameOrigin(c);
  const principal = await requirePrincipal(c);
  const batch = parseBatch(requireObject(await readJson(c.request)));
  await consumeLimit(c, LIMITS.importPerPlayer, String(principal.playerId));
  const db = c.env.DB;

  let existing = await loadImport(db, 'player_id = ?1 AND client_token = ?2', principal.playerId, batch.importToken);
  if (
    existing &&
    (existing.batch_count !== batch.batchCount || existing.mode !== batch.mode || existing.replace_games_json !== JSON.stringify(batch.replaceGames))
  ) {
    throw new ApiError('IMPORT_CONFLICT', 'This import token was already used with different parameters. Start a new upload.');
  }
  if (existing) {
    const seen = await db.prepare('SELECT 1 AS seen FROM import_batches WHERE import_id = ?1 AND batch_index = ?2').bind(existing.id, batch.batchIndex).first();
    if (seen) {
      const res: ImportBatchResponse = {
        import: await toStatus(db, existing),
        batch: { index: batch.batchIndex, accepted: 0, duplicate: 0, rejected: 0, alreadyReceived: true },
        rejections: [],
        results: [],
      };
      return json(res);
    }
  }

  // Validate record shapes strictly, then normalise + attribute with the shared engine code.
  const rejections: ImportRejection[] = [];
  const shaped = batch.records.map((r, index) => {
    if (isQsoInputShape(r)) return r;
    rejections.push({ index, reason: 'MALFORMED_RECORD' });
    return null;
  });
  const indexMap: number[] = [];
  const valid = shaped.flatMap((r, i) => (r ? (indexMap.push(i), [r]) : []));
  const prepared = prepareQsos(valid, { callsign: principal.callsign, aliases: principal.aliases });
  for (const rej of prepared.rejected) rejections.push({ index: indexMap[rej.index]!, reason: rej.reason });

  const months = [...new Set(prepared.accepted.map((q) => q.monthId))].sort();
  const open = await openGames(c, months);
  const reject = (reason: QsoRejectReason) => (q: (typeof prepared.accepted)[number]) => {
    rejections.push({ index: -1, reason });
    return q;
  };
  const accepted = prepared.accepted.filter((q) => {
    if (q.qsoAt > c.now + FUTURE_TOLERANCE_SECONDS) return !reject('INVALID_DATETIME')(q);
    const game = open.get(q.monthId);
    if (!game) return !reject('OUTSIDE_OPEN_GAMES')(q);
    // Only modes the month's rules count are stored (data minimisation).
    if (!isModeAllowed(rulesOf(game), q.mode)) return !reject('MODE_NOT_ALLOWED')(q);
    if (!isBandAllowed(rulesOf(game), q.band)) return !reject('BAND_NOT_ALLOWED')(q);
    return true;
  });
  if (batch.mode === 'replace') {
    for (const g of batch.replaceGames) {
      const game = (await getGame(db, g)) ?? (await ensureGame(c, g));
      if (!game || !isOpenForImports(game, c.now)) throw new ApiError('GAME_NOT_OPEN', `Game ${g} is not open for corrections.`, { gameId: g });
      open.set(g, game);
    }
  }

  const importId = existing?.id ?? randomId();
  const fingerprints = accepted.map((q) => q.fingerprint);
  const dupRows = fingerprints.length
    ? await db
        .prepare('SELECT fingerprint FROM qsos WHERE player_id = ?1 AND fingerprint IN (SELECT value FROM json_each(?2))')
        .bind(principal.playerId, JSON.stringify(fingerprints))
        .all<{ fingerprint: string }>()
    : { results: [] };
  const duplicateCount = dupRows.results.length;
  const acceptedCount = accepted.length - duplicateCount;
  const rejectedCount = rejections.length;
  const affected = [...new Set([...accepted.map((q) => q.monthId), ...batch.replaceGames])].sort();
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

  await db.batch([
    db
      .prepare(
        `INSERT INTO imports (id, player_id, client_token, mode, replace_games_json, source, batch_count, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8) ON CONFLICT (player_id, client_token) DO NOTHING`,
      )
      .bind(importId, principal.playerId, batch.importToken, batch.mode, JSON.stringify(batch.replaceGames), batch.source, batch.batchCount, c.now),
    db
      .prepare(
        `INSERT INTO qsos (player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator, first_import_id, last_import_id, created_at)
         SELECT ?1, json_extract(value, '$.g'), json_extract(value, '$.f'), json_extract(value, '$.s'), json_extract(value, '$.ss'), json_extract(value, '$.w'),
                json_extract(value, '$.t'), json_extract(value, '$.b'), json_extract(value, '$.m'), json_extract(value, '$.l'), ?2, ?2, ?3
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
      .bind(principal.playerId, importId, c.now, payload),
    db
      .prepare(
        'INSERT OR IGNORE INTO import_batches (import_id, batch_index, record_count, accepted, duplicate, rejected, received_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)',
      )
      .bind(importId, batch.batchIndex, batch.records.length, acceptedCount, duplicateCount, rejectedCount, c.now),
    db
      .prepare(
        `UPDATE imports SET records_received = records_received + ?2, records_accepted = records_accepted + ?3, records_duplicate = records_duplicate + ?4,
           records_rejected = records_rejected + ?5, updated_at = ?6,
           affected_games_json = (SELECT json_group_array(value) FROM (SELECT DISTINCT value FROM (SELECT value FROM json_each(affected_games_json) UNION SELECT value FROM json_each(?7)) ORDER BY value))
         WHERE id = ?1`,
      )
      .bind(importId, batch.records.length, acceptedCount, duplicateCount, rejectedCount, c.now, JSON.stringify(affected)),
  ]);

  // Completion: exactly one request wins the transition (nonce-guarded), then replace-deletes run.
  const nonce = randomId();
  const completion = await db.batch([
    db
      .prepare(
        `UPDATE imports SET status = 'completed', completed_at = ?2, completion_nonce = ?3
          WHERE id = ?1 AND status = 'receiving' AND (SELECT COUNT(*) FROM import_batches WHERE import_id = ?1) = batch_count`,
      )
      .bind(importId, c.now, nonce),
    db
      .prepare(
        `DELETE FROM qsos WHERE player_id = ?1 AND last_import_id <> ?2
            AND game_id IN (SELECT value FROM json_each((SELECT replace_games_json FROM imports WHERE id = ?2)))
            AND EXISTS (SELECT 1 FROM imports WHERE id = ?2 AND completion_nonce = ?3 AND mode = 'replace')`,
      )
      .bind(principal.playerId, importId, nonce),
  ]);
  const completedNow = (completion[0]?.meta.changes ?? 0) === 1;
  const removed = completion[1]?.meta.changes ?? 0;
  if (completedNow) {
    await db.batch([
      db.prepare('UPDATE imports SET records_removed = ?2 WHERE id = ?1').bind(importId, removed),
      auditStatement(db, c.now, `player:${principal.playerId}`, 'import.completed', importId, { mode: batch.mode, removed }),
    ]);
  }

  const results: ImportBatchResponse['results'] = [];
  for (const gameId of affected) {
    const game = open.get(gameId);
    if (!game) continue;
    const r = await recomputePlayer(db, game, principal.playerId, c.now);
    results.push({ gameId, score: r.score, consumedQsos: r.consumedQsos, uniqueShots: r.uniqueShots, hits: r.hits, machinesDestroyed: r.machinesDestroyed });
  }

  existing = await loadImport(db, 'id = ?1', importId);
  c.log('info', 'import_batch', {
    batch: batch.batchIndex,
    of: batch.batchCount,
    accepted: acceptedCount,
    duplicate: duplicateCount,
    rejected: rejectedCount,
    removed,
  });
  const res: ImportBatchResponse = {
    import: await toStatus(db, existing!),
    batch: { index: batch.batchIndex, accepted: acceptedCount, duplicate: duplicateCount, rejected: rejectedCount, alreadyReceived: false },
    rejections: rejections.slice(0, 200),
    results,
  };
  return json(res);
}

async function getImport(c: RequestContext, principal: SessionPrincipal): Promise<Response> {
  const id = c.params.id!;
  if (!/^[0-9a-f]{32}$/.test(id)) throw new ApiError('NOT_FOUND', 'Import not found');
  const row = await loadImport(c.env.DB, 'id = ?1 AND player_id = ?2', id, principal.playerId);
  if (!row) throw new ApiError('NOT_FOUND', 'Import not found');
  return json(await toStatus(c.env.DB, row));
}

export function registerImportRoutes(router: Router): void {
  router.post('/imports', postBatch);
  router.get('/imports/:id', async (c) => getImport(c, await requirePrincipal(c, { allowSuspended: true })));
  router.get('/me/imports', async (c) => {
    const p = await requirePrincipal(c, { allowSuspended: true });
    const { results } = await c.env.DB.prepare('SELECT * FROM imports WHERE player_id = ?1 ORDER BY created_at DESC LIMIT 25')
      .bind(p.playerId)
      .all<ImportRow>();
    const imports: ImportStatus[] = [];
    for (const r of results) imports.push(await toStatus(c.env.DB, r));
    return json({ imports });
  });
}
