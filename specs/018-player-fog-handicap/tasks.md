---

description: "Task list for 018 fog handicap for individual players"
---

# Tasks: Fog handicap for individual players

**Input**: Design documents from `/specs/018-player-fog-handicap/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api-changes.md](contracts/api-changes.md), [contracts/admin-cli.md](contracts/admin-cli.md), [contracts/ui-handicap.md](contracts/ui-handicap.md), [quickstart.md](quickstart.md)

**Tests**: Included. The constitution (V and VII) requires test-first work and tests proving that hidden information is not disclosed. Research R10 lists the tests. Within each story, write the tests first and see them fail.

**Organization**: Tasks are grouped by user story so each story can be built, tested and shipped on its own. US1 to US4 are as in spec.md: US1 playing blind, US2 the leaderboard, US3 the fog lifting, US4 organiser commands and explanations.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to

## Path conventions

Monorepo: `packages/shared/src`, `apps/worker/src`, `apps/worker/test`, `apps/web/src`, `scripts/`, `scripts/test/`, `migrations/`, `tests/e2e/`, `docs/`.

## Rules that apply to every task

- No em dashes in any user-facing text, docs, comments or commit messages; use "-" or rewrite.
- A handicap never changes a result: never pass a handicap into `scorePlayer`, `playerBoard`, `rankResults` for final ranks, or any `game_results` write other than the finalise snapshot (FR-1802). Handicaps only decide what is sent.
- With no handicap set, every response must be byte-identical to today apart from the new `handicap: null` fields (SC-1804). Every new branch is guarded by a non-null handicap.
- Spec 017's fog code is reused, not copied: `fogPlayerState`, `fogLeaderboard`'s withheld-entry shape, `thickFogBoard`, `unmaskBoard`, and the web's fog rendering.
- "Effective fog" means `effectiveFog(g, rules, handicap)` = the stronger of `fogMode(g, rules)` and the player's handicap, and none once `g.finalised_at !== null` (research R3).
- Run vitest from PowerShell (or a shell that reports the drive as `L:`): from Git Bash the lowercase `l:` path loads vitest twice and every file fails with "Cannot read properties of undefined (reading 'config')".

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: The stored handicap and the types every story uses.

- [X] T001 Create `migrations/0007_fog_handicap.sql` with the header comment style of `migrations/0006_certificates.sql` (what, why, cost, rollback): `ALTER TABLE players ADD COLUMN fog_handicap TEXT CHECK (fog_handicap IN ('fog', 'thick'));` (`NULL`: none), `ALTER TABLE players ADD COLUMN fog_handicap_set_at INTEGER;` (epoch ms, `NULL` when none), `ALTER TABLE game_results ADD COLUMN fog_handicap TEXT;` ("The handicap in force when the month was finalised; written once by the finalise statement"). Rollback comment per research R2: remove every handicap with `player handicap <call> none`, then a later migration drops the three columns; no result depends on them. Run `npm run migrations:check`
- [X] T002 [P] In `packages/shared/src/api.ts`: add `export type FogHandicap = FogMode` with the comment "A player's fog handicap (spec 018): 017's strengths, applied to one player."; add `handicap: FogHandicap | null` to `PlayerGameState` ("The player's fog handicap for this month (spec 018): their current one while the month is open, the one in force at finalisation afterwards. Null: none."), `LeaderboardEntry` ("Shown as a badge (FR-1809). Live months: current; finalised months: at finalisation."), `PublicPlayerBoard` and `CertificateResponse` ("From the finalisation snapshot."); add `fogHandicap: FogHandicap | null` to `Principal` ("The signed-in player's current fog handicap, so pages drawn from public data can fog the board (spec 018)."). Fix the typecheck errors by sending `handicap: null` everywhere for now (no behaviour change). Run `npm run typecheck` until clean
- [X] T003 [P] Add to `apps/worker/test/helpers.ts`: `export async function setHandicap(callsign: string, handicap: 'fog' | 'thick' | null, now = NOV_15): Promise<void>` that updates `players.fog_handicap` and `fog_handicap_set_at` (`now`, epoch seconds, when set; `NULL` when cleared) for the base callsign through `env.DB`; also move the mulberry32 `random(seed)` generator from `packages/game-engine/test/fog.test.ts` into a shared export `seededRandom(seed)` in `apps/worker/test/helpers.ts` (keep the engine test's copy as it is) for the property check in T024

**Checkpoint**: `npm run typecheck` and `npm test` pass; nothing behaves differently yet.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: The Worker can work out a player's effective fog, and organisers can set a handicap. Every story needs both.

- [X] T004 Write failing unit tests in `apps/worker/test/handicap.test.ts`, block "effective fog", for the functions of T005, covering every row of the table in data-model.md "Fog handicap (derived types)": `strongerFog(null, null) === null`, `strongerFog('fog', 'thick') === 'thick'`, `strongerFog('thick', 'fog') === 'thick'`, `strongerFog('fog', null) === 'fog'`; `handicapFog` returns the handicap while `finalised_at === null` and `null` after; `effectiveFog` for month none/fog/thick crossed with handicap none/fog/thick, open and finalised
- [X] T005 In `apps/worker/src/services/fog.ts` add, with doc comments from data-model.md: `strongerFog(a, b)` (thick beats fog beats none), `handicapFog(g: Pick<GameRow, 'finalised_at'>, handicap: FogHandicap | null)` and `effectiveFog(g: GameRow, rules: GameRules, handicap: FogHandicap | null)` (uses `fogMode` from `services/games.ts`). Pass T004
- [X] T006 In `apps/worker/src/services/games.ts`: give `toDetail` an optional last parameter `fog?: FogMode | null` that overrides `fogMode(g, rules)` for `detail.fog`, `rules.mask` (`null` when set) and `rulesHash` (`null` when set), so the `/me` routes can build the game detail for one viewer. Callers that pass nothing are unchanged (add a test to `apps/worker/test/handicap.test.ts` that `toDetail(g, now)` is deep-equal before and after this change for an unfogged month)
- [X] T007 [P] Write failing tests in `scripts/test/integration.test.ts` (same local-D1 setup as the existing `player suspend` tests) for `player handicap` per contracts/admin-cli.md: set `thick` with `--note`, change to `fog`, set the same value again (message "already has", no audit row), `none` (removed), an unknown callsign (`PLAYER_NOT_FOUND`), a deleted callsign (`PLAYER_NOT_FOUND`), the value `light` (refused with the hint `A handicap is "fog", "thick" or "none", e.g. player handicap M0ABC thick.`), an alias resolving to its player (*changed during implementation*: a deleted callsign gives `PLAYER_DELETED` like `player suspend`, a bad or missing strength is a usage error (exit 2), and aliases are not resolved, since no `player` command resolves them); audit rows `player.handicap_set` with `{ playerId, from, to, note }` and `player.handicap_removed`; `players.fog_handicap_set_at` set to the run's time and cleared on `none`
- [X] T008 [P] In `scripts/admin.ts` `cmdPlayer`: add `case 'handicap'` calling a new `setHandicap(ctx, call, value)` that resolves the callsign with `findPlayer` (refusing deleted players with `PLAYER_NOT_FOUND`), validates `fog|thick|none`, writes `fog_handicap` and `fog_handicap_set_at` and the audit row in one batch with `note(ctx)`, and prints the messages in contracts/admin-cli.md; add `handicap <CALL> fog|thick|none` to the `usage(...)` string of the `player` group. Pass T007

**Checkpoint**: organisers can set a handicap; the Worker can compute a player's effective fog but no route uses it yet.

---

## Phase 3: User Story 1 - A strong player plays the month blind (Priority: P1) 🎯 MVP

**Goal**: a handicapped player's own board, counters and rank follow their effective fog; everyone else's own view is unchanged.

**Independent Test**: in a normal month, handicap A thick and B fog, upload contacts for A, B and C that hit and miss, and check A's and B's `/me` routes, rebuild and export: A sees no result, B sees no mask, C is unchanged (quickstart steps 1 to 4, 6).

### Tests for User Story 1

- [X] T009 [P] [US1] Add failing tests to `apps/worker/test/handicap.test.ts`, block "own view" (prepare a month on a mask with `'0'` cells, e.g. the engine's `DEFAULT_MASK`, with `secretFleet` to place contacts on known machine squares; players A thick, B fog, C none via `setHandicap`): A's `GET /me/games/2026-11` has `handicap: 'thick'`, `game.fog: 'thick'`, `game.rules.mask: null`, `game.rulesHash: null`, cells only `'fired'`/`'unplayed'`, the thick-fog counters and withheld fields exactly as spec 017's thick month gives them (compare with the same contacts in a thick-fog month, with `game` and `handicap` left out); B's has `handicap: 'fog'`, `game.fog: 'fog'`, `game.rules.mask: null`, `game.rulesHash: null`, every `cells[].blocked === false`, and hits, counters and score equal to the same contacts unhandicapped; C's is byte-identical to the same month with no handicap set, apart from `handicap: null` and `rank` (ranks are checked in US2, T018); A's `POST /me/games/2026-11/rebuild` returns `score: null`, B's and C's the score; A's `GET /me/export` has no `results[]` row for the game and the thick-fog note, B's and C's have it; in a month with `fog: 'fog'`, A gets thick and B gets fog; in a month with `fog: 'thick'`, all three get thick; `GET /auth/me` as A has `principal.fogHandicap: 'thick'`, as B `'fog'`, as C `null`, and signed out `principal: null` with a body otherwise identical to radio-kit's
- [X] T010 [P] [US1] Add failing tests to `apps/worker/test/handicap.test.ts`, block "team and shared" (FR-1808): in a `hitMode: 'team'` month and a `hitMode: 'shared'` month, C's `/me` board shows A's hits with `claimedBy`/`hitBy` naming A exactly as with no handicap; A's board shows no `hit`, `destroyed`, `claimedBy` or `hitBy`, and a contact of A's that was too late shows as `'fired'`
- [X] T011 [P] [US1] Add failing tests to `apps/web/src/web.test.tsx`: a Board for `PlayerGameState` with `handicap: 'thick'`, `game.fog: 'thick'` and no month fog shows the status line "You are playing under a thick fog handicap: the map, the deployable squares and all your results are hidden until the results are final on {date}."; with `handicap: 'fog'` the fog-handicap line from contracts/ui-handicap.md; with month `fog: 'fog'` and `handicap: 'thick'` the thick handicap line; with month `fog: 'thick'` and any handicap, 017's thick line followed by "You also have a {thick} fog handicap."; the score panel line "You are playing under a thick fog handicap: your points, hits and rank are revealed when the results are final." replaces 017's thick-month sentence when the handicap decides the strength; the board heading shows the handicap badge; the live heatmap listens to every square for a handicapped player in a month without fog (as the existing test "without a mask no square is blocked, so the live heatmap listens to every square" does: the `/me` game has `rules.mask: null`, so `emptyCells` gives no blocked square, and the rendered Board's cells include no `cell--blocked`); the Welcome page (`apps/web/src/pages/Welcome.tsx`) with `principal.fogHandicap: 'fog'` and a current game without fog draws its board with class `board--fog`, no map layer, no `cell--blocked` class and the fog-handicap status line, and with `principal: null` or `fogHandicap: null` draws it as today (*changed during implementation*: the Welcome page needs the full app state, so its logic is the pure helper `handicapView(game, handicap)` in `apps/web/src/lib/rules.ts`, which the test checks together with a Board drawn from its result; the score panel sentence is the pure `thickFogScoreText` in `apps/web/src/pages/Game.tsx`)

### Implementation for User Story 1

- [X] T012 [US1] In `apps/worker/src/routes/me.ts` `myGame`: read the player's handicap with no new query by changing the `recalculated_at` read to `SELECT p.fog_handicap AS handicap, r.recalculated_at, r.fog_handicap AS final_handicap FROM players p LEFT JOIN game_results r ON r.player_id = p.id AND r.game_id = ?1 WHERE p.id = ?2`; the month's handicap is `final_handicap` once `g.finalised_at !== null`, else `handicap`; compute `fog = effectiveFog(g, sc.rules, handicap)`; build `game` with `toDetail(g, c.now, rulesChanges, fog)`; pass `fog` to `fogPlayerState` in place of `fogMode(g, sc.rules)`; send `handicap`. Pass T009 (own view) and T010
- [X] T013 [US1] In `apps/worker/src/routes/me.ts`: in `exportData`, add `fog_handicap` to the existing `SELECT callsign, status, created_at, deletion_requested_at FROM players WHERE id = ?1` and replace the `fogMode(...) !== 'thick'` filter with `effectiveFog(...) !== 'thick'`; in `rebuild`, add one read `SELECT fog_handicap FROM players WHERE id = ?1` before the response (the route has no players read today) and replace `fogMode(g, sc.rules) === 'thick'` with `effectiveFog(g, sc.rules, handicap) === 'thick'`. In `apps/worker/src/routes/auth.ts`, replace `router.get('/auth/me', auth.me)` with a handler that calls `auth.me(c)`, and when the JSON body has a `principal`, adds `fogHandicap` from `SELECT fog_handicap FROM players WHERE id = ?1` (keeping the response's status and headers). Pass the rebuild, export and `/auth/me` parts of T009
- [X] T014 [P] [US1] Create `apps/web/src/components/HandicapBadge.tsx`: `HandicapBadge({ handicap }: { handicap: FogHandicap })` renders a decorative fog symbol (`aria-hidden`, an inline SVG like the cell symbols) and the text "Fog handicap" or "Thick fog handicap", with the existing `InfoTip` saying "This player plays under a {thick} fog handicap set by the organisers: {what it hides}." (contracts/ui-handicap.md); add `.handicap-badge` styles to `apps/web/src/styles.css` using existing tokens only
- [X] T015 [US1] In `apps/web/src/components/Board.tsx`: take `handicap: FogHandicap | null` (passed from `apps/web/src/pages/Game.tsx` with `data.handicap`); `fogStatusText` chooses the handicap lines from contracts/ui-handicap.md when the handicap decides the strength (`handicap` set and the month's own fog weaker or absent), and appends "You also have a {thick} fog handicap." when the month's own fog is the same or stronger; render `HandicapBadge` by the board caption. Pass T011
- [X] T016 [US1] In `apps/web/src/pages/Game.tsx`: pass `handicap` to the Board; the score panel sentence per contracts/ui-handicap.md when `data.handicap === 'thick'` and the month is not itself in thick fog. In `apps/web/src/pages/Welcome.tsx`: when `principal?.fogHandicap` is set and the current game is not finalised, draw the board with `fog` set to the stronger of `currentGame.fog` and the handicap, `rules` with `mask: null`, and `handicap` passed to the Board, per contracts/ui-handicap.md "Welcome page". Pass T011
- [X] T017 [P] [US1] Add failing then passing pairs to `apps/web/src/contrast.test.ts`: the badge text and symbol against the panel and board backgrounds they sit on, 4.5:1 for text and 3:1 for the symbol (*changed during implementation*: the badge has its own background, so the test reads the `.handicap-badge` and `.handicap-badge__sym` rules from `styles.css` and checks their tokens against that background, so a style edit cannot drift)

**Checkpoint**: a handicapped player plays blind on their own board; nothing else changes yet. The leaderboard still shows a thick-handicapped player's score, so do not offer the thick handicap to players before US2 ships.

---

## Phase 4: User Story 2 - The leaderboard stays fair and open (Priority: P1)

**Goal**: thick-handicapped rows are withheld for every viewer, the others are ranked among themselves, every handicap has a badge.

**Independent Test**: with a thick-handicapped player whose score would rank first, the leaderboard (anonymous, as that player, as another player) shows them unranked with shots fired only, ranks the others 1, 2, 3, and nothing anywhere reveals the hidden score; responses are byte-identical for two fleets (quickstart step 5, research R10).

### Tests for User Story 2

- [X] T018 [P] [US2] Add failing tests to `apps/worker/test/handicap.test.ts`, block "leaderboard": `GET /games/2026-11/leaderboard` anonymously, as A, B and C gives the same body; A's entry has `handicap: 'thick'`, `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `qsosToFinalScore`, `lastScoringAt` `null`, `achievements: []`, `shotsFired` equal to A's `onBoardContacts`, `consumedQsos` as A's; B's and C's entries have their handicap (`'fog'`, `null`) and their results; the ranked entries come first and are ranked 1..n exactly as the same month with A's contacts removed (no gap, same order); withheld entries follow, sorted by callsign; `fogged` is `false`; C's `/me` `rank` equals C's leaderboard rank; in a month with `fog: 'thick'` every entry is withheld as in 017 and `handicap` is still present on each
- [X] T019 [P] [US2] Add the leak check to `apps/worker/test/handicap.test.ts`, block "nothing leaks" (SC-1801): collect every response of research R1 as A, B, C and anonymously; assert no response contains A's score, hits, machines destroyed, rank or achievements (as JSON values on A's entries and as A's own `/me` fields), and no response to A contains `"hit"`, `"destroyed"`, `machineName`, a mask `cells` string or a rules hash from a `/me` route; then move the fleet to a different placement (as 017's `fog.test.ts` does) with A's contacts unchanged and assert that A's own responses (`/me/games/2026-11`, rebuild, export) are byte-identical, and that A's leaderboard entry and the list of withheld entries are deep-equal. Do not compare the whole leaderboard: B's and C's scores and ranks rightly change with the fleet *Changed during implementation*: the "two fleets" are made by moving every machine to squares nobody fired at and rebuilding; A's own responses and A's withheld row must not change.
- [X] T020 [P] [US2] Add failing tests to `apps/web/src/web.test.tsx`: the leaderboard table renders entries with `handicap` set with a `HandicapBadge` by the callsign; entries with `rank: null` and `handicap: 'thick'` (with `fogged: false`) render in a separate `<tbody>` under the heading "In the fog", with "Hidden in the fog" in the score column and no rank, after the ranked rows; the caption "Players with a thick fog handicap are not ranked until the results are final on {date}." shows only when such a row exists; with `fogged: true` the 017 thick-fog table is unchanged apart from the badges; the podium and honour roll in `apps/web/src/lib/moments.ts` ignore withheld entries *Changed during implementation*: the withheld row shows "Hidden in the fog ({n} shots fired)" in one cell across the Points, Shots, Hits and Destroyed columns, so shots fired (contacts on the board) is not mistaken for the Shots column (different squares).

### Implementation for User Story 2

- [X] T021 [US2] In `apps/worker/src/routes/games.ts` `leaderboardEntries`: select `p.fog_handicap` and `r.fog_handicap AS final_handicap` in the existing query; finalised months set `handicap` from `final_handicap` and are otherwise unchanged; live months split the active rows into withheld (`p.fog_handicap === 'thick'`) and ranked, rank only the ranked ones with `rankResults` as today, map withheld rows to an entry with `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `qsosToFinalScore`, `lastScoringAt` `null` and `achievements: []` (reuse the withheld-entry builder of `fogLeaderboard` in `apps/worker/src/services/fog.ts`, extracted as `withheldEntry(e)`), and return ranked entries followed by withheld ones sorted by upper-case callsign; every entry carries `handicap` (and `playerId`, as today, for `/me`). Pass T018 *Changed during implementation*: `StandingsEntry.rank` is now `number | null`; the certificate and public-board routes refuse an entry without a rank (they serve finalised months only). The spec 018 US1 test that compared B's view with and without A's handicap now ignores rank, since A is unranked while thick-handicapped.
- [X] T022 [US2] In `apps/worker/src/services/fog.ts` `fogLeaderboard`: keep each entry's `handicap` when the month itself is in thick fog. Pass the thick-month part of T018 and T019 *Changed during implementation*: `fogLeaderboard` also withholds every row without a rank (the thick-handicapped rows of a live month), using the extracted `withheldEntry`, and lists them after the ranked rows by callsign.
- [X] T023 [P] [US2] In `apps/web/src/pages/Game.tsx` `LeaderboardTable`: badges, the "In the fog" `<tbody>` with its heading, the caption, per contracts/ui-handicap.md. In `apps/web/src/lib/moments.ts`: `podium` and `honourRoll` skip entries with `rank === null`. Pass T020 *Changed during implementation*: `moments.ts` needed no change: `podium` runs only on final standings and stops at the first row without a rank, and the honour roll reads the player's own board, not the leaderboard. A test pins the podium behaviour.

**Checkpoint**: the thick handicap is real outside team and shared-hit months; it can be offered to players.

---

## Phase 5: User Story 3 - The fog lifts at the end of the month (Priority: P1)

**Goal**: at finalisation every handicapped player is ranked with everyone, their fog lifts once, and the badge stays on the standings and certificate.

**Independent Test**: finalise a month with a thick and a fog handicapped player; compare every result, rank, achievement and certificate with the same month without handicaps; the lift plays once (quickstart step 8).

### Tests for User Story 3

- [X] T024 [P] [US3] Add failing tests to `apps/worker/test/handicap.test.ts`, block "finalisation": inside the grace window (after `ends_at`, before `submission_closes_at`) every route is still handicapped; after finalising (pattern from `apps/worker/test/end-of-game.test.ts`), `game_results.fog_handicap` holds each player's handicap at that moment; `/me/games/2026-11` for A has `game.fog: null`, the mask, every result, `handicap: 'thick'`; the leaderboard ranks A, B and C together with `handicap` from the snapshot; `/games/2026-11/players/A` and `/games/2026-11/certificates/A` have `handicap: 'thick'`; then `setHandicap('A', null)` and the finalised month still reports `handicap: 'thick'` everywhere; property check (SC-1803, 50 seeds with `seededRandom` from `apps/worker/test/helpers.ts`, T003): for random contacts and a random set of handicaps, `final_rank`, `score`, `hits`, `machines_destroyed` and `achievements_json` of every row equal those of the same month finalised with no handicaps *Changed during implementation*: the property check uses twins: for each of 50 seeds two players send the same contacts and only one gets a random handicap (none, fog or thick); after finalisation the twins' rows must match. That compares "with a handicap" and "without" inside one month, in one finalisation.
- [X] T025 [P] [US3] Add failing tests to `apps/web/src/web.test.tsx`: `boardFogLift` in `apps/web/src/lib/rules.ts` returns a lift for a finalised game with no month fog when the player's `handicap` is set, with the handicap's strength; the Board's cleared line is "Your fog handicap has cleared. Here is what you hit." or "Your thick fog handicap has cleared. Here is what really happened." when the month had no fog of its own, and 017's line otherwise; the lift plays once per browser (`wm.fogCleared.<gameId>`); the Certificate view shows "Played under a fog handicap" / "Played under a thick fog handicap" under the placing, and nothing when `handicap` is null; the public player board view (`PlayerBoardPage` in `apps/web/src/pages/Game.tsx`) shows a `HandicapBadge` by the callsign when `PublicPlayerBoard.handicap` is set *Changed during implementation*: `boardFogLift(g, handicap)` returns `{ mode, gameId, handicap }`, where `handicap` is set only when the month had no fog of its own, and needs `finalisedAt` so a handicap never lifts before finalisation. The certificate line is tested on the shared layout (`apps/web/src/lib/certificate/layout.test.ts`), which draws the view, the PNG and the PDF. The public board badge comes from the Board's `handicap` prop, already covered by the US1 Board tests.
- [X] T026 [P] [US3] Create `tests/e2e/handicap.spec.ts` with fixture API responses in the style of `tests/e2e/fog.spec.ts` and `tests/e2e/fixtures/end-of-game.ts`: a thick-handicapped player's board shows the handicap status line, fog layers and "Fired" cells; the leaderboard shows the "In the fog" group and badges; after finalisation the fog lifts once with the handicap line and the certificate shows the handicap line; axe scan with no serious or critical violations on the handicapped board, the leaderboard with withheld rows, and the certificate

### Implementation for User Story 3

- [X] T027 [US3] In `apps/worker/src/services/games.ts` `maybeFinalise`: add `fog_handicap = (SELECT fog_handicap FROM players WHERE players.id = game_results.player_id)` to the existing finalise `UPDATE game_results SET final_rank = ..., display_callsign = ...` statement, so the snapshot costs no extra statement. Pass the snapshot part of T024
- [X] T028 [US3] In `apps/worker/src/routes/games.ts`: the public player board route and the certificate route select `r.fog_handicap` in the queries they already run and send it as `handicap`. Pass T024 *Changed during implementation*: no query change was needed: both routes take `handicap` from `leaderboardEntries`, which reads the snapshot `r.fog_handicap` for finalised months (T021).
- [X] T029 [P] [US3] In `apps/web/src/lib/rules.ts` `boardFogLift`: take the player's `handicap` as well and return `{ mode: strongerOf(g.rules.fog, handicap), gameId }` when either is set and `g.fog === null`; in `apps/web/src/components/Board.tsx` choose the cleared line per contracts/ui-handicap.md; in `apps/web/src/pages/Game.tsx` pass `data.handicap`, and render a `HandicapBadge` by the callsign in `PlayerBoardPage` when `handicap` is set *Changed during implementation*: the history page's own board for a month not yet final now draws from the player's own game (`mine.game`), so it carries the handicap fog too.
- [X] T030 [P] [US3] In `apps/web/src/pages/Certificate.tsx` (and the PDF and PNG renderers it uses): the handicap line under the placing. Pass T025 and T026 *Changed during implementation*: the line goes in `apps/web/src/lib/certificate/layout.ts`, the one layout behind the view, PNG and PDF, at the note's place under the placing; with a battle note as well, the two share the line. The details table gets a "Handicap" row.

**Checkpoint**: the whole month works end to end for handicapped players.

---

## Phase 6: User Story 4 - An organiser sets and removes a handicap (Priority: P2)

**Goal**: organisers can see who is handicapped, and every page that explains the game explains handicaps.

**Independent Test**: set, change, list and remove handicaps for several callsigns; check `player list --handicapped`, `player show`, the audit log, deletion, and the Help and Options pages (spec US4).

### Tests for User Story 4

- [X] T031 [P] [US4] Add failing tests to `scripts/test/integration.test.ts`: `player list --handicapped` lists only handicapped players with callsign, strength and set-at time (UTC), and combines with `--status suspended`; `player show <CALL>` prints `Handicap: thick fog (since <UTC time>)` or `Handicap: none` and includes `fogHandicap` in `--json`; `player delete <CALL>` clears `fog_handicap` and `fog_handicap_set_at`; `player suspend <CALL>` keeps them *Changed during implementation*: `player show` prints `Handicap: thick fog (since <UTC time>)` and returns `fogHandicap` and `fogHandicapSetAt` (ISO UTC) next to `player`.
- [X] T032 [P] [US4] Add failing tests to `apps/web/src/web.test.tsx`: the Options page has a "Player handicaps" section (id `player-handicaps`) after the month options with both strengths, the honour-based sentence for the fog handicap, the team and shared-hit sentence for the thick handicap, the combinations table of research R12 and the scenario "Give last month's winner a thick fog handicap: they fire blind while everyone else plays as usual."; the existing check that every `GameRules` key is in `OPTION_FOR_RULE` still passes (handicaps are not a rule and get no key) *Changed during implementation*: the section is the exported `PlayerHandicaps` component, rendered on its own in the test (the page needs the app state). `SCENARIOS` is exported for the scenario check.

### Implementation for User Story 4

- [X] T033 [P] [US4] In `scripts/admin.ts`: `player list` accepts `--handicapped` (filter `fog_handicap IS NOT NULL`, extra columns strength and set at); `player show` adds the Handicap line and `fogHandicap`/`fogHandicapSetAt` to its data; `deletePlayer` sets both columns to `NULL` in its existing batch. Pass T031 *Changed during implementation*: `player list --handicapped` shows the columns id, callsign, status, handicap, handicap_set_at, qsos and last_seen_at.
- [X] T034 [P] [US4] In `apps/web/src/pages/Options.tsx`: the "Player handicaps" section per contracts/ui-handicap.md and research R12 (not a `ROWS` entry and no `OPTION_FOR_RULE` key); link to it from the Fog row's text. Pass T032 *Changed during implementation*: the Fog row links to the section through a new optional `more` field of `Row`. The "When the month ends" and "Certificates" lists gained a "Fog handicap" entry each.
- [X] T035 [P] [US4] In `apps/web/src/pages/Help.tsx`: a "Fog handicap" paragraph in the Fog section: what it is, that organisers set it, that it never changes a score, that a plain fog handicap is honour-based, and that in team and shared-hit months others can still see a thick-handicapped player's hits *Changed during implementation*: an h3 "Fog handicap" (`#fog-handicap`) in the Fog section; a signed-in player with a handicap also reads "You have a (thick) fog handicap."
- [X] T036 [US4] Search `apps/web/src` and `apps/web/index.html` for the em dash (U+2014) and replace any with "-" Done: no em dash in `apps/web/src` or `apps/web/index.html`.

**Checkpoint**: organisers can run handicaps; players can read how they work.

---

## Phase 7: Polish & cross-cutting concerns

- [X] T037 [P] Write `docs/decisions/0028-fog-handicap.md` (context: strong players win by deduction; decision: per-player fog and thick fog from 017, stored on the player, lasting until removed, effective fog on `/me` routes, withheld leaderboard rows, finalisation snapshot; consequences: the fog handicap is honour-based, the thick handicap is partly honour-based in team and shared-hit months, unhandicapped live ranks leave thick-handicapped players out; alternatives: per-player ammunition, daily shot limits, score deductions, a handicap inside `rules_json`, private public routes (research R2, R3)) and add it to `docs/decisions/README.md`
- [X] T038 [P] `docs/OPERATIONS.md`: a "Fog handicaps" section beside the player commands: `player handicap`, `player list --handicapped`, `player show`, what each strength hides and from whom, and the migration 0007 rollback
- [X] T039 [P] `docs/ARCHITECTURE.md`: "Effective fog" in the fogged views paragraph, and the three new columns in the schema notes
- [X] T040 [P] `README.md`: a bullet after the "Optional rules" list: organisers can give individual players a fog or thick fog handicap
- [X] T041 [P] `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`: change-log entry for spec 018 with the fields from `specs/018-player-fog-handicap/contracts/api-changes.md`
- [X] T042 [P] `docs/TRACEABILITY.md`: FR-1801 to FR-1813 and SC-1801 to SC-1807 mapped to the tests in T004, T006, T007, T009, T010, T011, T017, T018, T019, T020, T024, T025, T026, T031, T032; run `npm run traceability`
- [X] T043 Mark `specs/018-player-fog-handicap/spec.md` Status "Implemented" and note any change made during implementation in the affected task, as "*changed during implementation*"
- [X] T044 Run the full gate from PowerShell: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e`, `npm run migrations:check`; then the quickstart by hand, including the devtools check (quickstart step 6) and the team month (step 9). In the pull request, fill in the template's Rollback section from research R2 (migration 0007: remove every handicap, then a later migration drops the three columns), which CI requires for a change to `migrations/` *Changed during implementation*: run on 2026-12-12: `npm test` 720 passed, `npm run test:e2e` 49 passed, typecheck, lint, build, `migrations:check` and `format:check` clean. The quickstart's devtools check (step 6) and team month (step 9) are covered by the Worker leak test and the FR-1808 test rather than walked by hand. The pull request's Rollback section is still to be written when the pull request is opened.

---

## Dependencies & execution order

### Phase dependencies

- **Setup (Phase 1)**: none. T002 and T003 can run beside T001.
- **Foundational (Phase 2)**: needs Phase 1. Blocks all stories (every story needs `effectiveFog`, and hand testing needs `player handicap`).
- **US1 (Phase 3)**: needs Phase 2.
- **US2 (Phase 4)**: needs Phase 2. Independent of US1 in the Worker; the web badge (T014) is shared, so do T014 first if US2 starts before US1. US2 must ship before the thick handicap is offered to players (US1 checkpoint).
- **US3 (Phase 5)**: needs US1 (`handicap` in `/me`) and US2 (leaderboard `handicap`).
- **US4 (Phase 6)**: needs only Phase 2; can run beside US1 to US3.
- **Polish (Phase 7)**: after the stories it documents.

### Within each story

Tests first and failing, then Worker, then web.

### Parallel opportunities

- Phase 1: T002 and T003 beside T001.
- Phase 2: T007 and T008 beside T004 to T006.
- US1: T009, T010, T011 together; T014 and T017 beside T012 and T013.
- US2: T018, T019, T020 together; T023 beside T021 and T022.
- US3: T024, T025, T026 together; T029 and T030 beside T027 and T028.
- US4: T031 to T035 in parallel.
- Polish: T037 to T042 in parallel.

## Parallel example: User Story 2

```text
# Tests first, together:
T018 apps/worker/test/handicap.test.ts   (leaderboard: withheld rows, ranks without them, badges)
T019 apps/worker/test/handicap.test.ts   (nothing leaks: four viewers, byte-identical for two fleets)
T020 apps/web/src/web.test.tsx           ("In the fog" group, badges, caption, podium)

# Then, beside each other:
T021 + T022 Worker (routes/games.ts, services/fog.ts)
T023 Web (pages/Game.tsx, lib/moments.ts)
```

## Implementation strategy

### MVP first (User Story 1 and User Story 2)

1. Phase 1 and Phase 2: the column, the types, `effectiveFog`, `player handicap`.
2. Phase 3: handicapped players' own views.
3. Phase 4: the leaderboard. US1 alone would leave a thick-handicapped player's score readable on the public leaderboard, so the MVP is US1 plus US2.
4. **Stop and validate**: run the leak test and quickstart steps 1 to 7. Ship it.

### Incremental delivery

1. MVP (US1 + US2) as above.
2. US3 (fog lifting): the snapshot, the reveal, the certificate line, end-to-end tests across finalisation.
3. US4 and Polish: listing and show commands, Help and Options, docs, ADR. The Options page must be done before handicaps are announced to players.
