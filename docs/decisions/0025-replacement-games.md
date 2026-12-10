# ADR-0025: Replacement games

- **Status:** Accepted
- **Date:** 2026-12-10
- **Features:** [015](../../specs/015-replacement-games/spec.md), [006](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md)

## Context
The product owner wanted to end December 2026 part-way through and start a fresh game on the same
board with new machine positions and armour, without a gap until January. Games were calendar
months: the id was `YYYY-MM` (enforced by a CHECK), the current game was `monthIdOf(now)` and
contacts were attributed by month. Ending a month early (`game finalise --allow-early`) was
possible, but nothing could start until the next month.

## Decision
- **One command.** `game replace <GAME_ID> [prepare options]` ends the active game now, finalises it
  and creates a replacement that starts at the same moment and ends with the calendar month. It
  writes one D1 batch (all or nothing). Every statement is guarded on the replaced game's contact
  count and highest contact id read beforehand, and on it not being finalised; if an upload lands in
  between, nothing changes and the organiser runs it again. Typed confirmation; `--dry-run`.
- **Rules.** The replacement starts from the replaced game's rules, changed only by the options
  given, validated exactly as `game prepare` does, and gets a new seed, fleet and commitment.
- **Ids.** A month's first game keeps `YYYY-MM`. Replacements are `YYYY-MM` plus a letter, `b` to
  `i` (game 2 to 9 of the month), shown as "December 2026 (game 2)". Plain string order still sorts
  newest first. `games.replaces_game_id` links a replacement to the game it replaced.
- **Windows decide.** The current game is the unfinalised game whose `[starts_at, ends_at)` holds the
  present; contacts go to the open game whose window holds their time. The engine already scored
  each game against its stored window, so it is unchanged and no engine or rules version changes.
- **Migration 0005** widens the CHECK by rebuilding `games` and every table that references it
  (`machines`, `qsos`, `game_results`, `game_summaries`) with identical columns, keys, indexes and
  rows. D1 always enforces foreign keys: dropping `games` while contacts reference it fails at
  commit even with `defer_foreign_keys`, and renaming it away rewrites the children's references
  to follow it. Building new children that reference `games_new`, dropping the old children and
  then the old `games`, and renaming everything into place is the approach that works.
- **Principle IV.** The replaced game's rules, region, mask, fleet and engine version do not change.
  Its window (`ends_at`, `submission_closes_at`) is shortened to the replacement moment and it is
  finalised, an audited lifecycle action on a game that is not completed. Any contact stored after
  that moment (only possible within the Worker's future-time tolerance) drops out of its results,
  which are recomputed in the same batch, so the game still replays exactly.

## Alternatives
- **Finalise early and wait for next month.** No code change, but no game for up to three weeks.
- **Two commands (finalise, then prepare).** A gap and a half-finished state if the second fails.
- **Ids such as `2026-12-2`.** Reads as 2 December.
- **Surrogate integer ids.** Touches every table, URL and audit subject; far more change.
- **Rebuilding only `games` and `machines`.** Fails in D1 (see above); tried and rejected.

## Consequences
- A month can hold up to nine games; history lists each separately.
- Any future game shape (such as a fixed-length event) needs only new ways to create games, since
  every lookup goes by window.
