/**
 * War Machines' own rules for which contacts count in a game: the mode and band rules of a game's
 * rules snapshot and how they are described. The QSO wire format and its normalisation (the same
 * code in the browser and the Worker) come from radio-kit (`@sdarc/radio-kit/ham`), re-exported by
 * this package's index (spec 011-adopt-radio-kit).
 */
import { normalizeMode } from '@sdarc/radio-kit/ham';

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

/** How a mode group token reads in a sentence (spec 019). Normalised modes are upper case, so never clash. */
const GROUP_WORDS: Readonly<Record<string, string>> = { phone: 'phone', digital: 'digital modes' };

/**
 * Short human description of a game's counting modes, e.g. "any mode", "FT8 and FT4" or "phone and
 * FT8". Reads the organiser's choice when the month counts a mode group (spec 019), so a group is
 * one word rather than its members. Also takes a rules change's list, which may hold group tokens.
 */
export function describeModes(rules: { modes?: 'all' | readonly string[] | undefined; modeChoice?: readonly string[] | undefined }): string {
  const modes = rules.modeChoice ?? rules.modes ?? LEGACY_MODES;
  if (modes === 'all') return 'any mode';
  const words = modes.map((m) => GROUP_WORDS[m] ?? m);
  return words.length <= 1 ? (words[0] ?? 'no modes') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}
