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
