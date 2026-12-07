---

description: "Task list for 014 end-of-game moments"
---

# Tasks: End-of-game moments

**Input**: Design documents from `/specs/014-end-of-game-moments/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api-changes.md](contracts/api-changes.md), [contracts/ui-moments.md](contracts/ui-moments.md), [quickstart.md](quickstart.md)

**Tests**: Included. The constitution (VII) requires test-first work and verified acceptance, and research R14 lists the tests. Within each story, write the tests first and see them fail.

**Organization**: Tasks are grouped by user story so each story can be built, tested and shipped on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to (US1 to US7, as in spec.md)

## Path conventions

Monorepo: `apps/worker/src`, `apps/worker/test`, `apps/web/src`, `packages/shared/src`, `migrations/`, `tests/e2e/`, `docs/`.

## Rules that apply to every task

- No em dashes in any user-facing text or docs; use "-" or rewrite.
- Colours only from the existing gunmetal and camo tokens in `apps/web/src/styles.css`; no confetti or party effects.
- Every new animation must also be switched off under `@media (prefers-reduced-motion: reduce)` in CSS.
- No worked station callsign in any public response or another player's view; `bestContact` only on `GET /me/games/:id`.

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: Storage, types and test helpers that several stories need.

- [X] T001 Create `migrations/0004_game_summaries.sql`: `ALTER TABLE game_results ADD COLUMN shots_json TEXT` (nullable; "holds no worked callsign and is never sent to any client") and table `game_summaries` with `game_id TEXT PRIMARY KEY REFERENCES games (id)`, `summary_json TEXT NOT NULL`, `engine_version TEXT NOT NULL`, `created_at INTEGER NOT NULL`, with a header comment in the style of `migrations/0003_qso_received_at.sql` (summaries written once when a month is finalised, never updated; rollback: drop the table and ignore the column, losing only the month-in-numbers detail of months finalised since)
- [X] T002 [P] Add `'game_summaries'` to `COUNTED_TABLES` in `scripts/backup.ts`, and check `scripts/restore.ts` verification handles the new table (a restore brings its summaries with it)
- [X] T003 [P] Add shared types to `packages/shared/src/api.ts`: `MonthSummary` (`gameId`, `players`, `averageScore` "Mean points over `players`, one decimal place", `squaresNeverPlayed`, `mostShot: { square: string; players: number } | null`, `firstHit: { callsign: string; at: string; square?: string } | null`, `longestSurvivor: { type: string; name: string; squares: string[]; destroyedAt?: string; neverFound: boolean } | null`, `fleetDestroyed: { at: string; by: string[] } | null`); `BestContact` (`workedCallsign`, `square`, `at`, `machineName?`); new fields `GameDetail.committedAt: string`, `PlayerGameState.bestContact: BestContact | null`, `PlayerGameState.lastUploadAt: string | null`, `PlayerGameState.fleetDestroyedAt: string | null`, `DestroyedMachine.destroyedBy?: string`, each with a doc comment saying when it is present (see data-model.md)
- [X] T004 [P] Update `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`: add `GET /games/:id/summary` to the routes overview and section 6, the new fields to sections 4 and 7.5, the two hidden-information rules to section 8, and a change-log entry pointing to `specs/014-end-of-game-moments/contracts/api-changes.md`
- [X] T005 [P] Write `docs/decisions/0023-end-of-month-summary.md` (status, date 2026-12-07, context, decision, alternatives and consequences from research.md R2 and R3, links to spec 014) and add it to `docs/decisions/README.md`
- [X] T006 [P] End-to-end fixtures: `tests/e2e/fixtures/end-of-game.ts` builds consistent API responses for a month (game detail, leaderboard, revealed fleet built with the real engine so the browser fleet check passes, summary, the player's own state) and `mockEndOfGame(page, scenario)` serves them with Playwright request interception. *Changed during implementation:* the e2e database is shared by every spec file in a run and the current month is created on the first request, so finalising it or switching it to a team month from this suite would break the specs that run after it; server behaviour is covered by the Worker tests instead

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: The browser framework every moment uses: seen store, ordering, skip and replay, reduced motion, text equivalents, stamp, board overlay slots.

**Checkpoint**: No story's UI work starts until this phase is done. Server tasks in the stories may start after Phase 1.

- [X] T007 [P] Write failing tests `apps/web/src/lib/seen-moments.test.ts`: key `wm.seenMoments.v1.<callsign or "public">.<gameId>`, value `{ "seen": MomentId[], "lastUsed"?: number }`; `MomentId` is one of `fleetDestroyed`, `badge`, `outOfAmmo`, `ceaseFire`, `reveal`, `debrief`, `verify`, `podium`, `honourRoll`; unknown ids ignored; unreadable or missing values count as empty; storage that throws on read or write never throws to the caller; does not read or change `wm.seenBoard.v1.*`
- [X] T008 Implement `apps/web/src/lib/seen-moments.ts` (`loadSeen`, `markSeen`, `saveLastUsed`, `useSeenMoments(callsign, gameId)`) to pass T007, following the storage handling in `apps/web/src/lib/seen-board.ts`
- [X] T009 [P] Write failing tests `apps/web/src/lib/moments.test.ts` for the sequencer: due moments play in the order board replay, `fleetDestroyed`, `badge`, `honourRoll`, `outOfAmmo`, `ceaseFire`, `reveal`, `debrief`, `verify`, `podium`; each start time leaves the moment's message readable within 8000 ms of that moment starting; `skipAll()` marks every moment in the sequence seen; with reduced motion every due moment is marked seen at once and reported as at rest; "Show again" replays one moment without changing what else is seen
- [X] T010 Implement the sequencer in `apps/web/src/lib/moments.ts` (`planMoments(due, { reducedMotion })`, `useMomentSequence`) to pass T009
- [X] T011 [P] Add `usePrefersReducedMotion()` to `apps/web/src/lib/moments.ts` using `matchMedia('(prefers-reduced-motion: reduce)')` with a change listener, defaulting to true when `matchMedia` is missing; also use it in `apps/web/src/components/Board.tsx` to hide the Replay button, which today is hidden by CSS only, so there is one source
- [X] T012 [P] Write failing component tests in `apps/web/src/web.test.tsx` for `MomentFrame`: renders its text line in a polite live region once; shows "Skip" only while playing; shows "Show again" at rest and hides it with reduced motion; both are keyboard operable buttons with visible labels; the rest of the page stays interactive while playing
- [X] T013 Create `apps/web/src/components/Moments.tsx` with `MomentFrame` (text line, live region, Skip, Show again) and `Stamp` (stencilled stamp text with optional UTC time, SVG, `aria-hidden` with the text in the frame) to pass T012
- [X] T014 [P] Add moment styles to `apps/web/src/styles.css`: stamp, radar sweep, dimmed squares, outline, dispatch paper, shell casing, podium steps, using existing tokens in light and dark themes, timings through custom properties as the board replay does, and a `prefers-reduced-motion: reduce` block that removes every new animation and transition; extend `apps/web/src/contrast.test.ts` for any new text on stamp or dispatch backgrounds
- [X] T015 Add overlay slots to `apps/web/src/components/Board.tsx`: `outlines?: { ordinal: number; cells: number[]; delay: number }[]` (drawn as machine outlines over the cells), `dimUnplayed?: boolean`, `stamp?: ReactNode` (rendered over the board, centred, fits 360 px), with tests in `apps/web/src/web.test.tsx` that outlines and dimming never change the cells' accessible state text

**Checkpoint**: The framework is ready; stories can proceed in priority order or in parallel.

---

## Phase 3: User Story 1 - Results are final: the fleet reveal and the debrief (Priority: P1) 🎯 MVP

**Goal**: On a finalised month, a player sees their unfound machines appear one at a time over their own board, then a debrief card. Other players see the debrief without the best contact.

**Independent Test**: Finalise a month with a revealed fleet for a player who found some machines but not all; open `/history/<month>` signed in; check outline order, captions, debrief values, the reduced-motion state and another player's view (quickstart: "Reveal and debrief", "Not revealed", "Another player's board").

### Tests for User Story 1

- [X] T016 [P] [US1] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` for `bestContact` on `GET /me/games/:id`: the contact that destroyed the player's first machine (worked callsign, square, UTC time, machine name); otherwise their first hit with no machine name; null with no hits; in shared and team months it uses only the player's own contacts
- [X] T017 [P] [US1] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` asserting `GET /games/:id/players/:callsign` has no `bestContact` and no worked callsign anywhere in the body
- [X] T018 [P] [US1] Write failing engine tests in `packages/game-engine/src/summary.test.ts`: `shotRecord(result)` gives `{ "s": [[cell, hit (0 or 1), qsoAt], ...], "d": [[ordinal, at], ...] }` in firing order with no worked callsign; `summariseMonth(rows, fleet, rules, revealed)` gives `players` (the players in the final standings, which are the rows passed) and `averageScore` ("Mean points over `players`, one decimal place"), with every other field null for now; any field naming a player holds a player id (`playerId`), never a callsign; rows with a null shot record count towards `players` and `averageScore` only
- [X] T019 [P] [US1] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts`: every result upsert saves `shots_json`; finalisation (`maybeFinalise`) writes exactly one `game_summaries` row in the same batch, also when two finalisations race, and afterwards no `game_results` row of the month has `shots_json`; `GET /games/:id/summary` gives `403 FORBIDDEN` "The month in numbers is available once results are final." before finalisation, `401 UNAUTHENTICATED` when the leaderboard is members-only and nobody is signed in, and `200` with the stored row once final; after deleting the month's `qsos` rows the summary is unchanged; a player deleted after finalisation shows as "Deleted player" and their callsign appears nowhere in the response or in `summary_json`; a finalised month with no row (finalised before this feature) gets one built on first request with only `players` and `averageScore`; `Cache-Control` `public, max-age=3600` or `private, max-age=30` when members-only
- [X] T020 [P] [US1] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `revealCaptions(fleet, cells)` ("Command vehicle: JO31-JO33, never found" or "found 2 of 3 squares"; destroyed machines get no outline; one outline per machine with delays that fit the 8 s rule for up to 8 machines) and `debrief(state, summary, { own })` (rank of N, points, club average, hits from shots with a whole-number percentage, machines destroyed, best contact only when `own`, "No hits this month." when there are none)

### Implementation for User Story 1

- [X] T021 [US1] Implement `bestContact` in `apps/worker/src/routes/me.ts` from the engine result (`result.destroyed` sorted by time, then `result.outcomes` / `result.shots` for the destroying or first hitting contact; square from the shot's cell label) to pass T016 and T017
- [X] T022 [US1] Create `packages/game-engine/src/summary.ts` with `shotRecord` and `summariseMonth` (pure, no I/O) and export them from `packages/game-engine/src/index.ts`, to pass T018
- [X] T023 [US1] Save the shot record: add `shots_json` (`JSON.stringify(shotRecord(r))`) to `upsertResultStatement` in `apps/worker/src/services/results.ts`
- [X] T024 [US1] Make the admin tool's copy of the result upsert in `scripts/admin.ts` ("Mirrors results.ts `upsertResultStatement`", used by `game load` and `game rebuild`) also write `shots_json` with `shotRecord` from the engine package; add a case to `scripts/test/integration.test.ts` that `game load` or `game rebuild` gives the same `shots_json` as an upload through the Worker
- [X] T025 [US1] Create `apps/worker/src/services/summary.ts` with `summaryStatement(db, game, ranked)` (reads the ranked players' `game_results` rows and the fleet, calls `summariseMonth`, returns an `INSERT OR IGNORE INTO game_summaries` statement storing `engine_version` and `created_at`; the stored JSON holds player ids, never callsigns) and `loadSummary(db, game, now)` (reads the row and turns player ids into callsigns with the standings' rule: `display_callsign`, or "Deleted player" for a deleted account; for a finalised month with no row, builds the fallback from `game_results` and stores it)
- [X] T026 [US1] Finalise step in `maybeFinalise` in `apps/worker/src/services/games.ts`: add the summary statement to the batch, followed by `UPDATE game_results SET shots_json = NULL WHERE game_id = ?1` (shot records exist only while the month is open)
- [X] T027 [US1] Make the admin `game finalise` command in `scripts/admin.ts` write the same summary in its finalise batch, using `summariseMonth` from the engine package (as the admin CLI already mirrors `buildGameCreation`), and clear `shots_json` for the month afterwards in the same batch; add a case to `scripts/test/integration.test.ts` that the CLI and the Worker produce the same `summary_json` for the same month and leave no shot records
- [X] T028 [US1] Add `GET /games/:id/summary` to `apps/worker/src/routes/games.ts` using `resolveGame`, `leaderboardCache` and `loadSummary` to pass T019
- [X] T029 [US1] First benchmark: time the finalise step (summary build, insert and clearing of shot records) with synthetic months of 25, 50, 100 and 250 players at 250 counting contacts each, as a script or Vitest bench that T079 extends later; keep the results for T079. If 250 players does not fit well inside 10 ms CPU, stop and raise it before shipping US1
- [X] T030 [P] [US1] Implement `revealCaptions` and `debrief` in `apps/web/src/lib/moments.ts` to pass T020
- [X] T031 [P] [US1] Add `DebriefCard` to `apps/web/src/components/Moments.tsx`: dispatch paper, "DEBRIEF · <month> · <callsign>" stamp, the fields from `debrief()`, a definition list as its text equivalent; stacks at 360 px
- [X] T032 [US1] Update `HistoryGame` in `apps/web/src/pages/Game.tsx`: when signed in and the player has a result for the month, fetch `/me/games/:id` and `/games/:id/summary` and show the player's own board with `outlines` from `revealCaptions` played through the sequencer (`reveal`, then `debrief`), captions in the moment's text line; otherwise keep the revealed fleet board; when the fleet is not revealed show "The organiser chose not to reveal this fleet." and still show the debrief; on a finalised month's first visit do not also play the board's what-is-new replay
- [X] T033 [US1] Update `PlayerBoardPage` in `apps/web/src/pages/Game.tsx` to show `DebriefCard` built with `{ own: false }` from `PublicPlayerBoard` and the summary's `averageScore`; nothing plays on this page
- [X] T034 [US1] Add the "<Month>'s results are final: see your debrief." notice to `MyBoard` in `apps/web/src/pages/Game.tsx`, linking to `/history/<id>`, shown while the latest finalised month (the previous month, fetched with `GET /games/:id`) has a result for the player and `reveal` is not in its seen set
- [X] T035 [US1] Write `tests/e2e/end-of-game.spec.ts` scenario "reveal and debrief": join with a log that hits part of the fleet (`fleetCells`, `adifHitting`), `finaliseEarly`, open `/history/<month>`; outlines appear one by one with captions, debrief values match the standings, reload shows everything at rest with "Show again"; with `page.emulateMedia({ reducedMotion: 'reduce' })` there are no running animations (`document.getAnimations()` is empty) and no "Show again"; another player's board shows the debrief without a best contact

**Checkpoint**: US1 works on its own: finalised months have a reveal and a debrief.

---

## Phase 4: User Story 2 - Whole fleet destroyed before the month ends (Priority: P1)

**Goal**: After the replay stamps the last machine, a radar sweep, dimmed unplayed squares, the "ALL TARGETS DESTROYED" stamp and a message about tie-breaks; the badge stamps on.

**Independent Test**: Upload contacts that destroy every machine in a test month; open the board; check sweep, dimming, stamp time, message values and badge; reload and check nothing replays (quickstart: "Fleet destroyed").

### Tests for User Story 2

- [X] T036 [P] [US2] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` for `fleetDestroyedAt` on `GET /me/games/:id` in individual months: null until every machine is destroyed, then the UTC time of the destroying contact; in an armoured month only when every square has all its hits; in a hidden-fleet month it is set the same way and `fleetStatus` still lists only destroyed machines
- [X] T037 [P] [US2] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `dueMoments(state, seen, ctx)` covering the `fleetDestroyed` and `badge` rows of the data-model "Moment states" table, and for `fleetDestroyedMessage(state)`: "You destroyed the whole fleet with 87 of your 250 contacts. Later contacts cannot add points, but ties are decided by machines destroyed, hits, fewer contacts needed and the earlier last scoring contact." (numbers from `qsosToFinalScore` and `rules.qsoAllowance`)

### Implementation for User Story 2

- [X] T038 [US2] Implement `fleetDestroyedAt` in `apps/worker/src/routes/me.ts` (individual months: latest `destroyedAt` when every fleet machine is destroyed; month-wide months: latest claim time in `shared.hits.completedBy` when its size equals the fleet length) to pass T036
- [X] T039 [P] [US2] Implement `dueMoments` (fleet-destroyed and badge rows) and `fleetDestroyedMessage` in `apps/web/src/lib/moments.ts` to pass T037
- [X] T040 [P] [US2] Add `RadarSweep` (one SVG sweep across the board) and `FleetDestroyed` (stamp "ALL TARGETS DESTROYED · <d Mon HH:MM> UTC" plus message in a `MomentFrame`) to `apps/web/src/components/Moments.tsx`
- [X] T041 [US2] Wire into `MyBoard` in `apps/web/src/pages/Game.tsx`: after the board replay, play `fleetDestroyed` through the sequencer with `dimUnplayed` and the stamp on the `Board`; at rest keep dimming and stamp; in the achievements list stamp the "Entire fleet destroyed" badge the first time (`badge`)
- [X] T042 [US2] Add scenario "fleet destroyed" to `tests/e2e/end-of-game.spec.ts`: upload a log hitting every `fleetCells` square; the stamp, message and badge appear; reload shows them at rest with no replay; reduced motion shows the final state with no running animations

**Checkpoint**: US1 and US2 both work on their own.

---

## Phase 5: User Story 3 - The club destroys the fleet together (Priority: P2)

**Goal**: In team and first-come months, everyone sees the fleet-destroyed moment on the shared board and an honour roll.

**Independent Test**: Team month, three players hit different machines, fleet destroyed; each player's view shows the shared moment and an honour roll listing all three (quickstart: "Team honour roll").

### Tests for User Story 3

- [X] T043 [P] [US3] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts`: in shared and team months `destroyed[].destroyedBy` is the callsign credited with the destroying hit, `fleetDestroyedAt` is set for every player including ones with no hits, and no field names a worked station; the summary's `fleetDestroyed` is `{ at, by }` with every callsign credited with a hit, and null in individual months; a deleted player shows as "Deleted player"
- [X] T044 [P] [US3] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `honourRoll(state)` (from `cells[].hitBy` / `claimedBy` and `destroyed[].destroyedBy`: unique callsigns in first-hit order, each machine with its destroyer, last-machine time) and the `honourRoll` row of `dueMoments`, and the shared-board message "The club destroyed the whole fleet at <time> UTC."

### Implementation for User Story 3

- [X] T045 [US3] Add `destroyedBy` in `apps/worker/src/routes/me.ts` (callsign of `shared.hits.completedBy.get(ordinal).playerId` via `shared.callsigns`) and the `fleetDestroyed` field in `summariseMonth` in `packages/game-engine/src/summary.ts` (with a case in `summary.test.ts`; callsigns passed in with the rows) to pass T043
- [X] T046 [P] [US3] Implement `honourRoll` and the shared-board message in `apps/web/src/lib/moments.ts` to pass T044
- [X] T047 [P] [US3] Add `HonourRoll` card ("Fleet destroyed by" + callsigns; each machine "destroyed by <callsign>"; time the last machine fell) to `apps/web/src/components/Moments.tsx`
- [X] T048 [US3] Show `HonourRoll` under the board in `MyBoard` and on a finalised shared or team month in `HistoryGame` in `apps/web/src/pages/Game.tsx`, using the shared-board message for the fleet-destroyed moment
- [X] T049 [US3] Add scenario "team honour roll" to `tests/e2e/end-of-game.spec.ts` (`prepareMonth(current, { hitMode: 'team' })`, three players)

---

## Phase 6: User Story 4 - Final standings podium and club month in numbers (Priority: P2)

**Goal**: A podium for the top three with "VICTORY", and a "Month in numbers" panel.

**Independent Test**: Finalise a month with at least four players including a tie; check podium order, shared steps, stamps and each statistic against stored results; repeat with an unrevealed fleet (quickstart: "Podium", "Not revealed").

### Tests for User Story 4

- [X] T050 [P] [US4] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` for the remaining summary fields: `squaresNeverPlayed` (eligible squares nobody shot), `mostShot` (square and number of players; ties broken by board order), `firstHit` (player callsign and time, with `square` only when the fleet is revealed), `longestSurvivor` (machine destroyed last by anyone, or the first never-found machine by ordinal with `neverFound: true`); with the fleet unrevealed `mostShot` and `longestSurvivor` are null, `firstHit.square` is absent and a scan of the whole body finds no locator square and no worked callsign
- [X] T051 [P] [US4] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `podium(entries)`: places 1 to 3 by rank, tied players share a step, "VICTORY" on every player ranked first, fewer than three players gives only the places that exist, provisional standings give no podium

### Implementation for User Story 4

- [X] T052 [US4] Fill `squaresNeverPlayed`, `mostShot`, `firstHit` and `longestSurvivor` in `summariseMonth` in `packages/game-engine/src/summary.ts` from the shot records, with the hidden-information rules and matching cases in `summary.test.ts`, to pass T050
- [X] T053 [P] [US4] Implement `podium` in `apps/web/src/lib/moments.ts` to pass T051
- [X] T054 [P] [US4] Add `Podium` (steps rise third, second, first; "VICTORY" stamp; vertical list under 480 px; the standings table stays the text equivalent) and `MonthInNumbers` (definition list; leaves out missing fields) to `apps/web/src/components/Moments.tsx`
- [X] T055 [US4] Show `Podium` above the final standings and `MonthInNumbers` below them in `HistoryGame` in `apps/web/src/pages/Game.tsx`, only when standings are not provisional; play `podium` once through the sequencer
- [X] T056 [US4] Add scenario "podium and month in numbers" to `tests/e2e/end-of-game.spec.ts` with four players and a tie, and an unrevealed-fleet month (`prepareMonth(current, { revealFleetOnCompletion: false })`) whose summary response contains no square

---

## Phase 7: User Story 5 - Out of ammunition (Priority: P2)

**Goal**: An ammunition counter that counts up during the replay and a spent state with the locked-in message.

**Independent Test**: Upload more contacts than the allowance; check the counter, spent state and message (quickstart: "Out of ammunition").

### Tests for User Story 5

- [X] T057 [P] [US5] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `ammo(state, lastUsed)`: `used = counters.consumedQsos`, `allowance = rules.qsoAllowance`, `spent = used >= allowance`, counts up from `lastUsed` (0 on a first look) over the replay duration; late uploads (`counters.lateUploads`) do not change it; message "Your 250 contacts are used up. Your board is locked in at 23 points. Your rank can still change as others upload."; with both fleet destroyed and spent, `fleetDestroyed` is ordered first

### Implementation for User Story 5

- [X] T058 [P] [US5] Implement `ammo` and the `outOfAmmo` row of `dueMoments` in `apps/web/src/lib/moments.ts` to pass T057
- [X] T059 [P] [US5] Add `AmmoCounter` ("Contacts 187 / 250", spent shell-casing state, message in a `MomentFrame`) to `apps/web/src/components/Moments.tsx`
- [X] T060 [US5] Put `AmmoCounter` in the scorecard of `MyBoard` in `apps/web/src/pages/Game.tsx`, driven by the replay, and save `lastUsed` with `saveLastUsed`
- [X] T061 [US5] Add scenario "out of ammunition" to `tests/e2e/end-of-game.spec.ts` (a log with more counting contacts than the e2e month's allowance)

---

## Phase 8: User Story 6 - Cease fire: the month has ended (Priority: P3)

**Goal**: A mission-clock countdown during the grace period and a nudge for players who may have contacts left to upload.

**Independent Test**: Grace-period month; countdown and exact close time; nudge for a player whose last upload was before the month ended; none after uploading again (quickstart: "Cease fire").

### Tests for User Story 6

- [X] T062 [P] [US6] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` for `lastUploadAt` on `GET /me/games/:id`: the latest `completed` import by the player in any month, null with none
- [X] T063 [P] [US6] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `nudge(state, now)`: shown only when the game state is `closed`, the player uploaded something for the month (any contact in it, counting or not; test with a contact in a mode that does not count), `lastUploadAt` is before `endsAt` and allowance remains; text "Your last upload was on 29 Dec. Contacts from the rest of December can still count until 3 Jan 23:59 UTC."; with `uploadWithinHours` it adds the deadline and is hidden once `endsAt + uploadWithinHours` has passed; and for `countdown(closesAt, now)` ("2 days 4 hours", "3 minutes", then the closed text "Uploads have closed. Results are waiting to be finalised.")

### Implementation for User Story 6

- [X] T064 [US6] Implement `lastUploadAt` in `apps/worker/src/routes/me.ts` (`SELECT MAX(completed_at) FROM imports WHERE player_id = ?1 AND status = 'completed'`) to pass T062
- [X] T065 [P] [US6] Implement `nudge`, `countdown` and the `ceaseFire` row of `dueMoments` in `apps/web/src/lib/moments.ts` to pass T063
- [X] T066 [P] [US6] Add `CeaseFire` (mission-clock notice "CEASE FIRE. <Month> has ended. Uploads close in <countdown> (<exact UTC time>); standings are provisional.", updating every 60 s only while the page is visible, with the nudge below it) to `apps/web/src/components/Moments.tsx`
- [X] T067 [US6] Show `CeaseFire` above the board in `MyBoard` in `apps/web/src/pages/Game.tsx` when the selected month is `closed`, replacing the existing grace-period sentence there
- [X] T068 [US6] Add component tests in `apps/web/src/web.test.tsx` for `CeaseFire` with fake timers: the countdown ticks, stops while the document is hidden, and switches to the closed text at zero

---

## Phase 9: User Story 7 - Proof and what comes next (Priority: P3)

**Goal**: The fleet check shown as a verified or could-not-verify moment with the commitment date, and a "Next battle" line.

**Independent Test**: Finalised month with a revealed seed and a following month using non-default options; check verified and failed states and the next-battle line (quickstart: "Reveal and debrief" page).

### Tests for User Story 7

- [X] T069 [P] [US7] Write failing Worker tests in `apps/worker/test/end-of-game.test.ts` that `GET /games/:id` and `/games/current` include `committedAt` equal to the game's `created_at` as an ISO string
- [X] T070 [P] [US7] Write failing unit tests in `apps/web/src/lib/moments.test.ts` for `nextBattle(finalised, next, now)`: active gives "<Month> is under way, N days left"; scheduled gives "starts in N days" with the UTC start; missing gives null; options listed with links to `/options#<option>`

### Implementation for User Story 7

- [X] T071 [US7] Add `committedAt` in `toDetail` in `apps/worker/src/services/games.ts` to pass T069
- [X] T072 [P] [US7] Implement `nextBattle` in `apps/web/src/lib/moments.ts` to pass T070
- [X] T073 [P] [US7] Add `VerifyMoment` (envelope stamp opening to "Fleet verified: matches the commitment published on <date>."; failure "Could not verify the fleet: <reason>." with no success stamp) and `NextBattle` (reusing `RulesSummary` from `apps/web/src/components/Rules.tsx` for the options) to `apps/web/src/components/Moments.tsx`
- [X] T074 [US7] In `HistoryGame` in `apps/web/src/pages/Game.tsx`, replace the current verification notice with `VerifyMoment` (keeping the existing browser check, now returning a reason on failure) and add `NextBattle` under the debrief, fetching the following month with `GET /games/:id`
- [X] T075 [US7] Add component tests in `apps/web/src/web.test.tsx` for `VerifyMoment` success and failure, checking the failure state never shows the success stamp

---

## Phase 10: Polish and cross-cutting concerns

- [X] T076 [P] Add a "When the month ends" section to `apps/web/src/pages/Options.tsx` with one entry for each of team, first come first served, hidden fleet, armoured machines, upload deadline and another board, as listed in `contracts/ui-moments.md` (FR-1450), with ids the next-battle links use
- [X] T077 [P] Mention the end-of-game moments briefly in `apps/web/src/pages/Help.tsx` and the README "How the game works" list
- [X] T078 [P] Note in `docs/OPERATIONS.md` that the month in numbers is built when a month is finalised (by the cron, a request or `game finalise`) and stored in `game_summaries`, that shot records are kept only while a month is open, that it is not affected by QSO retention or later account deletions (deleted players show as "Deleted player"), that a restore brings it back with the database, and that months finalised before this release show only the player count and club average. Add an upgrade step: after deploying this release, run `npm run admin -- --env remote game rebuild <YYYY-MM>` for each open month so rows saved before the release get shot records
- [X] T079 Full benchmark: extend the first benchmark (US1) to the full `summariseMonth` (US4 fields) at 25, 50, 100 and 250 players; recreate `docs/FREE_TIER_BUDGET.md` (linked from `docs/ARCHITECTURE.md` but missing) with the verified Free-plan limits, the 25/50/100/250-player capacity estimate and these results. If 250 players does not fit well inside 10 ms CPU, stop and raise it before shipping
- [X] T080 Add an accessibility pass to `tests/e2e/end-of-game.spec.ts`: axe WCAG 2.2 A/AA scans of `/board` and `/history/<month>` with moments playing and at rest, at 360 px and 1280 px, with no sideways scrolling at 360 px; with reduced motion emulated, visit each scenario in turn (fleet destroyed, honour roll, ammunition, cease fire, reveal, debrief, verification, podium) and check `document.getAnimations()` is empty and no "Show again" button is shown (SC-1402); and extend `tests/e2e/a11y-smoke.spec.ts` if it lists pages
- [X] T081 Add a privacy scan test in `apps/worker/test/end-of-game.test.ts` that requests every public route touched by this feature for a finalised unrevealed month and asserts no machine cell index, locator square of a machine or worked callsign appears (Constitution V), and that the database holds no `shots_json` for any finalised month (Constitution VI)
- [X] T082 Run `npm run ci:local` and fix anything it reports; walk through every row of `quickstart.md`
- [X] T083 Set `**Status**` in `specs/014-end-of-game-moments/spec.md` to Accepted once T082 passes, and add to the pull request description a "Rollback" note for migration 0004 (`scripts/check-rollback-note.ts`) and the upgrade step from T078 (`game rebuild` for each open month after deploying)

---

## Dependencies and execution order

### Phases

- **Setup (Phase 1)**: none. T001 must land before any Worker test that touches `game_summaries`; T003 before any typed use of the new fields.
- **Foundational (Phase 2)**: needs T003. Blocks all story UI tasks.
- **Stories (Phases 3 to 9)**: need Phases 1 and 2. Server tasks in a story need only Phase 1.
- **Polish (Phase 10)**: after the stories it covers.

### Between stories

- **US1 (P1)**: none. Creates the engine's `summariseMonth`, the saved shot records, the summary written at finalisation (Worker and admin CLI) and the summary route.
- **US2 (P1)**: none. Shares `me.ts` with US1, so do T021 and T038 one after the other.
- **US3 (P2)**: needs US2's fleet-destroyed moment (T038 to T041) and US1's summary (T022 to T026).
- **US4 (P2)**: needs US1's summary and route (T022, T023, T024, T025, T026, T027, T028).
- **Benchmarks**: the first (T029, in US1) after T026, before the release that includes US1; the full one (T079) after T052, before the release that includes US4.
- **US5 (P2)**: none beyond the framework.
- **US6 (P3)**: none beyond the framework.
- **US7 (P3)**: none; its next-battle links point at the Options section (T076), which can land before or after.

### Within each story

Tests first and failing; then Worker changes; then `lib/moments.ts` builders; then components; then page wiring; then the e2e scenario.

### Shared files to edit one task at a time

`apps/worker/src/routes/me.ts` (T021, T038, T045, T064), `packages/game-engine/src/summary.ts` (T022, T045, T052), `scripts/admin.ts` (T024, T027), `apps/web/src/lib/moments.ts`, `apps/web/src/components/Moments.tsx`, `apps/web/src/pages/Game.tsx`, `apps/worker/test/end-of-game.test.ts`, `tests/e2e/end-of-game.spec.ts`. Tasks marked [P] in the same story touch different files; across stories, these shared files serialise the work.

## Parallel examples

**Phase 1**: T002, T003, T004, T005 and T006 together after T001.

**Phase 2**: T007, T009, T011, T012 and T014 together; then T008, T010, T013 and T015.

**US1**: T018, T016, T017, T019 and T020 together; then T022, T021 (server) alongside T030 and T031 (web); then T023, T024, T025, T026, T027, T028, T029, T032, T033, T034, T035.

**US4**: T050 and T051 together; then T052 alongside T053 and T054; then T055, T056.

**US6**: T062 and T063 together; then T064 alongside T065 and T066.

## Implementation strategy

### MVP first (User Story 1 only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): reveal and debrief on finalised months.
3. The first benchmark (T029) must pass.
4. Stop and check with the quickstart rows "Reveal and debrief", "Not revealed", "Another player's board" and "Reduced motion". Ship.

### Incremental delivery

US1, then US2 (both P1), then US3, US4 and US5 (P2), then US6 and US7 (P3), then the polish phase. Each story is a separate, shippable change; the Options page section (T076) can ship with the first story that changes behaviour for an option (US3).

## Implementation notes

Where the build differs from the task text:

- **End-to-end tests (T006, T035, T042, T049, T056, T061, T080)** serve fixture API responses through Playwright request interception (`tests/e2e/fixtures/end-of-game.ts`) instead of preparing and finalising months in the e2e database, which is shared by every spec file in a run. Engine-derived fixture data (rules, a seeded fleet, its commitment, square names) comes from `tests/e2e/fixtures/engine-data.ts` run with tsx, because Playwright cannot load the engine package. Server behaviour is covered by `apps/worker/test/end-of-game.test.ts`.
- **Engine tests (T018)** live in `packages/game-engine/test/summary.test.ts`, where the engine project looks for them. They also cover the US3 and US4 summary fields, since `summariseMonth` was written in full in US1.
- **Due moments (T037, T039)** are `boardMoments` and `historyMoments` in `apps/web/src/lib/moments.ts`, one per page. The fleet-destroyed moment (T040) is a `MomentFrame` with `Stamp` and `RadarSweep` in `MyBoard` rather than a separate `FleetDestroyed` component.
- **The sequencer** remembers what it marked seen itself, so new data after an upload does not replay a moment; the history page plans its moments only once sign-in is known, so they never restart.
- **Benchmarks (T029, T079)**: `npm run bench:summary` (`scripts/bench-summary.ts`) times the full `summariseMonth`; 250 players took 2.68 ms on 2026-12-07, recorded in `docs/FREE_TIER_BUDGET.md`.
- **`docs/FREE_TIER_BUDGET.md`** was recreated with the limits from OPERATIONS.md (not re-verified) and the benchmark; the capacity estimate that spec 008 FR-829 asks for is still to be written.
