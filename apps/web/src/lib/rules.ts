/**
 * The rules the browser receives are `PublicGameRules`: while fog is in force (spec 017) the mask is
 * withheld (`mask: null`). These helpers make the two uses of the full rules explicit.
 */
import type { FogHandicap, FogMode, GameDetail, GameRules, PublicGameRules } from '@war-machines/shared';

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

/**
 * The Board's `fogLift` prop: the month was played in fog that has now cleared (spec 017), or the
 * player played it under a fog handicap that has cleared at finalisation (spec 018). The lift has the
 * stronger of the two; `handicap` is set only when the month had no fog of its own, so the line can
 * name the handicap. `handicap` is the player's handicap for this month (`PlayerGameState.handicap`).
 */
export function boardFogLift(
  g: Pick<GameDetail, 'id' | 'fog' | 'rules' | 'finalisedAt'>,
  handicap: FogHandicap | null = null,
): { mode: FogMode; gameId: string; handicap: FogHandicap | null } | null {
  if (g.fog !== null) return null;
  // A handicap lifts only at finalisation; a month's own fog lifts whenever the server stops sending it.
  const own = handicap && g.finalisedAt !== null ? handicap : null;
  const mode = strongerFog(g.rules.fog, own);
  if (!mode) return null;
  return { mode, gameId: g.id, handicap: g.rules.fog ? null : own };
}

/** Thick beats fog beats none (spec 018). */
export function strongerFog(a: FogMode | null | undefined, b: FogMode | null | undefined): FogMode | null {
  if (a === 'thick' || b === 'thick') return 'thick';
  return a ?? b ?? null;
}

/**
 * A board drawn from the public game for a signed-in player with a fog handicap (spec 018): the
 * welcome page's battlefield. The handicap is in force until the month is final; while it is, the
 * board gets the stronger fog and no mask, as the player's own board does.
 */
export function handicapView(
  g: Pick<GameDetail, 'fog' | 'rules' | 'state' | 'submissionClosesAt'>,
  handicap: FogHandicap | null | undefined,
): { rules: PublicGameRules; fog: { mode: FogMode; clearsAt: string } | null; handicap: FogHandicap | null } {
  if (!handicap || g.state === 'completed') return { rules: g.rules, fog: boardFog(g), handicap: null };
  return { rules: { ...g.rules, mask: null }, fog: { mode: strongerFog(g.fog, handicap)!, clearsAt: g.submissionClosesAt }, handicap };
}
