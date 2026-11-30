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
  /** Normalised mode (see normalizeMode), e.g. FT8, FT4, SSB, CW. */
  mode: string;
  /** Validated full locator (uppercase) or null when missing/invalid. */
  locator: string | null;
  locatorStatus: LocatorStatus;
}

export type QsoRejectReason =
  | 'INVALID_MODE'
  | 'MODE_NOT_ALLOWED'
  | 'BAND_NOT_ALLOWED'
  | 'INVALID_CALLSIGN'
  | 'INVALID_DATETIME'
  | 'UNSUPPORTED_BAND'
  | 'INVALID_STATION_CALLSIGN'
  | 'STATION_MISMATCH'
  | 'OUTSIDE_OPEN_GAMES'
  | 'MALFORMED_RECORD';

export type NormalizeResult = { ok: true; qso: NormalizedQso } | { ok: false; reason: QsoRejectReason };

export const QSO_FIELD_MAX = 32;

/**
 * Normalised mode (C-6, revised): the upper-cased ADIF MODE, except that MFSK with a SUBMODE is
 * identified by its submode (so legacy MFSK/FT8 is FT8 and MFSK/FT4 is FT4, as loggers mean it).
 * Returns null for an empty or malformed mode.
 */
export function normalizeMode(mode: string | undefined, submode: string | undefined): string | null {
  const m = (mode ?? '').trim().toUpperCase();
  const s = (submode ?? '').trim().toUpperCase();
  const out = m === 'MFSK' && s ? s : m;
  return /^[A-Z0-9][A-Z0-9-]{0,19}$/.test(out) ? out : null;
}

/** FT8 as defined before modes became configurable: MODE=FT8, or MODE=MFSK with SUBMODE=FT8. */
export function isFt8(mode: string | undefined, submode: string | undefined): boolean {
  return normalizeMode(mode, submode) === 'FT8';
}

/** Modes that count when a rules snapshot has no `modes` field (games created before 2026-11-27). */
export const LEGACY_MODES: readonly string[] = ['FT8'];

/** Whether a normalised mode counts under a game's rules. */
export function isModeAllowed(rules: { modes?: 'all' | readonly string[] | undefined }, mode: string): boolean {
  const modes = rules.modes ?? LEGACY_MODES;
  return modes === 'all' || modes.includes(mode);
}

/** Whether a band counts under a game's rules (absent or "all": every band). */
export function isBandAllowed(rules: { bands?: 'all' | readonly string[] | undefined }, band: string): boolean {
  return rules.bands === undefined || rules.bands === 'all' || rules.bands.includes(band);
}

/** Short human description of a game's counting bands, e.g. "all bands" or "20m and 40m". */
export function describeBands(rules: { bands?: 'all' | readonly string[] | undefined }): string {
  const b = rules.bands;
  if (b === undefined || b === 'all') return 'all bands';
  return b.length <= 1 ? (b[0] ?? 'no bands') : `${b.slice(0, -1).join(', ')} and ${b[b.length - 1]}`;
}

/** Short human description of a game's counting modes, e.g. "any mode" or "FT8 and FT4". */
export function describeModes(rules: { modes?: 'all' | readonly string[] | undefined }): string {
  const modes = rules.modes ?? LEGACY_MODES;
  if (modes === 'all') return 'any mode';
  return modes.length <= 1 ? (modes[0] ?? 'no modes') : `${modes.slice(0, -1).join(', ')} and ${modes[modes.length - 1]}`;
}

function opt(v: string | undefined): string | undefined {
  if (v === undefined) return undefined;
  const t = v.trim();
  return t.length ? t : undefined;
}

export function normalizeQso(input: QsoInput): NormalizeResult {
  const mode = normalizeMode(input.mode, input.submode);
  if (mode === null) return { ok: false, reason: 'INVALID_MODE' };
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
      mode,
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

export type StationResolution = { ok: true; source: StationSource; stationBase: string; stationCallsign: string } | { ok: false; reason: 'STATION_MISMATCH' };

/**
 * Station identity (C-2, ADR-0018): STATION_CALLSIGN, else OPERATOR, else trust-based fallback to
 * the authenticated player. Matching is by base callsign against the player and approved aliases.
 * When STATION_CALLSIGN names another station (a club or contest call such as M1T) but OPERATOR is
 * the player, the QSO is credited to the player as operator.
 */
export function resolveStation(qso: NormalizedQso, player: PlayerIdentity): StationResolution {
  const allowed = new Set([player.callsign, ...player.aliases]);
  if (qso.stationCallsign === null && qso.operator === null) {
    return { ok: true, source: 'assumed', stationBase: player.callsign, stationCallsign: player.callsign };
  }
  const match = (call: string | null) => {
    if (call === null) return null;
    const base = baseCallsign(call);
    return base !== null && allowed.has(base) ? { base, call } : null;
  };
  const station = match(qso.stationCallsign);
  if (station) return { ok: true, source: 'station_callsign', stationBase: station.base, stationCallsign: station.call };
  const operator = match(qso.operator);
  if (operator) return { ok: true, source: 'operator', stationBase: operator.base, stationCallsign: operator.call };
  return { ok: false, reason: 'STATION_MISMATCH' };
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
