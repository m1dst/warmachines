/**
 * Browser-side import pipeline (ADR-0003/0011): parse → normalise with the same shared code the
 * server uses → keep QSOs in open games whose mode counts → cap to the earliest `qsoAllowance` per month →
 * send bounded, idempotent batches with retry and resumption. The server re-validates all of it.
 */
import type { AdifError } from '@sdarc/radio-kit/adif';
import { parseAdif, recordToQsoInput } from '@sdarc/radio-kit/adif';
import type { GameDetail, ImportBatchResponse, ImportMode, ImportStatus, PlayerIdentity, QsoInput, QsoRejectReason } from '@war-machines/shared';
import { MAX_IMPORT_RECORDS_PER_BATCH, isBandAllowed, isModeAllowed, monthWindow, parseLocator } from '@war-machines/shared';
import { computePlayerResult, earliestPerMonth, prepareQsos } from '@war-machines/game-engine';
import { ApiClientError, get, isTransient, post } from '../../lib/api.js';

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
export function buildPreview(parsed: ParsedFile, identity: PlayerIdentity, openGames: GameDetail[]): ImportPreview {
  const prepared = prepareQsos(parsed.records, identity);
  const rejected: ImportPreview['rejected'] = {};
  for (const r of prepared.rejected) rejected[r.reason] = (rejected[r.reason] ?? 0) + 1;
  const byId = new Map(openGames.map((g) => [g.id, g]));
  const inOpenMonths = prepared.accepted.filter((q) => byId.has(q.monthId));
  const outside = prepared.accepted.length - inOpenMonths.length;
  // Same rule as the server: only modes the month counts are kept, before the allowance cap.
  const modeOk = inOpenMonths.filter((q) => isModeAllowed(byId.get(q.monthId)!.rules, q.mode));
  const inOpen = modeOk.filter((q) => isBandAllowed(byId.get(q.monthId)!.rules, q.band));
  const wrongMode = inOpenMonths.length - modeOk.length;
  const wrongBand = modeOk.length - inOpen.length;
  if (wrongMode) rejected.MODE_NOT_ALLOWED = (rejected.MODE_NOT_ALLOWED ?? 0) + wrongMode;
  if (wrongBand) rejected.BAND_NOT_ALLOWED = (rejected.BAND_NOT_ALLOWED ?? 0) + wrongBand;
  const games: GamePreview[] = [];
  const toSend: QsoInput[] = [];
  for (const g of openGames) {
    const mine = inOpen.filter((q) => q.monthId === g.id);
    // With locatorRequired, contacts without a valid locator cannot count: cap only the ones that
    // can, and send at most `allowance` of the others (they only feed the "missing locator" counter).
    const needsLocator = g.rules.locatorRequired === true;
    const hasLocator = (q: (typeof mine)[number]) => q.locator !== null && parseLocator(q.locator) !== null;
    const capped = needsLocator
      ? [
          ...earliestPerMonth(mine.filter(hasLocator), g.rules.qsoAllowance),
          ...earliestPerMonth(
            mine.filter((q) => !hasLocator(q)),
            g.rules.qsoAllowance,
          ),
        ]
      : earliestPerMonth(mine, g.rules.qsoAllowance);
    const window = monthWindow(g.id)!;
    const result = computePlayerResult({ qsos: mine, rules: g.rules, fleet: [], window });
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
  results: ImportBatchResponse['results'];
  rejections: Partial<Record<QsoRejectReason, number>>;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Sends records in batches. Safe to call again with the same `importToken` after a failure:
 * batches the server already has are skipped (GET /imports/:id) or acknowledged idempotently.
 */
export async function sendImport(opts: {
  records: QsoInput[];
  importToken: string;
  mode: ImportMode;
  replaceGames?: string[];
  source?: string;
  knownImportId?: string;
  onProgress?: (p: ImportProgress) => void;
}): Promise<ImportOutcome> {
  const batches: QsoInput[][] = [];
  for (let i = 0; i < opts.records.length; i += MAX_IMPORT_RECORDS_PER_BATCH) batches.push(opts.records.slice(i, i + MAX_IMPORT_RECORDS_PER_BATCH));
  if (batches.length === 0) batches.push([]);
  let done = new Set<number>();
  if (opts.knownImportId) {
    try {
      const st = await get<ImportStatus>(`/imports/${opts.knownImportId}`);
      done = new Set(st.batchesReceived);
    } catch {
      /* start over; the server dedupes */
    }
  }
  const rejections: ImportOutcome['rejections'] = {};
  let last: ImportBatchResponse | null = null;
  let sent = 0;
  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    if (done.has(i)) {
      sent += batch.length;
      continue;
    }
    opts.onProgress?.({ sent, total: opts.records.length, batch: i + 1, batches: batches.length, status: `Sending batch ${i + 1} of ${batches.length}…` });
    for (let attempt = 0; ; attempt++) {
      try {
        last = await post<ImportBatchResponse>('/imports', {
          importToken: opts.importToken,
          batchIndex: i,
          batchCount: batches.length,
          mode: opts.mode,
          ...(opts.mode === 'replace' ? { replaceGames: opts.replaceGames } : {}),
          source: opts.source,
          records: batch,
        });
        break;
      } catch (e) {
        if (!isTransient(e) || attempt >= 3) throw e;
        const wait = e instanceof ApiClientError && e.retryAfter ? Math.min(e.retryAfter, 60) * 1000 : 1000 * 2 ** attempt;
        opts.onProgress?.({
          sent,
          total: opts.records.length,
          batch: i + 1,
          batches: batches.length,
          status: `Connection problem - retrying in ${Math.round(wait / 1000)} s…`,
        });
        await sleep(wait);
      }
    }
    for (const r of last.rejections) rejections[r.reason] = (rejections[r.reason] ?? 0) + 1;
    sent += batch.length;
  }
  opts.onProgress?.({ sent, total: opts.records.length, batch: batches.length, batches: batches.length, status: 'Complete' });
  const status = last ? last.import : await get<ImportStatus>(`/imports/${opts.knownImportId}`);
  return { status, results: last?.results ?? [], rejections };
}

export function newImportToken(): string {
  return crypto.randomUUID();
}
