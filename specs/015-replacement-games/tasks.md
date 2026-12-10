---

description: "Tasks for 015 Replacement games"
---

# Tasks: Replacement games

**Input**: Design documents from `specs/015-replacement-games/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: Included. Constitution Principle VII requires failing tests before implementation and verified acceptance (unit, Workers + D1 integration, e2e).

**Organization**: Grouped by user story. US1 and US2 are both P1; US1 (the organiser command) is the MVP that unblocks the December 2026 replacement.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1, US2, US3 from spec.md

## Path Conventions

Monorepo: `packages/shared`, `packages/game-engine`, `apps/worker` (tests in `apps/worker/test/`), `apps/web`, `scripts` (tests in `scripts/test/`), e2e in `tests/e2e/`, migrations in `migrations/`.

---

## Phase 1: Setup

**Purpose**: Record the decision and baseline before changing anything.

- [X] T001 Write ADR-0025 "Replacement games" in docs/decisions/0025-replacement-games.md covering research R1 (id `YYYY-MM` + letter `b`-`i`), R2 (games + machines rebuild under `PRAGMA defer_foreign_keys`), R3 (one guarded batch), R4 (window-based lookup) and the Principle IV note (window shortened, rules/fleet unchanged); add it to docs/decisions/README.md
- [X] T002 [P] Capture a replay baseline: run `npm run admin -- game verify --all` against a local restore of the latest backup (`npm run restore`) and save the output to the scratchpad for comparison in T036 (FR-1509, SC-003)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Game id helpers, schema migration, shared API types and window-based game lookup. Every story depends on these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests first

- [X] T003 [P] Failing unit tests in packages/shared/test/game-id.test.ts: `isGameId` accepts `2026-12`, `2026-12b` ... `2026-12i`, refuses `2026-12j`, `2026-13`, `2026-12B`, `2026-12-2`; `parseGameId('2026-12c')` gives `{ monthId: '2026-12', seq: 3 }`; `replacementId('2026-12', 2)` gives `2026-12b` and throws for seq < 2 or > 9; `gameDisplayName('2026-12')` is "December 2026" and `gameDisplayName('2026-12b')` is "December 2026 (game 2)"; ids sort newest first with plain string order (`2027-01` > `2026-12b` > `2026-12`)
- [X] T004 [P] Failing Workers integration test apps/worker/test/migration-0005.test.ts: seed games, machines, qsos, game_results and game_summaries with migrations 0001-0004 only, apply 0005, then assert row counts and full row contents of every table are unchanged, `PRAGMA foreign_key_check` returns no rows, `replaces_game_id` exists and is null on existing games, inserting game `2026-12b` succeeds, `2026-12j` and `2026-13x` fail the CHECK, and deleting a game still cascades to its machines (research R2)
- [X] T005 [P] Failing Workers integration tests in apps/worker/test/replacement.test.ts for the service layer: with games `2026-12` (ends_at shortened to T, finalised) and `2026-12b` (starts T, ends month end), `currentGame(now)` returns `2026-12b` for now >= T; `openGamesAt(now)` excludes the finalised game; `gameForQso` maps a contact at T to `2026-12b` and at T-1 to none; with no replacement, results equal those from `monthIdOf(now)` (FR-1506, FR-1507)

### Implementation

- [X] T006 [P] Implement `isGameId`, `parseGameId`, `replacementId`, `gameDisplayName` in packages/shared/src/game-id.ts and export them from packages/shared/src/index.ts (make T003 pass)
- [X] T007 Write migrations/0005_replacement_games.sql with a header rollback note (forward-only; restore the pre-migration backup): rebuild `games` (CHECK `(id GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]' OR id GLOB '[0-9][0-9][0-9][0-9]-[01][0-9][b-i]')`, new `replaces_game_id TEXT REFERENCES games (id)`, unique partial index `WHERE replaces_game_id IS NOT NULL`) and every referencing table (`machines`, `qsos`, `game_results`, `game_summaries`) per research R2: new tables reference `games_new`, copy in rowid order, drop old children then old `games`, rename into place, recreate indexes (make T004 pass; confirm `npm run migrations:check` passes)
- [X] T008 [P] Add `sequence`, `replacesGameId`, `replacedByGameId`, `endedEarly` to `GameSummary` and `previousGameId` to `PublicConfig` in packages/shared/src/api.ts (contracts/api-changes.md)
- [X] T009 Add `replaces_game_id` to `GameRow` and `GAME_COLUMNS` (with `(SELECT id FROM games n WHERE n.replaces_game_id = g.id) AS replaced_by`), switch `gameName` to `gameDisplayName`, fill the new `toSummary` fields (`endedEarly` = `ends_at` < `monthWindow(parseGameId(id).monthId).end`) in apps/worker/src/services/games.ts
- [X] T010 Implement `currentGame(c)`, `openGamesAt(db, now)` and `gameForQso(open, qsoAt)` in apps/worker/src/services/games.ts per research R4; `currentGame` falls back to `ensureGame(c, monthIdOf(now))` only when no unfinalised game's window contains now; `ensureGame` never creates a month's first game when that month already has any game (make T005 pass)
- [X] T011 Replace `isMonthId` id validation with `isGameId` (message "Game id must look like YYYY-MM or YYYY-MMb") in apps/worker/src/routes/games.ts and apps/worker/src/routes/me.ts

**Checkpoint**: Ids, schema and lookups ready; existing behaviour unchanged (`npm run test:unit:core && npm run test:integration` green).

---

## Phase 3: User Story 1 - Replace the running game (Priority: P1) 🎯 MVP

**Goal**: One organiser command ends the active game now, finalises it and starts the replacement to the month end, atomically, inheriting rules except for the given options.

**Independent Test**: quickstart.md section 2: replace a seeded local month with `--armour 2`; old game completed at T, `2026-12b` active with armour 2 and a new commitment; contacts on each side of T land in the right game; `game verify --all` clean.

### Tests for User Story 1

- [X] T012 [P] [US1] Failing scripts tests in scripts/test/unit.test.ts for rules-from-flags parsing extracted from `prepare`: base rules plus `--armour 2` keep region, fleet and hit mode of the base; `--hit-mode shared --armour 2` raises `INVALID_RULES`; invalid `--fleet` / `--region` messages unchanged
- [X] T013 [P] [US1] Failing scripts integration tests in scripts/test/integration.test.ts for `game replace` against local D1 (contracts/admin-game-replace.md): happy path writes old game `ends_at = submission_closes_at = finalised_at = now`, final ranks, `game_summaries` row, cleared `shots_json`, new game `2026-12b` with `starts_at = now`, `ends_at` = month end, `submission_closes_at` = month end + grace, `replaces_game_id = '2026-12'`, machines matching `generateFleet(seed, rules)`, and audit rows `game.replace`, `game.finalise` (`early: true, replaced: true`) and `game.create` (`replaces`); `--dry-run` writes nothing; refusals `GAME_NOT_ACTIVE` (not started, ended, completed), `GAME_NOT_FOUND`, `TOO_MANY_REPLACEMENTS` after `i`, `INVALID_RULES`; guard failure (a QSO inserted between read and write) yields `GAME_CHANGED` and no change; replacing `2026-12b` creates `2026-12c`
- [X] T014 [P] [US1] Failing Workers integration test in apps/worker/test/replacement.test.ts: after a replacement, an import containing contacts before and after T stores only the later ones, with `game_id = '2026-12b'`, rejects the earlier ones as `OUTSIDE_OPEN_GAMES`, and the new game's results use its full `qsoAllowance` and armour 2 (FR-1506, acceptance US1.2/US1.3)

### Implementation for User Story 1

- [X] T015 [US1] Extract the flag parsing and rules assembly of `case 'prepare'` into `rulesFromFlags(ctx, base: GameRules): GameRules` in scripts/admin.ts (prepare passes `effectiveDefaultRules(ctx)`; behaviour unchanged; make T012 pass)
- [X] T016 [US1] Generalise `buildGameCreationSql` in scripts/admin.ts to take `{ id, start, end, replacesGameId? }` instead of deriving the window from a month id; `prepare` passes the month window as before
- [X] T017 [US1] Extract the finalise statements of `finaliseGame` in scripts/admin.ts into `finaliseStatements(ctx, g, rows, opts)` so `replace` can include them in its batch; `finaliseGame` behaviour unchanged
- [X] T018 [US1] Implement `game replace <GAME_ID>` in scripts/admin.ts per contracts/admin-game-replace.md: validate active state (FR-1514); next suffix via `replacementId`; rules = `rulesFromFlags(ctx, stripVersions(oldRules))`; new seed/fleet/commitment/hash; recompute the old game's results with window `{ start: starts_at, end: now }` via `computeMonth`; print plan incl. a warning under 24 h left; `--dry-run`; `confirmTyped`; one `ctx.db.exec` batch with every statement guarded on `(SELECT COUNT(*) ... , MAX(id) FROM qsos WHERE game_id = old)` and `finalised_at IS NULL` (research R3); then check the new row exists and report `GAME_CHANGED` otherwise; `--json` output (make T013 pass)
- [X] T019 [US1] Accept both id forms (`isGameId`) in every other `game` and `qso` subcommand of scripts/admin.ts (`parseGameIdArg`), keeping `game prepare` to month ids only; add `replace` to the usage text and help lines
- [X] T020 [US1] Attribute imported contacts by window in apps/worker/src/routes/imports.ts: build `open` from `openGamesAt`, map each prepared QSO with `gameForQso` (reject `OUTSIDE_OPEN_GAMES` when none), store the resolved game id in the payload `g` and `affectedScopes` (make T014 pass)
- [X] T021 [US1] Use `currentGame(c)` and `openGamesAt` in apps/worker/src/routes/games.ts (`/games/current`, `/config` `openGames` and `currentGameId`, activity routes) and apps/worker/src/scheduled.ts (current game in the summary)
- [X] T022 [US1] Bucket contacts by the open games' `startsAt`/`endsAt` instead of `monthWindow(g.id)` / `q.monthId === g.id` in apps/web/src/features/upload/importer.ts and add a `beforeGameStart` count to `GamePreview` for contacts in the game's month but before `startsAt` (FR-1511), with a unit test in apps/web for a window starting mid-month

**Checkpoint**: The organiser can replace a game end to end; uploads land in the right game. This alone is enough to run the December 2026 replacement.

---

## Phase 4: User Story 2 - Players see the change clearly (Priority: P1)

**Goal**: The board, leaderboard and history name the games apart and say when one replaced another or ended early.

**Independent Test**: quickstart.md section 3, as a member and as a visitor.

### Tests for User Story 2

- [X] T023 [P] [US2] Failing Workers API test in apps/worker/test/replacement.test.ts: `GET /api/v1/games` and `/games/{id}` return `name` "December 2026 (game 2)", `sequence`, `replacesGameId`, `replacedByGameId`, `endedEarly`; `/config` returns `currentGameId = '2026-12b'` and `previousGameId = '2026-12'`; no response for `2026-12b` contains unhit machine cells or its seed (Principle V)
- [X] T024 [P] [US2] Failing e2e test tests/e2e/replacement.spec.ts: after a replacement fixture, the board heading reads "December 2026 (game 2)" with the note "This game replaced the earlier December 2026 game on 10 Dec 2026"; history lists both December games; the replaced game's page says it ended early and when; upload preview shows the "before this game started" count; axe passes on each page

### Implementation for User Story 2

- [X] T025 [US2] Return `previousGameId` from `/config` in apps/worker/src/routes/games.ts (the game whose `replaces_game_id` the current game names, else the newest game of the previous month)
- [X] T026 [US2] Use `config.previousGameId` instead of `addMonths(config.currentGameId, -1)` in apps/web/src/pages/Game.tsx, and show the replacement note (from `replacesGameId`) and the "ended early on <date>" note (from `endedEarly`, `endsAt`) as text near the game heading
- [X] T027 [P] [US2] Show `name` and an "ended early" marker in game lists and history in apps/web/src/pages/Profile.tsx and apps/web/src/App.tsx wherever month names are derived from ids, so suffixed ids never render as raw ids
- [X] T028 [P] [US2] Show the `beforeGameStart` count in the upload preview component that renders `GamePreview` in apps/web/src/features/upload/ (wording: "N contacts were made before this game started and do not count")

**Checkpoint**: Players see both games clearly; T023 and T024 green.

---

## Phase 5: User Story 3 - Normal monthly cycle continues (Priority: P2)

**Goal**: Cron creates the next month normally and finalises the replacement after its grace period; untouched months behave exactly as before.

**Independent Test**: advance the clock in Workers tests past month end and past the submission window, run `runScheduled`.

- [X] T029 [P] [US3] Failing Workers test in apps/worker/test/lifecycle.test.ts: with `2026-12` replaced by `2026-12b`, `runScheduled` on 2027-01-01 00:05 creates `2027-01` and reports it as current; on 2027-01-04 00:05 it finalises `2026-12b` with standings and a summary; a month without a replacement passes the existing lifecycle tests unchanged
- [X] T030 [US3] Make `runScheduled` in apps/worker/src/scheduled.ts and `ensureGame` in apps/worker/src/services/games.ts satisfy T029 (current game via `currentGame`; finalise query by `submission_closes_at` unchanged; retention by `ends_at` unchanged)

**Checkpoint**: Full lifecycle green with and without replacements.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T031 [P] Add section 4.9d "Replacing the running game" and a `game replace` row to the command table in docs/OPERATIONS.md (when to use it, inherited rules, examples incl. `game replace 2026-12 --armour 2`, that the old game takes no more uploads, backup first)
- [X] T032 [P] Add a "Replacement games" entry to apps/web/src/pages/Options.tsx describing how a replacement combines with every other option (inherits them unless changed), per the options-page rule
- [X] T033 [P] Update docs/ARCHITECTURE.md game lifecycle section for window-based current game and suffixed ids
- [X] T034 [P] Mark spec.md Status "Accepted" with a link to ADR-0025, and update specs/006-leaderboards-history-and-game-lifecycle/spec.md with a pointer that games may now end early and be replaced (spec 015)
- [X] T035 Run `npm run typecheck && npm run lint && npm run format:check && npm test && npm run test:e2e && npm run build && npm run deploy:dry-run`, fix anything red
- [X] T036 Re-run `game verify --all` on the restored backup with migration 0005 applied and confirm the output equals the T002 baseline (FR-1509, SC-003)
- [X] T037 Walk through quickstart.md sections 1-4 locally and record the results in the PR description

---

## Dependencies & Execution Order

- **Setup (T001-T002)**: none.
- **Foundational (T003-T011)**: after Setup; blocks all stories. T006 after T003; T007 after T004; T009-T010 after T006-T008; T011 after T006.
- **US1 (T012-T022)**: after Foundational. T015 after T012; T016-T017 before T018; T018 after T013; T020 after T014; T021 after T010; T022 independent of the CLI tasks.
- **US2 (T023-T028)**: after Foundational; T025 needs T021. Can run alongside US1's CLI work.
- **US3 (T029-T030)**: after Foundational; T030 shares apps/worker/src/services/games.ts with T010, so do it after T010.
- **Polish (T031-T037)**: after the stories it documents; T035-T037 last.

### Parallel opportunities

- Foundational tests T003, T004, T005 together; then T006 and T008 together.
- US1 tests T012, T013, T014 together; T022 (web) alongside T015-T019 (CLI).
- US2 T027 and T028 together, and US2 overall alongside US1's CLI tasks.
- Polish docs T031-T034 together.

## Parallel Example: User Story 1

```text
Task: "T012 [US1] rules-from-flags tests in scripts/test/unit.test.ts"
Task: "T013 [US1] game replace integration tests in scripts/test/integration.test.ts"
Task: "T014 [US1] import attribution test in apps/worker/test/replacement.test.ts"
```

## Implementation Strategy

### MVP (US1)

1. Setup + Foundational, including the migration with its safety test.
2. US1: the `game replace` command plus window-based attribution and current game.
3. Validate with quickstart section 2, then ship. This is all December 2026 needs; players already see the new game's board because "current game" follows the window, but names and notes arrive with US2.

### Incremental delivery

1. MVP as above, deploy, run the December replacement (with the account owner's go-ahead, backup first).
2. US2 for clear naming and notes (ideally in the same release, since December players will notice the change).
3. US3 confirms the cron path before 1 January 2027.

### Note on timing

US1 and US2 should ship together if possible: without US2, the replacement shows as a raw id in places. US3 must be merged before 2027-01-01 00:05 UTC.
