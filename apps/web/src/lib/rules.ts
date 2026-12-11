/**
 * The rules the browser receives are `PublicGameRules`: while fog is in force (spec 017) the mask is
 * withheld (`mask: null`). These helpers make the two uses of the full rules explicit.
 */
import type { FogMode, GameDetail, GameRules, PublicGameRules } from '@war-machines/shared';

/**
 * The full rules, for work that needs the real mask (rebuilding a revealed fleet, drawing a revealed
 * board). Those only happen once a month is finalised, when the fog has cleared and the mask is sent.
 */
export function withMask(rules: PublicGameRules): GameRules {
  if (rules.mask === null) throw new Error('The mask is hidden while fog is in force.');
  return rules as GameRules;
}

/**
 * Rules for counting a log in the browser before upload (allowance, locators, squares on the board).
 * Counting never looks at the mask, and runs with no fleet, so a withheld mask is replaced by one
 * that marks every square deployable. The result is never shown as a statement about the mask.
 */
export function countingRules(rules: PublicGameRules): GameRules {
  if (rules.mask !== null) return rules as GameRules;
  const { region } = rules;
  return {
    ...rules,
    mask: { id: 'fog', regionId: region.id, version: 0, cells: '1'.repeat(region.cols * region.rows), method: 'withheld (fog)', generatedAt: '' },
  };
}

/** The Board's `fog` prop for a game: the fog in force and when the results become final (spec 017). */
export function boardFog(g: Pick<GameDetail, 'fog' | 'submissionClosesAt'>): { mode: FogMode; clearsAt: string } | null {
  return g.fog ? { mode: g.fog, clearsAt: g.submissionClosesAt } : null;
}

/** The Board's `fogLift` prop: the month was played in fog that has now cleared (spec 017). */
export function boardFogLift(g: Pick<GameDetail, 'id' | 'fog' | 'rules'>): { mode: FogMode; gameId: string } | null {
  return g.rules.fog && g.fog === null ? { mode: g.rules.fog, gameId: g.id } : null;
}
