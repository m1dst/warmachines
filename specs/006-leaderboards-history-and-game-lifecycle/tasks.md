---

description: "Task list for 006-leaderboards-history-and-game-lifecycle"
---

# Tasks: Leaderboards, History and Game Lifecycle

**Input**: Design documents from `/specs/006-leaderboards-history-and-game-lifecycle/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api-v1.md

**Tests**: REQUESTED (Constitution VII; Constitution V requires leak tests). Unit tests co-located `*.test.ts` (Vitest 4.1); Worker + D1 + scheduled-handler tests in `tests/integration/` (`@cloudflare/vitest-pool-workers`). Tests first; confirm failure.

**Organization**: Grouped by user story (spec.md US1–US6).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup (Shared Infrastructure)

- [ ] T001 Add the cron trigger `"5 0 * * *"` under `triggers.crons` in `wrangler.jsonc.example` and enable scheduled-handler testing in `tests/integration/vitest.config.ts` (coordinate with 004 T001/008)
- [ ] T002 [P] Create test helpers `tests/integration/helpers/games.ts`: seed settings (`default_rules`, `active_region`, `active_mask` from `config/`), seed a game via `ensureGame` at an injected clock, seed players and `game_results` rows (incl. ties, zero-QSO, suspended, deleted), advance clock
- [ ] T003 [P] Add `tests/integration/contract/schemas.ts`: hand-written structural validators for every response shape in contracts/api-v1.md §4–§7 (no schema library; ADR-0009)

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: No user story work can begin until this phase is complete. Depends on 004 Phase 2 (schema, HTTP pipeline, errors) and 001/002 engine exports.

- [ ] T004 [P] Write failing unit tests `apps/worker/src/lifecycle/calendar.test.ts`: `gameIdFor` at 2026-11-30T23:59:59Z → `2026-11`, 2026-12-01T00:00:00Z → `2026-12`; `bounds('2026-12')` ends `2027-01-01T00:00:00Z`; February 2028 ends `2028-03-01T00:00:00Z`; grace 3 → submission close `+3 d`; grace 0 → equals end; `isLastDayOfMonth`
- [ ] T005 Implement `apps/worker/src/lifecycle/calendar.ts` to pass T004
- [ ] T006 [P] Write failing unit tests `apps/worker/src/lifecycle/state.test.ts`: `effectiveState` for scheduled/active/closed/completed at boundary instants; `isOpenForImports` true from start until `submission_closes_at` (exclusive), false when finalised; `openGameGuardSql()` fragment text and parameters
- [ ] T007 Implement `apps/worker/src/lifecycle/state.ts` (incl. exported `openGameGuardSql` for 003's import batch and the rebuild path) to pass T006
- [ ] T008 [P] Write failing unit tests `apps/worker/src/lifecycle/snapshot.test.ts`: snapshot from settings contains every field of ARCHITECTURE §3.3, passes `validateRules()`, `rules_hash = "sha256:" + sha256(canonical JSON)` stable across key order; missing/invalid settings throw a typed error
- [ ] T009 Implement `apps/worker/src/lifecycle/snapshot.ts` to pass T008
- [ ] T010 [P] Implement `apps/worker/src/lifecycle/repo.ts` with explicit column lists per DTO (no `SELECT *`; `fleet_seed` and `cells_json` only in functions named `*Secret*`), with `apps/worker/src/lifecycle/repo.test.ts` asserting public selectors' SQL text contains neither column
- [ ] T011 [P] Add game DTO types (`GameState`, `RegionDto`, `MaskDto`, `RulesDto`, `GameDto`, `LeaderboardEntry`, `HistoryItem`, `FleetReveal`, `PlayerGameState`, `ImportBatchRequest/Response`) to `packages/shared/src/api.ts` exactly as contracts/api-v1.md §4–§7

**Checkpoint**: Calendar, state, snapshot and repository primitives ready.

---

## Phase 3: User Story 1 - A game exists for every month (Priority: P1) 🎯 MVP

**Goal**: Idempotent, race-safe creation by cron, access and organiser; immutable snapshot; commitment.

**Independent Test**: 100 concurrent `GET /games/current` on an empty month ⇒ one game, one fleet, same commitment.

### Tests for User Story 1 ⚠️

- [ ] T012 [P] [US1] Integration tests `tests/integration/games/create-game.test.ts`: `ensureGame` creates `starts_at`/`ends_at`/`submission_closes_at` per FR-601/FR-608, rules snapshot + hash, `fleet_commitment`, machines count = rules fleet length with valid cells; second call returns same row; `created_by` recorded; audit `game.created` once
- [ ] T013 [P] [US1] Integration test `tests/integration/games/creation-race.test.ts`: 100 concurrent `GET /api/v1/games/current` ⇒ 1 `games` row, machines only for stored seed, identical `fleetCommitment` in all responses (SC-601)
- [ ] T014 [P] [US1] Integration test `tests/integration/games/settings-change.test.ts`: change `default_rules` after creation ⇒ existing game's `rules_json`/`rules_hash` byte-identical; next created game uses new rules (SC-608, FR-604)
- [ ] T015 [P] [US1] Integration tests `tests/integration/games/scheduled.test.ts`: cron ensures current game (`created_by='cron'`); on a month's last day also creates next month (`scheduled`); running twice or concurrently with access creates no duplicates; a throwing step does not skip later steps
- [ ] T016 [P] [US1] Integration tests `tests/integration/games/regenerate.test.ts`: `regenerateFleetStatements` replaces seed/commitment/machines when `now < starts_at` and no QSOs; refused (no change) after start or once any QSO references the game (FR-606)
- [ ] T017 [P] [US1] Integration tests `tests/integration/games/game-read.test.ts`: `GET /games/current` returns `GameDto` + `openGames` (`id`, `startsAt`, `endsAt`, `submissionClosesAt`, `qsoAllowance`); `GET /games/:id` never creates (absent ⇒ `404`, malformed ⇒ `400`); `GET /games/:id/rules` immutable cache + `ETag` + `304`

### Implementation for User Story 1

- [ ] T018 [US1] Implement `apps/worker/src/lifecycle/createGame.ts`: `ensureGame(db, id, now, createdBy)` per research R2 (settings read, snapshot, seed, `placeFleet`, commitment, guarded batch, re-read) with 60 s isolate cache; export `prepareGameStatements` and `regenerateFleetStatements` for 007's CLI (depends on T005, T009, T010)
- [ ] T019 [US1] Implement `GET /api/v1/games/current`, `GET /api/v1/games/:id`, `GET /api/v1/games/:id/rules` in `apps/worker/src/routes/games.ts` with cache headers per contract §5 and register in `apps/worker/src/http/router.ts` (depends on T018)
- [ ] T020 [US1] Implement `apps/worker/src/scheduled.ts` cron steps: ensure current (`'cron'`), ensure next on last day, then (stubs filled by US3 and 004 T055) finalise due games and retention purge; each step isolated and logged by code; export from `apps/worker/src/index.ts` (depends on T018)

**Checkpoint**: Games appear automatically and safely (MVP base for imports in 003).

---

## Phase 4: User Story 2 - See the monthly leaderboard (Priority: P1)

**Goal**: Ranked standings with tie-breakers, inclusion rules, visibility and month selection.

**Independent Test**: Seeded ties/suspended/deleted/zero-QSO players produce correct order and inclusion; members visibility enforced.

### Tests for User Story 2 ⚠️

- [ ] T021 [P] [US2] Integration tests `tests/integration/games/leaderboard.test.ts`: ordering by score↓, destroyed↓, hits↓, qsosToFinalScore↑, lastScoringAt↑; exact ties share rank (1,1,3); zero-score players equal on last two keys; zero-eligible excluded; suspended/deleted excluded for active/closed; completed uses `final_rank` with deleted ⇒ `callsign:null, deleted:true`; `final` flag; achievements; `limit`/`offset`; empty ⇒ `entries: []`; scheduled ⇒ `404`
- [ ] T022 [P] [US2] Integration tests `tests/integration/games/visibility.test.ts`: `public` ⇒ no session needed, `public, max-age=30` (active) / `max-age=3600` (completed), `Vary: Cookie`; `members` ⇒ `401 UNAUTHENTICATED` with `details.requirement:"members_only"` signed out, `200` signed in, `private, no-store`
- [ ] T023 [P] [US2] Integration test `tests/integration/games/leaderboard-250.test.ts`: 250 seeded players ⇒ response ≤ 2 D1 round trips (instrumented `DB`) and ≤ 50 ms local wall time (proxy for SC-606)

### Implementation for User Story 2

- [ ] T024 [US2] Implement `apps/worker/src/lifecycle/leaderboard.ts` (inclusion table of data-model.md, `rankResults()` from `packages/game-engine`, display order by callsign, deleted display, visibility check using 004 `auth/settings.ts` + `auth/principal.ts`) to pass T021–T023
- [ ] T025 [US2] Implement `GET /api/v1/games/:id/leaderboard` in `apps/worker/src/routes/games.ts` with cache directives per visibility/state (depends on T024)

**Checkpoint**: Leaderboard independently functional.

---

## Phase 5: User Story 3 - Months close, finalise and stay fixed (Priority: P1)

**Goal**: Submission window, idempotent finalisation (cron + lazy), immutability.

**Independent Test**: Clock through end → grace → finalisation; imports accepted then refused; ranks stored once; rebuild refused.

### Tests for User Story 3 ⚠️

- [ ] T026 [P] [US3] Integration tests `tests/integration/games/finalise.test.ts`: not due before `submission_closes_at`; when due writes `final_rank` for included rows only, `finalised_at`, `fleet_revealed` = `revealFleetOnCompletion`; second call no-op; 10 concurrent finalisers ⇒ identical ranks and a single `finalised_at`; audit `game.finalised` once; empty game finalises with no ranks
- [ ] T027 [P] [US3] Integration tests `tests/integration/games/lazy-finalise.test.ts`: each trigger (`/games/current` for previous month, `/games/history`, `/games/:id`, `/games/:id/leaderboard`, `/games/:id/fleet`, `/me/games/:id`) finalises a due game; cron finalises with no traffic within one run (SC-602)
- [ ] T028 [P] [US3] Integration tests `tests/integration/games/submission-window.test.ts`: statements guarded by `openGameGuardSql` succeed during grace and affect 0 rows after `submission_closes_at` or after finalisation; import-vs-finalisation interleavings never modify `game_results` of a finalised game (with 003's import route when present: `POST /imports` ⇒ `409 GAME_NOT_OPEN` with `submissionClosesAt`)
- [ ] T029 [P] [US3] Integration tests `tests/integration/games/immutability.test.ts`: after finalisation, rebuild ⇒ `409 GAME_COMPLETED`; settings change, player suspension and 004 `deletePlayerStatements` leave completed `game_results` rows (score, ranks) unchanged (deleted shown as deleted) while the deleted player's `qsos` are removed (data-model G4) (FR-610)
- [ ] T030 [P] [US3] Integration test `tests/integration/games/replay.test.ts`: replay a completed seeded game from `qsos` + `rules_json` + machines through the engine; every non-deleted player's figures and relative ranks equal stored values (SC-603)

### Implementation for User Story 3

- [ ] T031 [US3] Implement `apps/worker/src/lifecycle/finalise.ts` `finaliseIfDue(db, game, now)` per research R4 (single JSON parameter for ranks, guarded updates, conditional audit) to pass T026 (depends on T024 for ranking input)
- [ ] T032 [US3] Wire lazy finalisation into `apps/worker/src/routes/games.ts` and the `/me/games/:id` handler, and the finalise step into `apps/worker/src/scheduled.ts` to pass T027 (depends on T031, T020)
- [ ] T033 [US3] Ensure guarded writes: rebuild path uses `openGameGuardSql` and returns `GAME_COMPLETED` for finalised games in `apps/worker/src/lifecycle/playerState.ts` (shared with US6) (depends on T007)

**Checkpoint**: Lifecycle complete and immutable.

---

## Phase 6: User Story 4 - Verify the hidden fleet (Priority: P2)

**Goal**: Reveal after finalisation with seed, canonical layout and commitment.

**Independent Test**: Completed revealed game verifies; any other state ⇒ 404.

### Tests for User Story 4 ⚠️

- [ ] T034 [P] [US4] Integration tests `tests/integration/games/reveal.test.ts`: completed + revealed ⇒ seed, `canonicalLayout`, machines (cells + labels), `sha256(seed + canonicalLayout) === fleetCommitment`, `placeFleet(seed, rules, mask)` reproduces layout; active/closed/reveal-disabled/absent ⇒ identical `404 NOT_FOUND` bodies (excluding `requestId`); `ETag` and `304` (SC-604)
- [ ] T035 [P] [US4] Unit test `apps/worker/src/lifecycle/reveal.test.ts`: tampered machine cell or seed fails verification helper

### Implementation for User Story 4

- [ ] T036 [US4] Implement `apps/worker/src/lifecycle/reveal.ts` (only output path selecting `fleet_seed`/`cells_json`, guarded by `fleet_revealed = 1`) and `GET /api/v1/games/:id/fleet` in `apps/worker/src/routes/games.ts` to pass T034–T035

**Checkpoint**: Fleet verifiable.

---

## Phase 7: User Story 5 - Browse history (Priority: P2)

**Goal**: History list with winners and visibility.

**Independent Test**: Seeded games list newest first; winners hidden for signed-out viewers in members mode.

### Tests for User Story 5 ⚠️

- [ ] T037 [P] [US5] Integration tests `tests/integration/games/history.test.ts`: scheduled excluded; newest first; `before`/`limit` (max 24, default 12) with `nextBefore`; `playerCount`; tie for first ⇒ two winners; deleted winner `callsign:null`; 0 players ⇒ `winners: []`; members + signed out ⇒ `winners: null` and `private, no-store`; triggers lazy finalisation of due games

### Implementation for User Story 5

- [ ] T038 [US5] Implement `apps/worker/src/lifecycle/history.ts` and `GET /api/v1/games/history` in `apps/worker/src/routes/games.ts` to pass T037 (depends on T024, T031)

**Checkpoint**: History functional.

---

## Phase 8: User Story 6 - Stable, documented API (Priority: P2)

**Goal**: Remaining public routes, player game-state routes, and contract/error/leak tests for every route.

**Independent Test**: Contract suite validates every route of contracts/api-v1.md §5 and every error code.

### Tests for User Story 6 ⚠️

- [ ] T039 [P] [US6] Integration tests `tests/integration/contract/config-health-version.test.ts`: `/config` shape incl. `limits` and `privacy {leaderboardVisibility, retention, contact}`; `/health` `200 ok` and `503 degraded` with failing DB stub, `no-store`; `/version` fields, no secrets/config values
- [ ] T040 [P] [US6] Integration tests `tests/integration/contract/player-state.test.ts`: `/me/games/:id` shape, zero-state, provisional vs final rank, `destroyedMachines` only for caller-destroyed machines, `fleet` without cells; `/me/qsos` outcomes (`hit|miss|duplicate_square|missing_locator|out_of_board|not_consumed`) and pagination; `POST /me/games/:id/rebuild` deterministic (same output twice), `409 GAME_COMPLETED`, 11th/hour ⇒ `429` (`scope:"rebuild"`); other players cannot read (`401`/no cross-player route)
- [ ] T041 [P] [US6] Integration tests `tests/integration/contract/routes.test.ts`: for every row of contracts/api-v1.md §5 — status, response validated by `schemas.ts`, `Cache-Control`, `X-Request-Id`, security headers (SC-607)
- [ ] T042 [P] [US6] Integration tests `tests/integration/contract/errors.test.ts`: envelope shape; each of the 19 codes produced by at least one request (or, for `FORBIDDEN`, asserted reserved/unreachable) with documented status and `details`; `INTERNAL_ERROR` contains only `requestId`; simulated D1 limit error ⇒ `503 QUOTA_EXCEEDED`; errors `no-store`
- [ ] T043 [P] [US6] Integration test `tests/integration/games/hidden-info.test.ts`: crawl every GET route (public and as two different players) for active, closed and unrevealed completed games; assert responses contain neither the seed nor any machine cell index/label the requesting player has not hit (except caller-destroyed machines) (SC-605, FR-622, Constitution V)

### Implementation for User Story 6

- [ ] T044 [P] [US6] Implement `GET /api/v1/config`, `GET /api/v1/health`, `GET /api/v1/version` in `apps/worker/src/routes/games.ts` (version constants `WM_VERSION`, `WM_COMMIT`, `WM_BUILT_AT` from Wrangler `define`, configured by 008) to pass T039
- [ ] T045 [US6] Implement `apps/worker/src/lifecycle/playerState.ts` (player state assembly, `/me/qsos` engine annotation, rebuild with guard and `rebuild` rate-limit scope) and routes `GET /api/v1/me/games/:id`, `GET /api/v1/me/qsos`, `POST /api/v1/me/games/:id/rebuild` in `apps/worker/src/routes/me.ts` to pass T040 (depends on T033)
- [ ] T046 [US6] Map D1 quota/limit errors to `QUOTA_EXCEEDED` and unknown errors to `INTERNAL_ERROR` in `apps/worker/src/http/errors.ts`; add `X-Request-Id` to every response in `apps/worker/src/index.ts` to pass T041–T042
- [ ] T047 [US6] Reconcile `packages/shared/src/api.ts` and `packages/shared/src/errors.ts` with contracts/api-v1.md (type-level test `packages/shared/src/api.contract.test.ts` compiling sample payloads from the contract) (depends on T011)

**Checkpoint**: All stories independently functional; contract enforced.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T048 [P] Measure deployed CPU time for `/games/current`, leaderboard (250 seeded players), finalisation and the cron run via `wrangler tail`; record results and 25/50/100/250-player read estimates in `docs/FREE_TIER_BUDGET.md`; confirm 250-row leaderboard visible ≤ 2 s from a phone on 4G (SC-606)
- [ ] T049 [P] Document lifecycle operations (states, grace, finalisation, reveal verification steps) in `docs/RULES.md` (player-facing) and `docs/OPERATIONS.md` (organiser-facing, cross-referencing 007 commands)
- [ ] T050 Run `specs/006-leaderboards-history-and-game-lifecycle/quickstart.md` scenarios 1–13 and record results in that file's §Results

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup → Foundational → stories → Polish. External prerequisites: 004 Phase 2 (schema, pipeline, errors, principal, rate limits, settings), `packages/game-engine` (`validateRules`, `placeFleet`, canonical layout/commitment, `rankResults`, replay) from 001/002.

### User Story Dependencies

- **US1 (P1)**: after Phase 2.
- **US2 (P1)**: after Phase 2 (seeds games via helpers); independent of US1 routes.
- **US3 (P1)**: needs `ensureGame` (T018) for fixtures and ranking (T024).
- **US4 (P2)**: needs finalisation (T031) for realistic fixtures (can seed `finalised_at` directly for isolated testing).
- **US5 (P2)**: uses leaderboard ranking (T024).
- **US6 (P2)**: after Phase 2; T045 depends on T033.
- `routes/games.ts` is edited by T019, T025, T032, T036, T038, T044 — sequential.

## Parallel Example: User Story 1

```bash
Task: "T012 create-game.test.ts"  Task: "T013 creation-race.test.ts"  Task: "T014 settings-change.test.ts"
Task: "T015 scheduled.test.ts"    Task: "T016 regenerate.test.ts"     Task: "T017 game-read.test.ts"
```

## Implementation Strategy

### MVP First

Phase 1–2 → US1 (games exist; unblocks 003 imports and 005 board) → US2 (leaderboard) → US3 (finalisation). Validate with quickstart 1–7, 10–12.

### Incremental Delivery

MVP → US4 (reveal) → US5 (history) → US6 (full contract, player state routes, leak and error suites) → Polish.

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-601 | T004, T005, T012 |
| FR-602 | T012, T013, T018 |
| FR-603 | T013, T015, T017, T018, T019, T020 |
| FR-604 | T008, T009, T012, T014 |
| FR-605 | T012, T018, T043 |
| FR-606 | T016, T018 |
| FR-607 | T006, T007, T017 |
| FR-608 | T004, T006, T028 |
| FR-609 | T026, T027, T031, T032 |
| FR-610 | T029, T033 |
| FR-611 | T021, T024 |
| FR-612 | T021, T024 |
| FR-613 | T021, T024, T026 |
| FR-614 | T021, T025 |
| FR-615 | T022, T024, T037 |
| FR-616 | T021, T024 |
| FR-617 | T037, T038 |
| FR-618 | T034, T035, T036 |
| FR-619 | T011, T041, T047 |
| FR-620 | T042, T046 |
| FR-621 | T017, T022, T041 |
| FR-622 | T010, T036, T040, T043 |
| FR-623 | T040, T045 |
| FR-624 | T039, T044 |
| SC-601 | T013 |
| SC-602 | T015, T027 |
| SC-603 | T030 |
| SC-604 | T034 |
| SC-605 | T043 |
| SC-606 | T023, T048 |
| SC-607 | T041, T042 |
| SC-608 | T014 |

## Notes

- [P] = different files, no dependency on incomplete tasks.
- Engine functions are imported from `packages/game-engine`; never duplicate ranking or placement logic in the Worker.
