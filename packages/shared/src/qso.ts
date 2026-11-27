/**
 * QSO wire format (browser → Worker) and normalisation. The browser and the Worker run
 * exactly this code, so the client preview matches the authoritative server decision.
 */
import { bandFromFrequency, normalizeBand } from './bands.js';
import { baseCallsign, isValidCallsign, normalizeCallsign } from './callsign.js';
import { parseLocator } from './locator.js';
import { compactUtc, parseAdifDateTime } from './time.js';

/** Compact record sent in import batches: raw ADIF strings for the fields we use. */
export interface QsoInput {
  call: string;
  station?: string | undefined;
  operator?: string | undefined;
  date: string;
  time: string;
  mode: string;
  submode?: string | undefined;
  band?: string | undefined;
  freq?: string | undefined;
  grid?: string | undefined;
}

export type LocatorStatus = 'valid' | 'missing' | 'invalid';

export interface NormalizedQso {
  workedCallsign: string;
  stationCallsign: string | null;
  operator: string | null;
  qsoAt: number;
  band: string;
  mode: 'FT8';
  /** Validated full locator (uppercase) or null when missing/invalid. */
  locator: string | null;
  locatorStatus: LocatorStatus;
}

export type QsoRejectReason =
  | 'NOT_FT8'
  | 'INVALID_CALLSIGN'
  | 'INVALID_DATETIME'
  | 'UNSUPPORTED_BAND'
  | 'INVALID_STATION_CALLSIGN'
  | 'STATION_MISMATCH'
  | 'OUTSIDE_OPEN_GAMES'
  | 'MALFORMED_RECORD';

export type NormalizeResult = { ok: true; qso: NormalizedQso } | { ok: false; reason: QsoRejectReason };

export const QSO_FIELD_MAX = 32;

/** FT8 rule (C-6): MODE=FT8, or legacy MODE=MFSK with SUBMODE=FT8. */
export function isFt8(mode: string | undefined, submode: string | undefined): boolean {
  const m = (mode ?? '').trim().toUpperCase();
  const s = (submode ?? '').trim().toUpperCase();
  return m === 'FT8' || (m === 'MFSK' && s === 'FT8');
}

function opt(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t.length ? t : undefined;
}

export function normalizeQso(input: QsoInput): NormalizeResult {
  if (!isFt8(input.mode, input.submode)) return { ok: false, reason: 'NOT_FT8' };
  const worked = normalizeCallsign(input.call ?? '');
  if (!isValidCallsign(worked)) return { ok: false, reason: 'INVALID_CALLSIGN' };
  const qsoAt = parseAdifDateTime(input.date, input.time);
  if (qsoAt === null) return { ok: false, reason: 'INVALID_DATETIME' };
  const band = normalizeBand(input.band) ?? bandFromFrequency(input.freq);
  if (!band) return { ok: false, reason: 'UNSUPPORTED_BAND' };
  const stationRaw = opt(input.station);
  const operatorRaw = opt(input.operator);
  const station = stationRaw ? normalizeCallsign(stationRaw) : null;
  const operator = operatorRaw ? normalizeCallsign(operatorRaw) : null;
  if (station !== null && !isValidCallsign(station)) return { ok: false, reason: 'INVALID_STATION_CALLSIGN' };
  // An unusable OPERATOR is ignored rather than rejecting the QSO (it is optional metadata).
  const operatorOk = operator !== null && isValidCallsign(operator) ? operator : null;
  const gridRaw = opt(input.grid);
  const parsed = gridRaw ? parseLocator(gridRaw) : null;
  const locatorStatus: LocatorStatus = !gridRaw ? 'missing' : parsed ? 'valid' : 'invalid';
  return {
    ok: true,
    qso: {
      workedCallsign: worked,
      stationCallsign: station,
      operator: operatorOk,
      qsoAt,
      band,
      mode: 'FT8',
      locator: parsed ? parsed.full : null,
      locatorStatus,
    },
  };
}

export interface PlayerIdentity {
  /** Player's base callsign. */
  callsign: string;
  /** Approved alias base callsigns. */
  aliases: readonly string[];
}

export type StationSource = 'station_callsign' | 'operator' | 'assumed';

export type StationResolution =
  | { ok: true; source: StationSource; stationBase: string; stationCallsign: string }
  | { ok: false; reason: 'STATION_MISMATCH' };

/**
 * Station identity (C-2): STATION_CALLSIGN, else OPERATOR, else trust-based fallback to the
 * authenticated player. Matching is by base callsign against the player and approved aliases.
 */
export function resolveStation(qso: NormalizedQso, player: PlayerIdentity): StationResolution {
  const allowed = new Set([player.callsign, ...player.aliases]);
  const candidate = qso.stationCallsign ?? qso.operator;
  if (candidate === null) {
    return { ok: true, source: 'assumed', stationBase: player.callsign, stationCallsign: player.callsign };
  }
  const base = baseCallsign(candidate);
  if (base === null || !allowed.has(base)) return { ok: false, reason: 'STATION_MISMATCH' };
  return {
    ok: true,
    source: qso.stationCallsign !== null ? 'station_callsign' : 'operator',
    stationBase: base,
    stationCallsign: candidate,
  };
}

/** Stable QSO identity (C-4): STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE. */
export function qsoFingerprint(qso: NormalizedQso, stationBase: string): string {
  return `${stationBase}|${qso.workedCallsign}|${compactUtc(qso.qsoAt)}|${qso.band}|${qso.mode}`;
}

/** Validates the shape of an untrusted wire record (types and bounded lengths). */
export function isQsoInputShape(value: unknown): value is QsoInput {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const required = ['call', 'date', 'time', 'mode'] as const;
  const optional = ['station', 'operator', 'submode', 'band', 'freq', 'grid'] as const;
  for (const k of required) {
    if (typeof v[k] !== 'string' || (v[k] as string).length > QSO_FIELD_MAX) return false;
  }
  for (const k of optional) {
    if (v[k] !== undefined && v[k] !== null && (typeof v[k] !== 'string' || (v[k] as string).length > QSO_FIELD_MAX)) return false;
  }
  for (const k of Object.keys(v)) {
    if (!(required as readonly string[]).includes(k) && !(optional as readonly string[]).includes(k)) return false;
  }
  return true;
}
