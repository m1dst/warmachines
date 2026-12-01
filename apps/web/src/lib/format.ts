/** Display helpers. All times are shown in UTC, as competition rules are UTC-based. */
export function utc(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const date = d.toISOString().slice(0, 10);
  return withTime ? `${date} ${d.toISOString().slice(11, 16)} UTC` : date;
}

export function monthName(id: string): string {
  const [y, m] = id.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
}

export function pct(n: number, d: number): string {
  return d === 0 ? '0%' : `${Math.round((n / d) * 100)}%`;
}

export const ACHIEVEMENT_LABELS: Record<string, string> = {
  first_destroyed: 'First machine destroyed',
  three_destroyed: 'Three machines destroyed',
  fleet_destroyed: 'Entire fleet destroyed',
};

export const REJECTION_LABELS: Record<string, string> = {
  INVALID_MODE: 'Missing or invalid mode',
  MODE_NOT_ALLOWED: 'Mode does not count this month',
  BAND_NOT_ALLOWED: 'Band does not count this month',
  INVALID_CALLSIGN: 'Invalid worked callsign',
  INVALID_DATETIME: 'Invalid or future date/time',
  UNSUPPORTED_BAND: 'Unsupported band/frequency',
  INVALID_STATION_CALLSIGN: 'Invalid station callsign',
  STATION_MISMATCH: 'Logged by a station not linked to your account',
  OUTSIDE_OPEN_GAMES: 'Outside the open competition month(s)',
  MALFORMED_RECORD: 'Malformed record',
};

/** Longer explanations of the rejection reasons, for tooltips. */
export const REJECTION_INFO: Record<string, string> = {
  INVALID_MODE: 'The record has no MODE, or one that cannot be read. Check the MODE (and SUBMODE) fields in your logger.',
  MODE_NOT_ALLOWED: "This month only counts certain modes. See 'What counts' for the month.",
  BAND_NOT_ALLOWED: "This month only counts certain bands. See 'What counts' for the month.",
  INVALID_CALLSIGN: 'The CALL field (the station you worked) is missing or is not a valid callsign.',
  INVALID_DATETIME: 'QSO_DATE or TIME_ON is missing or is not a valid date and time.',
  UNSUPPORTED_BAND: 'Neither BAND nor FREQ gives an amateur band the game recognises.',
  INVALID_STATION_CALLSIGN: 'STATION_CALLSIGN is filled in but is not a valid callsign.',
  STATION_MISMATCH:
    'Both STATION_CALLSIGN and OPERATOR name someone else. A contact counts when either one is your callsign, or a callsign the organiser has linked to your account. Club or contest logs work if OPERATOR is you.',
  OUTSIDE_OPEN_GAMES: 'Dated outside the month(s) currently accepting uploads.',
  MALFORMED_RECORD: 'The record could not be read as a contact.',
};
