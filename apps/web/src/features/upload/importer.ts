/**
 * Browser-side import pipeline (ADR-0003/0011): parse → normalise with the same shared code the
 * server uses → keep QSOs in open games whose mode counts → cap to the earliest `qsoAllowance` per month →
 * send bounded, idempotent batches with retry and resumption. The server re-validates all of it.
 */
import type { AdifError } from '@sdarc/radio-kit/adif';
import { parseAdif, recordToQsoInput } from '@sdarc/radio-kit/adif';
import { newImportToken as kitNewImportToken, sendImport as sendKitImport } from '@sdarc/radio-kit/web';
import type { GameDetail, ImportStatus, PlayerGameState, PlayerIdentity, QsoInput, QsoRejectReason } from '@war-machines/shared';
import { MAX_IMPORT_RECORDS_PER_BATCH, isBandAllowed, isModeAllowed, parseGameId, parseLocator } from '@war-machines/shared';
import { computePlayerResult, earliestPerMonth, prepareQsos } from '@war-machines/game-engine';
import { apiClient, get } from '../../lib/api.js';
import { countingRules } from '../../lib/rules.js';

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface ParsedFile {
  name: string;
  bytes: number;
  records: QsoInput[];
  errors: AdifError[];
  errorCount: number;
  headerText: string;
}

/** Parses in a Web Worker when available, falling back to the main thread. */
export function parseFile(file: File, onProgress?: (records: number, fraction: number) => void): Promise<ParsedFile> {
  if (file.size > MAX_FILE_BYTES)
    return Promise.reject(new Error(`This file is ${(file.size / 1048576).toFixed(1)} MB; the limit is 50 MB. Export only recent QSOs from your logger.`));
  if (!/\.(adi|adif)$/i.test(file.name)) return Promise.reject(new Error('Please choose an ADIF file (.adi or .adif). ADX/XML files are not supported.'));
  return file.arrayBuffer().then(
    (buffer) =>
      new Promise<ParsedFile>((resolve, reject) => {
        const finish = (d: { records: QsoInput[]; errors: AdifError[]; errorCount: number; headerText: string; bytes: number }) =>
          resolve({ name: file.name, bytes: d.bytes, records: d.records, errors: d.errors, errorCount: d.errorCount, headerText: d.headerText });
        if (typeof Worker === 'undefined') {
          try {
            const r = parseAdif(new Uint8Array(buffer));
            finish({
              records: r.records.map((rec) => recordToQsoInput(rec)),
              errors: r.errors,
              errorCount: r.errors.length,
              headerText: r.headerText,
              bytes: r.bytes,
            });
          } catch (e) {
            reject(e);
          }
          return;
        }
        const worker = new Worker(new URL('./parser.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (e: MessageEvent) => {
          const m = e.data as { type: string; records?: number; bytesRead?: number; totalBytes?: number; message?: string };
          if (m.type === 'progress') onProgress?.(m.records ?? 0, (m.bytesRead ?? 0) / Math.max(1, m.totalBytes ?? 1));
          else if (m.type === 'done') {
            worker.terminate();
            finish(e.data);
          } else if (m.type === 'error') {
            worker.terminate();
            reject(new Error(m.message));
          }
        };
        worker.onerror = (e) => {
          worker.terminate();
          reject(new Error(e.message || 'The parser crashed'));
        };
        worker.postMessage({ buffer }, [buffer]);
      }),
  );
}

export interface GamePreview {
  gameId: string;
  name: string;
  allowance: number;
  eligible: number;
  /** Contacts without a valid locator that the month ignores (locatorRequired). */
  ignoredNoLocator: number;
  toSend: number;
  withLocator: number;
  onBoard: number;
  shots: number;
  /**
   * Upload-deadline months: contacts in this file made longer ago than the deadline. They count
   * only if they were already uploaded in time before.
   */
  pastDeadline: number;
  /**
   * Contacts in this game's month made before the game started: it replaced an earlier game part-way
   * through the month (spec 015), so they do not count.
   */
  beforeGameStart: number;
}

export interface ImportPreview {
  totalRecords: number;
  /** Records in an open month whose mode or band that month's rules do not count. */
  wrongModeRecords: number;
  acceptedInOpenGames: number;
  outsideOpenGames: number;
  rejected: Partial<Record<QsoRejectReason, number>>;
  games: GamePreview[];
  records: QsoInput[];
}

/** Local preview using exactly the shared/engine rules; nothing is uploaded yet. */
export function buildPreview(
  parsed: ParsedFile,
  identity: PlayerIdentity,
  openGames: GameDetail[],
  /** Now, in Unix seconds (upload deadlines); a parameter for tests. */
  nowSeconds = Math.floor(Date.now() / 1000),
): ImportPreview {
  const prepared = prepareQsos(parsed.records, identity);
  const rejected: ImportPreview['rejected'] = {};
  for (const r of prepared.rejected) rejected[r.reason] = (rejected[r.reason] ?? 0) + 1;
  // Same rule as the server (spec 015): a contact belongs to the open game whose window holds its time.
  const windows = openGames.map((g) => ({ g, start: Date.parse(g.startsAt) / 1000, end: Date.parse(g.endsAt) / 1000 }));
  const gameOf = new Map(
    prepared.accepted.flatMap((q) => {
      const w = windows.find((x) => x.start <= q.qsoAt && q.qsoAt < x.end);
      return w ? [[q, w.g] as const] : [];
    }),
  );
  const inOpenMonths = prepared.accepted.filter((q) => gameOf.has(q));
  const outside = prepared.accepted.length - inOpenMonths.length;
  // Same rule as the server: only modes the game counts are kept, before the allowance cap.
  const modeOk = inOpenMonths.filter((q) => isModeAllowed(gameOf.get(q)!.rules, q.mode));
  const inOpen = modeOk.filter((q) => isBandAllowed(gameOf.get(q)!.rules, q.band));
  const wrongMode = inOpenMonths.length - modeOk.length;
  const wrongBand = modeOk.length - inOpen.length;
  if (wrongMode) rejected.MODE_NOT_ALLOWED = (rejected.MODE_NOT_ALLOWED ?? 0) + wrongMode;
  if (wrongBand) rejected.BAND_NOT_ALLOWED = (rejected.BAND_NOT_ALLOWED ?? 0) + wrongBand;
  const games: GamePreview[] = [];
  const toSend: QsoInput[] = [];
  for (const { g, start, end } of windows) {
    const mine = inOpen.filter((q) => gameOf.get(q) === g);
    const month = parseGameId(g.id)?.monthId;
    const beforeGameStart = prepared.accepted.filter((q) => q.monthId === month && q.qsoAt < start).length;
    // With locatorRequired, contacts without a valid locator cannot count: cap only the ones that
    // can, and send at most `allowance` of the others (they only feed the "missing locator" counter).
    const needsLocator = g.rules.locatorRequired === true;
    const hasLocator = (q: (typeof mine)[number]) => q.locator !== null && parseLocator(q.locator) !== null;
    // Upload deadline (ADR-0022): only contacts made within the deadline can still count if new, so
    // the earliest of those are sent too; otherwise old contacts would fill the cap. The earliest
    // overall are still sent, so re-sending a log after an organiser correction keeps contacts that
    // were uploaded on time before.
    const freshFrom = g.rules.uploadWithinHours === undefined ? null : nowSeconds - g.rules.uploadWithinHours * 3600;
    const cap = (list: typeof mine) => {
      const earliest = earliestPerMonth(list, g.rules.qsoAllowance);
      if (freshFrom === null) return earliest;
      const fresh = earliestPerMonth(
        list.filter((q) => q.qsoAt >= freshFrom),
        g.rules.qsoAllowance,
      );
      return [...new Set([...earliest, ...fresh])];
    };
    const capped = needsLocator ? [...cap(mine.filter(hasLocator)), ...cap(mine.filter((q) => !hasLocator(q)))] : cap(mine);
    const result = computePlayerResult({ qsos: mine, rules: countingRules(g.rules), fleet: [], window: { start, end } });
    games.push({
      gameId: g.id,
      name: g.name,
      allowance: g.rules.qsoAllowance,
      eligible: result.eligibleQsos,
      ignoredNoLocator: needsLocator ? result.missingLocator : 0,
      toSend: capped.length,
      withLocator: mine.filter((q) => q.locator).length,
      onBoard: result.onBoardContacts,
      shots: result.uniqueShots,
      pastDeadline: freshFrom === null ? 0 : mine.filter((q) => q.qsoAt < freshFrom).length,
      beforeGameStart,
    });
    for (const q of capped) toSend.push(parsed.records[q.sourceIndex]!);
  }
  return {
    totalRecords: parsed.records.length,
    wrongModeRecords: wrongMode + wrongBand,
    acceptedInOpenGames: inOpen.length,
    outsideOpenGames: outside,
    rejected,
    games,
    records: toSend,
  };
}

export interface ImportProgress {
  sent: number;
  total: number;
  batch: number;
  batches: number;
  status: string;
}

export interface ImportOutcome {
  status: ImportStatus;
  results: GameResultSummary[];
  rejections: Partial<Record<QsoRejectReason, number>>;
}

/**
 * A game's result after an upload, read from GET /me/games/:id (the batch responses carry none, D4).
 * In thick fog (spec 017) the results are null: only the contacts used and shots fired are known.
 */
export interface GameResultSummary {
  gameId: string;
  score: number | null;
  consumedQsos: number;
  uniqueShots: number | null;
  hits: number | null;
  machinesDestroyed: number | null;
  /** Contacts that landed on the board: shots fired. */
  onBoardContacts: number;
}

/** The line shown for a game after an upload. */
export function uploadResultText(r: GameResultSummary): string {
  if (r.score === null || r.hits === null || r.machinesDestroyed === null || r.uniqueShots === null)
    return `${r.gameId}: ${r.onBoardContacts} shot${r.onBoardContacts === 1 ? '' : 's'} fired into the fog. Results are revealed when the month is finalised.`;
  return `${r.gameId}: ${r.score} points · ${r.hits} hits · ${r.machinesDestroyed} destroyed · ${r.uniqueShots} squares · ${r.consumedQsos} QSOs used`;
}

/**
 * Sends records in batches through radio-kit's import protocol (spec 011-adopt-radio-kit). Safe to
 * call again with the same `importToken` after a failure: batches the server already has are
 * skipped or acknowledged idempotently. Then reads each affected game's new result.
 */
export async function sendImport(opts: {
  records: QsoInput[];
  importToken: string;
  source?: string;
  knownImportId?: string;
  onProgress?: (p: ImportProgress) => void;
}): Promise<ImportOutcome> {
  const total = opts.records.length;
  const r = await sendKitImport({
    api: apiClient,
    records: opts.records,
    batchSize: MAX_IMPORT_RECORDS_PER_BATCH,
    // Uploads only add to what was sent before (ADR-0024).
    mode: 'merge',
    importToken: opts.importToken,
    ...(opts.source ? { source: opts.source } : {}),
    ...(opts.knownImportId ? { knownImportId: opts.knownImportId } : {}),
    onProgress: ({ sent, total: batches }) =>
      opts.onProgress?.({
        sent: Math.min(sent * MAX_IMPORT_RECORDS_PER_BATCH, total),
        total,
        batch: Math.min(sent + 1, batches),
        batches,
        status: sent < batches ? `Sending batch ${sent + 1} of ${batches}…` : 'Complete',
      }),
  });
  const rejections: ImportOutcome['rejections'] = {};
  for (const x of r.rejections) rejections[x.code as QsoRejectReason] = (rejections[x.code as QsoRejectReason] ?? 0) + 1;
  const results: GameResultSummary[] = [];
  for (const gameId of r.status.affectedScopes) {
    const g = await get<PlayerGameState>(`/me/games/${encodeURIComponent(gameId)}`);
    const { score, consumedQsos, uniqueShots, hits, machinesDestroyed, onBoardContacts } = g.counters;
    results.push({ gameId, score, consumedQsos, uniqueShots, hits, machinesDestroyed, onBoardContacts });
  }
  return { status: r.status, results, rejections };
}

/** A fresh upload token (radio-kit's: `imp-` and 32 hex digits, D6). */
export const newImportToken = kitNewImportToken;
