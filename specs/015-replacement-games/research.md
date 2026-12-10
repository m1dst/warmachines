# Research: Replacement games

Phase 0 of [plan.md](plan.md). Each item records the decision, why, and what else was considered.

## R1. Identifier of a replacement game

- **Decision**: A month's first game keeps its id `YYYY-MM`. Replacements get a lowercase letter suffix: `2026-12b` is game 2 of December 2026, `2026-12c` game 3, up to `i` (game 9). Display name: "December 2026 (game 2)". Shared helpers `isGameId`, `parseGameId(id) -> { monthId, seq }` and `replacementId(monthId, seq)` live in `packages/shared`; `isMonthId` keeps its meaning.
- **Rationale**: Existing ids, links (`?game=2026-12`), audit subjects and history stay valid (FR-1509). Plain string order still sorts newest first within and across months (`2027-01` > `2026-12b` > `2026-12`), so `ORDER BY id DESC` keeps working. A letter avoids `2026-12-2`, which reads like 2 December.
- **Alternatives**: `2026-12-2` (date confusion); `2026-12.2` (dot is awkward in some URL handling and still looks like a version); a surrogate integer id (touches every table and URL; far larger change).

## R2. Changing the `games.id` CHECK constraint in D1

- **Decision**: Migration `0005_replacement_games.sql` rebuilds `games` (new CHECK allowing `YYYY-MM` or `YYYY-MM[b-i]`, plus new column `replaces_game_id`) **and every table that references it**: `machines`, `qsos`, `game_results`, `game_summaries`. Each `*_new` table references `games_new`; rows are copied in rowid order (keeping `qsos.id`); the old children are dropped first, then the old `games`; renaming `games_new` to `games` rewrites the new children's references back to `games`. Indexes are recreated.
- **Rationale (verified in Miniflare D1 during implementation)**: SQLite cannot alter a CHECK in place and D1 always enforces foreign keys. Two cheaper approaches failed:
  - rebuilding only `games` (and `machines`) under `PRAGMA defer_foreign_keys`: dropping `games` while `qsos` rows reference it leaves a deferred violation that renaming the new table into place does not clear, so the commit fails;
  - renaming the old table away first (`legacy_alter_table = ON`): with foreign keys on, SQLite still rewrites the children's references to follow the renamed table, so dropping it orphans them again.
  Rebuilding the children costs one write per stored contact and result (a few thousand per month of play), far inside the Free plan's daily write limit.
- **Verification**: `apps/worker/test/migration-0005.test.ts` applies 0001 to 0004 to an empty second database, seeds every table, applies 0005 and asserts every table's rows are unchanged, no `_new` table is left, indexes exist, `PRAGMA foreign_key_check` is empty, `2026-12b` is accepted, `2026-12j` / `2026-13x` refused, `replaces_game_id` must name a real game and is unique, and the machines cascade still works. Run `npm run backup` before applying it remotely (runbook).
- **Rollback**: forward-only (constitution). Restore the pre-migration backup, or leave the schema in place (without a replacement, games and results are exactly as before).
- **Alternatives**: the two failed approaches above; encoding replacements inside the existing `YYYY-MM` pattern such as month `13` (meaningless ids, breaks month helpers).

## R3. Making the replacement atomic and race-safe

- **Decision**: `game replace` builds everything first, then writes one D1 batch (the admin `exec` is all or nothing), with every statement guarded on the state it computed from:
  - set the old game's `ends_at` and `submission_closes_at` to `now`;
  - upsert the old game's recomputed results for the shortened window (normally identical; differs only if a contact up to the Worker's future tolerance was stored after `now`);
  - final ranks, `finalised_at`, `fleet_revealed`, the month-in-numbers summary and clearing of shot records, exactly as `finaliseGame` does today;
  - insert the new game row (with `replaces_game_id`) and its machines;
  - audit `game.replace` (old id, new id, moment, new rules hash, fleet commitment) plus `game.finalise` and `game.create`.
  The guard is the same one the results service uses: `(SELECT COUNT(*), MAX(id) FROM qsos WHERE game_id = old)` still equals what was read, and the old game is still not finalised. If an upload lands in between, the guard fails, nothing changes, and the command says to run it again.
- **Rationale**: Meets FR-1503 (no half state, never two active games) without a lock table. The old game stops accepting imports the moment its `submission_closes_at` passes, so a retry nearly always succeeds.
- **Alternatives**: run `finalise --allow-early` then `prepare` as two commands (a gap and a half state on failure); have the Worker perform the replacement (organiser actions are CLI only, and the work exceeds the Worker CPU budget in large months).

## R4. Finding the current and open games in the Worker

- **Decision**: New service functions in `apps/worker/src/services/games.ts`:
  - `currentGame(db, now)`: the unfinalised game with `starts_at <= now < ends_at`, newest `starts_at` first; if none, `ensureGame(monthIdOf(now))` as today (the cron and first visit still create the month's first game).
  - `openGamesAt(db, now)`: unfinalised games with `starts_at <= now < submission_closes_at` (at most 3: previous month in grace, an early-closed game is excluded because its window is closed, current game).
  - `gameForQso(open, qsoAt)`: the open game whose `[starts_at, ends_at)` contains the contact.
  `ensureGame` must never create a month's first game once that month has any game (it already returns the existing row by id, which stays true).
  Callers change from `monthIdOf(now)` / `q.monthId` to these: `routes/games.ts` (current game, `/config` `openGames` and `currentGameId`), `routes/me.ts` (default game), `routes/imports.ts` (attribution and the `g` payload field), `scheduled.ts` (unchanged finalise query already works by `submission_closes_at`).
- **Rationale**: Windows, not ids, decide everything, which is what the engine already does (`window: { start: starts_at, end: ends_at }`). Each lookup is one indexed-by-PK-size query on a table of at most 120 rows, within the Free plan budget.
- **Alternatives**: derive the current game id from the month plus "highest suffix" (breaks if a replacement is scheduled for the future later; duplicated logic in web and Worker).

## R5. Website changes

- **Decision**: The importer (`apps/web/src/features/upload/importer.ts`) buckets contacts by the open games' `startsAt`/`endsAt` from `/config` instead of `monthWindow(g.id)` and `q.monthId === g.id`, and reports a new count "before this game started" (FR-1511). `/config` gains `previousGameId` so `pages/Game.tsx` stops computing `addMonths(currentGameId, -1)`. `GameSummary` gains `replacesGameId`, `replacedByGameId` and `endedEarly` (boolean), which the board, leaderboard and history use for the notes in FR-1510. `gameName` handles suffixed ids.
- **Rationale**: Keeps the browser free of month arithmetic on game ids, so future game shapes need no client change.

## R6. Engine and determinism

- **Decision**: No engine change and no `ENGINE_VERSION` or `RULES_VERSION` bump. `prepareQsos` keeps its `monthId` (used only for the client's per-month payload cap, which stays correct because a replacement never spans months). Scoring already filters by the game window.
- **Rationale**: Principle III and FR-1509: months without a replacement replay byte-identically. Verified by running `game verify --all` against a restored production backup before release.

## R7. Constitution and decision record

- **Decision**: ADR-0025 "Replacement games" records R1 to R4. Shortening a live game's window at replacement is a lifecycle action on a game that is not completed; Principle IV freezes rules, region, mask, fleet and engine version, none of which change, so no constitution amendment is needed. The ADR states this explicitly.

## R8. First use (December 2026)

- **Decision**: After deployment: `npm run backup`, then `npm run admin -- --env remote game replace 2026-12 --hit-mode individual --armour 2 --dry-run`, then the same without `--dry-run`. Region and fleet preset are inherited from 2026-12 (`central-europe-v1`, standard 14-square fleet). 2026-12 runs in **shared** ("first come, first served") hit mode, which the product owner does not want for the replacement and which cannot be combined with armour, so `--hit-mode individual` is required (found when rehearsing on a restored production backup). Armour 2 with the 14-square fleet needs 28 hits for a full sweep against a 250-contact allowance.
- **Rehearsal (2026-12-10)**: on a local restore of that day's production backup with migration 0005 applied, `game verify --all` matched production's (2026-11: 10 players, 2026-12: 2 players, all verified); the replacement above finalised 2026-12 with 2 ranked players and all 93 contacts kept, created `2026-12b` to 2027-01-01, and `game verify --all` passed for all three games.
