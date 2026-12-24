/**
 * Game ids (spec 015, ADR-0025). A month's first game is `YYYY-MM`; a game that replaced another
 * part-way through the month adds one letter, `b` (game 2) to `i` (game 9). Plain string order
 * sorts newest first within and across months.
 */
import { addMonths, monthWindow } from '@sdarc/radio-kit/ham';

const GAME_ID = /^(\d{4}-\d{2})([b-i])?$/;
const FIRST_SUFFIX = 'b'.charCodeAt(0);
export const MAX_GAMES_PER_MONTH = 9;

export function parseGameId(id: string): { monthId: string; seq: number } | null {
  const m = GAME_ID.exec(id);
  if (!m || monthWindow(m[1]!) === null) return null;
  return { monthId: m[1]!, seq: m[2] ? m[2].charCodeAt(0) - FIRST_SUFFIX + 2 : 1 };
}

export function isGameId(id: string): boolean {
  return parseGameId(id) !== null;
}

/** The id of game `seq` (2 to 9) of a month. */
export function replacementId(monthId: string, seq: number): string {
  if (monthWindow(monthId) === null) throw new Error(`Invalid month id: ${monthId}`);
  if (!Number.isInteger(seq) || seq < 2 || seq > MAX_GAMES_PER_MONTH) throw new Error(`Replacement number must be 2 to ${MAX_GAMES_PER_MONTH}`);
  return monthId + String.fromCharCode(FIRST_SUFFIX + seq - 2);
}

/** The calendar month a game belongs to, as a half-open UTC window. */
export function gameMonthWindow(id: string): { start: number; end: number } | null {
  const p = parseGameId(id);
  return p ? monthWindow(p.monthId) : null;
}

/** The id of the first game of the month after a game's month (`2026-12b` gives `2027-01`). */
export function nextMonthGameId(id: string): string | null {
  const p = parseGameId(id);
  return p ? addMonths(p.monthId, 1) : null;
}

/** "December 2026", or "December 2026 (game 2)" for a replacement. */
export function gameDisplayName(id: string): string {
  const p = parseGameId(id);
  if (!p) return id;
  const month = new Date(monthWindow(p.monthId)!.start * 1000).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return p.seq === 1 ? month : `${month} (game ${p.seq})`;
}

/**
 * When a game that ended early stopped: its shortened end when it was replaced, else the moment
 * it was finalised before its end (`game finalise --allow-early`).
 */
export function earlyEndAt(g: { endsAt: string; finalisedAt: string | null }): string {
  return g.finalisedAt !== null && Date.parse(g.finalisedAt) < Date.parse(g.endsAt) ? g.finalisedAt : g.endsAt;
}
