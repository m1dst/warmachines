# ADR-0028: Fog handicaps for individual players

- **Status:** Accepted
- **Date:** 2026-12-12
- **Features:** [018](../../specs/018-player-fog-handicap/spec.md), [017](../../specs/017-fog-of-war/spec.md)

## Context
A few players find War Machines too easy. They solve the board in very few shots by deduction: hit
a square, see the result at once, walk along the machine. More ammunition limits and daily shot
limits do not touch that skill, because the score has no time element and these players need few
shots anyway. Organisers asked for a way to make the game harder for chosen players while everyone
else plays the month as its rules say. Spec 017 already hides the map and the deployable squares
(fog) and every result (thick fog) for a whole month; the same two strengths fit one player. A
handicap must never change a result (Constitution IV), and must be shown openly so it does not
feel hidden or unfair.

## Decision
- **Stored on the player, not in the month's rules.** `players.fog_handicap` (`'fog'`, `'thick'`
  or NULL) and `players.fog_handicap_set_at` (epoch seconds), migration 0007. A handicap lasts
  from month to month until an organiser removes it. `rules_json`, the rules hash,
  `RULES_VERSION` and `ENGINE_VERSION` are unchanged: no result changes for any input.
- **Effective fog.** `effectiveFog(g, rules, handicap)` in `apps/worker/src/services/fog.ts` is the
  stronger of the month's fog and the player's handicap while the month is not finalised (thick
  beats fog beats none). Every route that answers for the signed-in player uses it: `/me/games/:id`
  (the `game` detail is built with it, so the mask and hash are left out), the rebuild, the data
  export, and `/auth/me` (`principal.fogHandicap`, for the welcome page's board, and
  `fogHandicapSince`, for the banner below).
- **Withheld leaderboard rows.** In a live month a player under a thick fog handicap is not
  ranked: the others are ranked among themselves, so no rank, gap or tie gives the hidden score
  away, and the player's row is sent with every result null, after the ranked rows, sorted by
  callsign (`withheldEntry`, shared with 017's thick fog). The web page lists those rows under
  "In the fog". `StandingsEntry.rank` is `number | null`.
- **Public routes are unchanged.** `/games/:id`, `/games/:id/rules` and the other public routes
  carry no viewer and are cached, so they still send the mask. The plain fog handicap is
  therefore honour-based, as 017's fog already is for anyone willing to look the mask up.
- **A snapshot at finalisation.** The finalise statement copies each player's handicap into
  `game_results.fog_handicap`, in the same statement that freezes the rank. A finalised month
  reports that snapshot (badges on the standings, the public board, the certificate and the
  player's own view), however the handicap changes later. At finalisation the fog lifts for the
  player, once per browser, with a line naming the handicap when the month had no fog of its own.
- **Openly shown.** Every entry carries `handicap`; a badge (a fog symbol and the strength in
  words, never colour alone) sits by the callsign on the leaderboard, the player's own board and
  public board. The certificate says "Played under a (thick) fog handicap" under the placing. A
  banner under the site header tells the handicapped player on every page, so a handicap is not
  mistaken for a foggy month; it can be dismissed per browser and returns when the handicap
  changes.
- **Organiser tools.** `player handicap <CALL> fog|thick|none` (audited as
  `player.handicap_set` / `player.handicap_removed`), `player list --handicapped`, a Handicap line
  in `player show`; deleting a player clears it, suspending keeps it.

## Alternatives
- **Per-player ammunition or daily shot limits.** They limit how many shots a player fires, not
  how much each shot tells them; strong players already need few.
- **Score deductions or multipliers.** Change results, which the constitution forbids, and make
  standings hard to explain.
- **A handicap list inside `rules_json`.** Would change the rules hash and the month's published
  rules each time a player is added, and could not last from month to month.
- **Hiding the mask on public routes too.** They are cached and anonymous, so they would need a
  viewer and lose their caching for every visitor, to protect something the source already
  publishes.
- **Ranking thick-handicapped players and hiding only their numbers.** Their rank and the gaps
  around it would let anyone work out their score.

## Consequences
- A plain fog handicap is honour-based: the masks are public. In team and first come, first
  served months the other players still see the hits a thick-handicapped player makes on the
  shared board, so there the thick handicap is partly honour-based too. The Options and Help
  pages say so.
- Live ranks leave thick-handicapped players out, so a player's live rank can change when a
  handicap is set or removed. Final ranks always include everyone, and a Worker property test
  (50 seeds) checks that a handicap never changes a final rank, score, hit count, destroyed
  count or achievement.
- Rollback: remove every handicap with `player handicap <CALL> none`; the columns can stay, or a
  later migration drops them. Finalised months keep their snapshot column either way.
