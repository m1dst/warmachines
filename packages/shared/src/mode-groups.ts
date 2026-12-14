/**
 * Mode groups (spec 019, ADR-0029): a month can count the phone or digital group instead of naming
 * every mode. A group is expanded into its members when the rules are written, so `rules.modes`
 * keeps its meaning (the exact modes that count) and a later radio-kit cannot change a month that
 * already exists. `rules.modeChoice` keeps what the organiser chose, for wording only.
 *
 * Only `expandModeChoice` reads radio-kit's grouping. Nothing that reads a stored month may call it.
 */
import { modeGroupMembers } from '@sdarc/radio-kit/ham';
import { describeModes } from './qso.js';

/** The groups an organiser can choose. CW is a mode, not a group; "other" is never offered. */
export const MODE_GROUP_TOKENS = ['phone', 'digital'] as const;
export type ModeGroupToken = (typeof MODE_GROUP_TOKENS)[number];

/** Words that look like groups but name none on offer: read as modes, they would count nothing. */
const RESERVED = new Set(['other', 'picture']);

const MODE = /^[A-Z0-9][A-Z0-9-]{0,19}$/;

/** An organiser's mode list that cannot be used; the message says why. */
export class ModeChoiceError extends Error {
  override name = 'ModeChoiceError';
}

export function isModeGroupToken(x: string): x is ModeGroupToken {
  return (MODE_GROUP_TOKENS as readonly string[]).includes(x);
}

/**
 * Reads the admin syntax: `all`, or a comma-separated list of `phone`, `digital` (any case), `cw`
 * (the mode CW) and modes. Returns "all" or the choice: group tokens in lower case, modes in upper
 * case, in the order given, without repeats. Throws ModeChoiceError on a refusal.
 */
export function parseModeChoice(input: string): 'all' | string[] {
  const entries = input
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean);
  if (!entries.length) throw new ModeChoiceError('Missing modes: "all", or a list of groups and modes such as phone,FT8.');
  const lower = entries.map((e) => e.toLowerCase());
  if (lower.includes('all')) {
    if (entries.length === 1) return 'all';
    throw new ModeChoiceError('"all" cannot be combined with groups or modes; use "all" on its own.');
  }
  const out: string[] = [];
  for (const [i, e] of entries.entries()) {
    const l = lower[i]!;
    if (RESERVED.has(l))
      throw new ModeChoiceError(`Unknown group "${l}"; the groups are phone and digital (CW is a mode). Name other modes one by one, e.g. SSTV.`);
    const v = isModeGroupToken(l) ? l : e.toUpperCase();
    if (!isModeGroupToken(v) && !MODE.test(v))
      throw new ModeChoiceError(`Invalid mode "${e}"; use groups (phone, digital) or ADIF modes such as FT8, SSB, CW.`);
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * Turns a choice into the rules fields. With a group: `modeChoice` is the choice without named modes
 * a chosen group already covers, and `modes` is the groups' members plus the remaining named modes,
 * sorted and without repeats. Without a group: `{ modes }` is the list as given, exactly as before
 * groups existed, and there is no `modeChoice`.
 */
export function expandModeChoice(choice: readonly string[]): { modes: string[]; modeChoice?: string[] } {
  const groups = choice.filter(isModeGroupToken);
  if (!groups.length) return { modes: [...choice] };
  const covered = new Set(groups.flatMap((g) => modeGroupMembers(g)));
  const modeChoice = choice.filter((c) => isModeGroupToken(c) || !covered.has(c));
  const modes = [...new Set([...covered, ...modeChoice.filter((c) => !isModeGroupToken(c))])].sort();
  return { modes, modeChoice };
}

/**
 * A month's modes as a line of its own: "Any mode", "FT8 and FT4 only", "Phone and FT8 only". Months
 * without a group read as they always have.
 */
export function modesLabel(rules: { modes?: 'all' | readonly string[] | undefined; modeChoice?: readonly string[] | undefined }): string {
  if (rules.modes === 'all') return 'Any mode';
  const text = `${describeModes(rules)} only`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const COVERAGE: Record<ModeGroupToken, string> = {
  phone: 'SSB, AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17)',
  digital: 'data modes such as FT8, FT4, JS8, RTTY, PSK31 and Olivia',
};

/** What a group covers, in a few words, for the rules panel and the options page. */
export function groupCoverage(token: ModeGroupToken): string {
  return COVERAGE[token];
}
