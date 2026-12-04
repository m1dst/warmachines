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

/** Short human description of a game's counting modes, e.g. "any mode" or "FT8 and FT4". */
export function describeModes(rules: { modes?: 'all' | readonly string[] | undefined }): string {
  const modes = rules.modes ?? LEGACY_MODES;
  if (modes === 'all') return 'any mode';
  return modes.length <= 1 ? (modes[0] ?? 'no modes') : `${modes.slice(0, -1).join(', ')} and ${modes[modes.length - 1]}`;
}
