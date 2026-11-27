/**
 * Recent on-air activity per board square from PSKReporter (ADR-0015). Fetched only when a player
 * opens a square, shared by everyone through a 15-minute D1 cache, and served stale for up to an
 * hour if PSKReporter is unreachable. Only the square (and, if the club set one, a contact address
 * PSKReporter asks automated users for) is sent upstream; nothing about players.
 */
import { bandFromFrequency, isoUtc, type SquareActivity } from '@war-machines/shared';

export const ACTIVITY_FRESH_SECONDS = 15 * 60;
export const ACTIVITY_STALE_SECONDS = 60 * 60;
export const ACTIVITY_WINDOW_SECONDS = 60 * 60;
const RECENT_LIMIT = 6;
const UPSTREAM_TIMEOUT_MS = 8000;
const UPSTREAM_MAX_BYTES = 3_000_000;
/** After PSKReporter says to slow down (429/503), make no calls for at least this long. */
export const ACTIVITY_COOLDOWN_SECONDS = 10 * 60;
const ACTIVITY_COOLDOWN_MAX_SECONDS = 6 * 60 * 60;
/** Cache row holding the shared back-off (not a real locator, so it never collides with a square). */
const COOLDOWN_KEY = '----';

type Summary = Pick<SquareActivity, 'stations' | 'recent'>;

/**
 * Stations transmitting from `square` (their locator starts with it) in a PSKReporter XML
 * response: how many distinct callsigns, and the most recently heard few with band and mode.
 */
export function summarisePskReporterXml(xml: string, square: string): Summary {
  const latest = new Map<string, { at: number; frequency: string; mode: string }>();
  const report = /<receptionReport\b([^>]*?)\/?>/g;
  const attr = /(\w+)="([^"]*)"/g;
  for (let m = report.exec(xml); m; m = report.exec(xml)) {
    const a: Record<string, string> = {};
    attr.lastIndex = 0;
    for (let p = attr.exec(m[1]!); p; p = attr.exec(m[1]!)) a[p[1]!] = p[2]!;
    const call = (a.senderCallsign ?? '').toUpperCase();
    if (!call || !(a.senderLocator ?? '').toUpperCase().startsWith(square)) continue;
    if (!/^[A-Z0-9/]{3,20}$/.test(call)) continue;
    const at = Number(a.flowStartSeconds);
    if (!Number.isFinite(at)) continue;
    const prev = latest.get(call);
    if (!prev || at > prev.at) latest.set(call, { at, frequency: a.frequency ?? '', mode: (a.mode ?? '').toUpperCase().slice(0, 12) });
  }
  const recent = [...latest.entries()]
    .sort((x, y) => y[1].at - x[1].at || (x[0] < y[0] ? -1 : 1))
    .slice(0, RECENT_LIMIT)
    .map(([callsign, v]) => {
      const hz = Number(v.frequency);
      return {
        callsign,
        band: Number.isFinite(hz) && hz > 0 ? bandFromFrequency((hz / 1e6).toFixed(6)) : null,
        mode: v.mode || null,
        lastHeard: isoUtc(Math.floor(v.at)),
      };
    });
  return { stations: latest.size, recent };
}

export function pskReporterQueryUrl(square: string, contact: string | null): string {
  const q = new URLSearchParams({
    callsign: square,
    modify: 'grid',
    flowStartSeconds: String(-ACTIVITY_WINDOW_SECONDS),
    rronly: '1',
    rptlimit: '500',
  });
  if (contact) q.set('appcontact', contact);
  return `https://retrieve.pskreporter.info/query?${q.toString()}`;
}

/** A failure whose message is safe to show (never contains the query URL or contact address). */
class UpstreamError extends Error {
  constructor(
    message: string,
    /** Seconds to wait before calling again, when PSKReporter asked us to slow down. */
    readonly backOffSeconds?: number,
  ) {
    super(message);
  }
}

/** Short, non-sensitive category of why activity could not be fetched or cached. */
export function failureReason(e: unknown, stage: 'fetch' | 'cache'): string {
  if (stage === 'cache') return 'could not update the activity cache';
  if (e instanceof UpstreamError) return e.message;
  if (e instanceof Error && e.name === 'AbortError') return 'PSKReporter did not answer within 8 seconds';
  return 'could not connect to PSKReporter';
}

async function fetchSummary(square: string, contact: string | null): Promise<Summary> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(pskReporterQueryUrl(square, contact), {
      signal: ctrl.signal,
      headers: { 'User-Agent': 'War-Machines (amateur radio club competition)', Accept: 'application/xml' },
    });
    if (res.status === 429 || res.status === 503) {
      const retryAfter = Number(res.headers.get('Retry-After'));
      const wait = Math.min(ACTIVITY_COOLDOWN_MAX_SECONDS, Math.max(ACTIVITY_COOLDOWN_SECONDS, Number.isFinite(retryAfter) ? retryAfter : 0));
      throw new UpstreamError(`PSKReporter returned HTTP ${res.status}`, wait);
    }
    if (!res.ok) throw new UpstreamError(`PSKReporter returned HTTP ${res.status}`);
    const xml = await res.text();
    if (xml.length > UPSTREAM_MAX_BYTES) throw new UpstreamError('PSKReporter response too large');
    return summarisePskReporterXml(xml, square);
  } finally {
    clearTimeout(timer);
  }
}

/** Activity for a square, from the shared cache when fresh, else from PSKReporter. */
export async function getSquareActivity(
  db: D1Database,
  square: string,
  now: number,
  contact: string | null,
  log?: (msg: string) => void,
): Promise<SquareActivity> {
  const { results } = await db
    .prepare('SELECT square, fetched_at, summary_json FROM activity_cache WHERE square IN (?1, ?2)')
    .bind(square, COOLDOWN_KEY)
    .all<{ square: string; fetched_at: number; summary_json: string }>();
  const row = results.find((r) => r.square === square) ?? null;
  // Shared back-off: fetched_at holds the time until which PSKReporter must not be called.
  const cooldownUntil = results.find((r) => r.square === COOLDOWN_KEY)?.fetched_at ?? 0;
  const fromRow = (r: { fetched_at: number; summary_json: string }, stale: boolean): SquareActivity => ({
    square,
    available: true,
    stale,
    fetchedAt: isoUtc(r.fetched_at),
    windowMinutes: ACTIVITY_WINDOW_SECONDS / 60,
    source: 'PSKReporter',
    ...(JSON.parse(r.summary_json) as Summary),
  });
  if (row && now - row.fetched_at < ACTIVITY_FRESH_SECONDS) return fromRow(row, false);
  const unavailable = (reason: string): SquareActivity => ({
    square,
    available: false,
    reason,
    stale: false,
    fetchedAt: null,
    windowMinutes: ACTIVITY_WINDOW_SECONDS / 60,
    source: 'PSKReporter',
    stations: 0,
    recent: [],
  });
  if (cooldownUntil > now) {
    if (row && now - row.fetched_at < ACTIVITY_STALE_SECONDS) return fromRow(row, true);
    return unavailable(`PSKReporter asked us to slow down; trying again after ${isoUtc(cooldownUntil).slice(11, 16)} UTC`);
  }
  let stage: 'fetch' | 'cache' = 'fetch';
  try {
    const summary = await fetchSummary(square, contact);
    stage = 'cache';
    await db
      .prepare(
        'INSERT INTO activity_cache (square, fetched_at, summary_json) VALUES (?1, ?2, ?3) ON CONFLICT (square) DO UPDATE SET fetched_at = excluded.fetched_at, summary_json = excluded.summary_json',
      )
      .bind(square, now, JSON.stringify(summary))
      .run();
    return { square, available: true, stale: false, fetchedAt: isoUtc(now), windowMinutes: ACTIVITY_WINDOW_SECONDS / 60, source: 'PSKReporter', ...summary };
  } catch (e) {
    const reason = failureReason(e, stage);
    log?.(`Activity unavailable for ${square} (${reason}): ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
    if (e instanceof UpstreamError && e.backOffSeconds) {
      await db
        .prepare(
          'INSERT INTO activity_cache (square, fetched_at, summary_json) VALUES (?1, ?2, ?3) ON CONFLICT (square) DO UPDATE SET fetched_at = excluded.fetched_at, summary_json = excluded.summary_json',
        )
        .bind(COOLDOWN_KEY, now + e.backOffSeconds, JSON.stringify({ reason }))
        .run()
        .catch(() => undefined);
    }
    if (row && now - row.fetched_at < ACTIVITY_STALE_SECONDS) return fromRow(row, true);
    return unavailable(reason);
  }
}
