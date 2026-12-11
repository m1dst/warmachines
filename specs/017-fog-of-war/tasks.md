---

description: "Task list for 017 fog and thick fog"
---

# Tasks: Fog and thick fog

**Input**: Design documents from `/specs/017-fog-of-war/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api-changes.md](contracts/api-changes.md), [contracts/ui-fog.md](contracts/ui-fog.md), [quickstart.md](quickstart.md)

**Tests**: Included. The constitution (V and VII) requires test-first work and tests proving that hidden information is not disclosed. Research R9 lists the tests. Within each story, write the tests first and see them fail.

**Organization**: Tasks are grouped by user story so each story can be built, tested and shipped on its own. US1 to US4 are as in spec.md: US1 fog, US2 thick fog, US3 clearing, US4 organiser and explanations.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to

## Path conventions

Monorepo: `packages/game-engine/src`, `packages/game-engine/test`, `packages/shared/src`, `apps/worker/src`, `apps/worker/test`, `apps/web/src`, `scripts/`, `tests/e2e/`, `docs/`.

## Rules that apply to every task

- No em dashes in any user-facing text, docs, comments or commit messages; use "-" or rewrite.
- Scoring never changes: never pass `fog` into `scorePlayer`, `playerBoard` or ranking. Fogging happens only on what is sent (FR-1702).
- A month without `fog` must give byte-identical responses to today (SC-1704). Every new branch is guarded by `fogMode(...) !== null`.
- Fog colours use only the gunmetal and camo tokens in `apps/web/src/styles.css` `:root`; no inline styles (CSP `style-src 'self'`).
- "Fogged" means `fogMode(g, rules) !== null`, i.e. `rules.fog` is set and `g.finalised_at === null` (research R3).

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: The rules field and the types every story uses.

- [X] T001 Add to `GameRules` in `packages/shared/src/api.ts`: `fog?: 'fog' | 'thick'` with the doc comment "Fog (spec 017, ADR-0027): until the month is finalised, the map and the mask are not sent. 'thick' also withholds every result (hits, scores, ranks). Absent means no fog."; add `export type FogMode = 'fog' | 'thick'`; add `export type PublicGameRules = Omit<GameRules, 'mask'> & { /** Null while fog is in force (spec 017). */ mask: EligibilityMask | null }`; change `GameDetail.rules` to `PublicGameRules`; add `GameDetail.fog: FogMode | null` ("The fog in force now, or null (none, or cleared)"); extend the `rulesHash` comment to "Null while a hidden fleet is secret or fog is in force"
- [X] T002 Fix every typecheck error from T001's `PublicGameRules` in the web app without changing behaviour for unfogged months: `emptyCells` in `apps/web/src/components/Board.tsx` gives `blocked: rules.mask ? rules.mask.cells[index] !== '1' : false`; components typed `GameRules` that receive `GameDetail.rules` take `PublicGameRules` (Board, Rules, Help, Options, moments `notableOptions`). Run `npm run typecheck` until clean
- [X] T003 [P] Write failing tests in `packages/game-engine/test/defaults.test.ts` (or a new `packages/game-engine/test/fog.test.ts` block "rules"): `validateRules` accepts `fog` absent, `'fog'` and `'thick'`; rejects `true`, `'light'`, `''` and `1` with `RulesError('fog must be "fog" or "thick"')`; `RULES_VERSION` is `'1.6.0'`; `ENGINE_VERSION` unchanged
- [X] T004 Implement in `packages/game-engine/src/rules.ts` (validation after the `hideFleet` check) and `packages/game-engine/src/version.ts` (`RULES_VERSION = '1.6.0'`, extend the comment: "1.6.0: `fog` 'fog' | 'thick' (absent = no fog)") to pass T003

**Checkpoint**: `npm run typecheck` and `npm test` pass; nothing behaves differently yet.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: The Worker knows when fog is in force and never sends the mask or the rules hash while it is. Both strengths need this.

- [X] T005 Write failing Worker tests `apps/worker/test/fog.test.ts`, block "rules" (use `register`, `secretFleet`, `importBody`, `qso`, `squareOf` from `apps/worker/test/helpers.ts`; prepare the month with `fog: 'fog'` and again with `'thick'` through the same setup the tests in `apps/worker/test/armour-team.test.ts` use for `hideFleet`; use a region whose mask has `'0'` cells, e.g. the engine's `DEFAULT_MASK`): `GET /games/current`, `/games/2026-11` and `/games/2026-11/rules` have `rules.mask === null`, `rulesHash === null`, `rules.fog` equal to the setting, and (`/games/:id` and `/current`) `fog` equal to the setting; the response text contains neither the mask's `cells` string nor any 10-character run of it; a month without fog has `fog: null` and the same body as before this feature (compare with a snapshot taken from `toDetail` with `fog` removed); after finalising (pattern from `apps/worker/test/end-of-game.test.ts`) the mask and hash are back and `fog` is null
- [X] T006 In `apps/worker/src/services/games.ts`: add `export function fogMode(g: GameRow, rules: GameRules): FogMode | null` returning `g.finalised_at === null ? (rules.fog ?? null) : null` beside `fleetSecret`; `publicRules(g)` returns `PublicGameRules`, with `mask: null` while fogged (and `fleet: []` while the fleet is secret, as today); `toDetail` sets `rulesHash: null` when the fleet is secret or fogged, and `fog: fogMode(...)`. Pass T005
- [X] T007 [P] In `scripts/admin.ts`: `rulesFromFlags` accepts `--fog` (boolean true → `fog: 'fog'`) and `--fog thick` (`fog: 'thick'`); any other string fails with `CliError('INVALID_RULES', '--fog takes no value or "thick"; put the game first, e.g. game prepare 2027-01 --fog', EXIT.USAGE)` (unless the value looks like a game id, then the same hint); `describeSpecialRules` adds "in fog (map and deployable squares hidden until finalised)" or "in thick fog (map, deployable squares and all results hidden until finalised)"; add `[--fog [thick]]` to both usage strings (the `game prepare` and `game replace` lines near the `--hide-fleet` mentions); `game inspect` shows the fog setting
- [X] T008 [P] Add tests for T007 to `scripts/test/unit.test.ts`: `--fog`, `--fog thick`, `--fog light` (refused), `--fog 2027-01` (refused with the hint), and `describeSpecialRules` for both strengths

**Checkpoint**: fogged months send no mask and no hash; organisers can create them.

---

## Phase 3: User Story 1 - Play in fog (Priority: P1) 🎯 MVP

**Goal**: in a foggy month the board has drifting fog, no map and no sign of which squares are deployable; hits, misses, scores and the leaderboard work as normal.

**Independent Test**: prepare a fog month on a mask with blocked squares, upload contacts on deployable and blocked squares, and check the board, square details, heatmap squares and every response. None reveals the mask or map (quickstart steps 1, 2, 4).

### Tests for User Story 1

- [X] T009 [P] [US1] Add failing tests to `apps/worker/test/fog.test.ts`, block "fog": `GET /me/games/2026-11` has every `cells[].blocked === false`; a contact on a blocked square gives `state: 'miss'`; hits, counters, score, `destroyed`, `rank` and the leaderboard equal those of the same contacts in a month without fog (prepare both, compare with `game`, `cells[].blocked` and `rulesHash` left out)
- [X] T010 [P] [US1] Add failing tests to `apps/web/src/web.test.tsx`: a Board given `rules.mask === null` and `fog: 'fog'` renders no map `<svg>` layer and no "Show map" toggle, no `cell--blocked` class, no "Blocked (sea)" legend entry and no "Deployment" row in square details; it has the class `board--fog` and the status line "Fog: the map and the deployable squares are hidden until the results are final on {date}."; the fog layer elements have `aria-hidden="true"`; the live heatmap hook receives every square of the board (spy on `useLiveActivity`'s `squares` argument)
- [X] T011 [P] [US1] Add failing pairs to `apps/web/src/contrast.test.ts`: each cell symbol colour and the status line text against `--fog` (and later `--fog-thick`) composed over the board background meet 4.5:1 (3:1 for the cell symbols as graphical objects)

### Implementation for User Story 1

- [X] T012 [US1] In `apps/worker/src/routes/me.ts` `myGame`: when `fogMode(g, sc.rules) !== null`, pass the board through `unmaskBoard` (T013) so every `blocked` is `false`. Pass T009
- [X] T013 [P] [US1] Create `packages/game-engine/src/fog.ts` with `export function unmaskBoard(cells: readonly BoardCell[]): BoardCell[]` (copies each cell with `blocked: false`), export it from `packages/game-engine/src/index.ts`, and add a unit test in `packages/game-engine/test/fog.test.ts`
- [X] T014 [US1] In `apps/web/src/components/Board.tsx`: take a `fog: FogMode | null` prop (from `GameDetail.fog`); while set, do not call `useGeo` (so no `geo/*.json` chunk is requested) and hide the map toggle; drop the `cell--blocked` class, the "machines cannot deploy here" text, the "Deployment" `<dt>/<dd>` and the "Blocked (sea)" legend entry; add class `board--fog` or `board--thick-fog`; render two decorative layers `<div className="fog fog--a" aria-hidden="true" />` and `fog--b` (a third, `fog--c`, for thick fog) between the grid background and the cell buttons; render the status line per contracts/ui-fog.md, with the clear date from `submissionClosesAt` formatted as the board already formats dates. Pass T010
- [X] T015 [US1] Pass `fog` to the Board from every place it is rendered for a game detail in `apps/web/src/pages/Game.tsx` (the player's board and the history board)
- [X] T016 [P] [US1] In `apps/web/src/styles.css`: add tokens `--fog` and `--fog-thick` (gunmetal tones from the existing palette, with alpha) to `:root`; `.fog` layers absolutely positioned over the grid, `pointer-events: none`, `z-index` above the grid background and below `.cell` symbols, filled with several soft `radial-gradient`s of `--fog`; `@keyframes fog-drift` moving with `transform: translate3d` only, `fog--a` about 70 s and `fog--b` about 90 s in the opposite direction, `linear infinite alternate`; `.board--thick-fog .fog` uses `--fog-thick` and higher opacity, `fog--c` about 120 s; `@media (prefers-reduced-motion: reduce)` gives `animation: none` and a single still veil. Pass T011
- [X] T017 [US1] Record the fog's final look (tokens, layer count, speeds, reduced-motion veil) in the Assumptions of `specs/017-fog-of-war/spec.md`, replacing "Its exact design is decided in planning", so the design decision survives across sessions

**Checkpoint**: a fog month is playable and leaks no mask or map; the MVP can ship.

---

## Phase 4: User Story 2 - Play in thick fog (Priority: P1)

**Goal**: in thick fog, players see only which squares they fired at; every hit-dependent value is withheld everywhere.

**Independent Test**: prepare a thick-fog month with a known fleet, upload contacts that hit and miss, and check every route as three viewers. Nothing reveals a hit, score, rank or machine position, and responses are byte-identical for two fleets placed differently (quickstart step 3, research R9).

### Tests for User Story 2

- [X] T018 [P] [US2] Write failing engine tests in `packages/game-engine/test/fog.test.ts`: `thickFogBoard(outcomes, rules)` gives `state: 'fired'` for exactly the cells of outcomes with kind `shot_hit`, `shot_miss`, `duplicate_square` or `taken`, `'unplayed'` elsewhere, `blocked: false` everywhere, `shotAt`/`shotBy` from the player's earliest outcome on the cell, and never `machineType`, `machineName`, `claimedBy`, `claimedAt`, `hitBy` or `damage`; `thickFogCounters(result)` keeps `eligibleQsos`, `consumedQsos`, `remainingAllowance`, `onBoardContacts`, `missingLocator`, `outOfBoard`, `lateUploads` and sets `uniqueShots`, `duplicateSquareContacts`, `takenSquares`, `hits`, `machinesDestroyed`, `score` to `null`; property test (loop of 200 seeds with the seeded random the engine already exports from `@sdarc/radio-kit/random`): for random contacts and two random fleets on the same rules, in individual, team with armour 2, and shared modes, `thickFogBoard` and `thickFogCounters` outputs are deep-equal (SC-1702); and scoring with `fog` set equals scoring without it for both strengths (SC-1703)
- [X] T019 [P] [US2] Add failing tests to `apps/worker/test/fog.test.ts`, block "thick": as the player, `GET /me/games/2026-11` cells are only `'fired'`/`'unplayed'`; counters as T018; `destroyed: []`, `achievements: []`, every `fleetStatus[].destroyed === false` (and `fleetStatus: []` with `hideFleet`), `rank`, `qsosToFinalScore`, `lastScoringAt`, `bestContact`, `fleetDestroyedAt` null; `GET /games/2026-11/leaderboard` (anonymous and as another player) has `fogged: true`, every entry `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `lastScoringAt` null, `achievements: []`, `shotsFired` equal to the player's `onBoardContacts`, sorted by callsign; `POST /me/games/2026-11/rebuild` returns `score: null`; `GET /me/export` has no `results[]` row for the game and the note sentence; the text of every response contains no `"hit"`, `"destroyed"`, `machineName` or fleet cell square; then re-run with the fleet replaced by a different placement (`UPDATE` the stored fleet as `secretFleet` reads it) and assert every response body is byte-identical (research R9); in a fog (not thick) month `fogged: false` and entries are unchanged apart from the new `shotsFired`
- [X] T020 [P] [US2] Add failing tests to `apps/web/src/web.test.tsx`: a thick-fog board renders fired cells with the new symbol and accessible name "{label}, square {square}: Fired, shot by contact with {call}" and the legend entry "Fired - result hidden until the fog clears"; the score panel shows "Hidden in the fog" for score, hits, rank and destroyed and numbers for contacts, allowance and shots fired; the fleet list shows the line "Which machines you hit is revealed when the fog clears."; no moments are planned (`boardMoments` returns `[]` while `game.fog === 'thick'`); the leaderboard table with `fogged: true` has columns Callsign, Shots fired, Contacts used, no rank column, and the caption from contracts/ui-fog.md; the upload result line reads "{gameId}: {n} shots fired into the fog. Results are revealed when the month is finalised."

### Implementation for User Story 2

- [X] T021 [US2] In `packages/shared/src/api.ts`: add `'fired'` to `CellState` (comment "thick fog only"); make `PlayerCounters.uniqueShots`, `duplicateSquareContacts`, `takenSquares`, `hits`, `machinesDestroyed`, `score` `number | null` (comment "null in thick fog"); make `LeaderboardEntry.rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed` `number | null`; add `LeaderboardEntry.shotsFired: number` ("Contacts that landed on the board: shots fired (spec 017)") and `LeaderboardResponse.fogged: boolean` ("Thick fog in force: entries carry no results (spec 017)"). Fix the resulting typecheck errors in web and worker by treating `null` as "hidden" (no behaviour change for unfogged months)
- [X] T022 [US2] Implement `thickFogBoard` and `thickFogCounters` in `packages/game-engine/src/fog.ts` with the signatures in data-model.md (`thickFogBoard` takes outcomes and rules only, never the fleet). Pass T018
- [X] T023 [US2] Create `apps/worker/src/services/fog.ts`: `fogPlayerState(state: PlayerGameState, outcomes, rules, mode)` (thick: board from `thickFogBoard`, counters from `thickFogCounters`, the withheld fields per data-model.md; fog: `unmaskBoard` only) and `fogLeaderboard(entries, mode)` (thick: nulls and `[]` per data-model.md, sorted by callsign with `localeCompare` on upper-case callsigns). Route `myGame` in `apps/worker/src/routes/me.ts` through it, replacing T012's direct call
- [X] T024 [US2] In `apps/worker/src/routes/games.ts`: select `r.on_board_contacts` in `leaderboardEntries` and map it to `shotsFired` for every month; in the leaderboard route, set `fogged: fogMode(g, rules) === 'thick'` and pass entries through `fogLeaderboard` when fogged
- [X] T025 [US2] In `apps/worker/src/routes/me.ts`: `rebuild` returns `score: null` while thick fog is in force (the rebuild itself still runs and stores); `exportData` leaves out `results` rows whose game is in thick fog (join `games` for `rules_json` and `finalised_at`, or filter in code with `fogMode`) and appends "Results of months in thick fog are included once their fog clears." to `note`. Pass T019
- [X] T026 [P] [US2] In `apps/web/src/components/Board.tsx`: `STATE_TEXT.fired = 'Fired'`; a `CellSymbol` for `fired` (a small crosshair ring, distinct in shape from miss and hit); the thick-fog legend; square details show only state and the player's own contact. In `apps/web/src/styles.css` add `.cell--fired` styles
- [X] T027 [P] [US2] In `apps/web/src/pages/Game.tsx`: the score panel and fleet list per contracts/ui-fog.md when a counter is `null` or `game.fog === 'thick'`; `LeaderboardTable` renders the thick-fog columns and caption when `lb.fogged`, and handles `rank: null`
- [X] T028 [P] [US2] In `apps/web/src/lib/moments.ts`: `boardMoments`, `honourRoll`, `ammoMessage` and `nudge` return no moment or a non-scoring message when `s.game.fog === 'thick'` or the score is `null`; `podium` returns `[]` when `lb.fogged`
- [X] T029 [P] [US2] In `apps/web/src/lib/seen-board.ts`: `cellSignature` and `freshSince` treat `'fired'` as a new state that fades in like a miss (no burst, no stamp)
- [X] T030 [P] [US2] In `apps/web/src/features/upload/importer.ts` (`GameResultSummary` fields nullable, plus `onBoardContacts`) and `apps/web/src/features/upload/UploadFlow.tsx`: the thick-fog result line. Pass T020

**Checkpoint**: a thick-fog month is playable; the leak test, including the two-fleet byte-identity check, passes.

---

## Phase 5: User Story 3 - The fog clears at the end of the game (Priority: P1)

**Goal**: at finalisation the fog lifts once per browser, then the usual replay; every result equals the unfogged one.

**Independent Test**: finalise a fog and a thick-fog month and compare all results with the same contacts without fog; the lift plays once (quickstart steps 5, 6).

### Tests for User Story 3

- [X] T031 [P] [US3] Add failing tests to `apps/worker/test/fog.test.ts`, block "clearing": a thick-fog month inside its grace window (after `ends_at`, before `submission_closes_at`) is still fogged on every route; after finalising, `/me/games`, the leaderboard, `/games/:id/players/:callsign`, `/summary` and `/certificates/:callsign` equal those of the same month without fog (compare with `rules.fog` and `rulesHash` left out)
- [X] T032 [P] [US3] Add failing tests to `apps/web/src/web.test.tsx`: a Board for a game with `rules.fog` set, `fog: null`, and no `wm.fogCleared.<gameId>` in `localStorage` renders with class `board--fog-clearing` and the line "The fog has cleared. Here is what you hit." (fog) or "The fog has cleared. Here is what really happened." (thick), then sets the key; a second render has no clearing class; with reduced motion there is no clearing class but the line is shown
- [X] T033 [P] [US3] Create `tests/e2e/fog.spec.ts` with a fixture month in the style of `tests/e2e/fixtures/end-of-game.ts`: for fog and thick fog, the board shows the status line, the fog layers and readable labels, and no request to a `geo/` chunk is made (`page.on('request')`); thick fog shows "Fired" cells and the fogged leaderboard; with `reducedMotion: 'reduce'` the fog layers have no running animation (`getAnimations()` empty); after finalising, the fog lifts once and the replay runs (wait for the moment sequence as `tests/e2e/end-of-game.spec.ts` does); axe scan with no violations on a fog board, a thick-fog board and the fogged leaderboard, on the desktop and mobile projects

### Implementation for User Story 3

- [X] T034 [US3] In `apps/web/src/components/Board.tsx` (with the key helpers in `apps/web/src/lib/seen-board.ts`): when `rules.fog` is set and `fog` is null and `localStorage['wm.fogCleared.<gameId>']` is absent, render the fog layers with `board--fog-clearing`, start the existing replay after the `fog-lift` animation ends (about 1.5 s, `animationend`), show the cleared line, and set the key; under reduced motion skip the lift and the replay and show the line. Pass T032
- [X] T035 [P] [US3] In `apps/web/src/styles.css`: `@keyframes fog-lift` (layers scale out and fade to `opacity: 0`, about 1.5 s, `transform` and `opacity` only) applied under `.board--fog-clearing .fog`; nothing under reduced motion
- [X] T036 [US3] Make T031 and T033 pass (any route still sending fogged data after finalisation is a bug in T006, T023 or T024)

**Checkpoint**: the whole month works end to end in both strengths.

---

## Phase 6: User Story 4 - Organiser chooses fog for a month (Priority: P2)

**Goal**: organisers can set fog, and every page that describes a month explains it.

**Independent Test**: one fog month, one thick-fog month and one without; each page names the right strength or none (spec US4).

### Tests for User Story 4

- [X] T037 [P] [US4] Add failing tests to `apps/web/src/web.test.tsx`: the Rules component shows the Fog row ("Fog - the map and deployable squares are hidden until the results are final" / "Thick fog - the map, the deployable squares and all results are hidden until the results are final") while fogged and "This month was played in fog" / "in thick fog" after clearing, and no row without fog; `notableOptions` includes `{ name: 'fog' | 'thick fog', anchor: 'option-fog' }`; the Options page has a "Fog" row and `OPTION_FOR_RULE.fog === 'Fog'` (the existing test that every `GameRules` key is mapped must pass); Help has a "Fog" section (*changed during implementation*: the rows read "Fog: ..." and "Thick fog: ...", with a colon like the hidden-fleet row; Help needs the full app state, so its Fog section is checked in `tests/e2e/fog.spec.ts` instead)
- [X] T038 [P] [US4] Add a test to `apps/worker/test/fog.test.ts` that `settings set game.defaultRules` with `"fog": "thick"` makes the next `ensureGame` month thick-foggy, and `"fog": true` is refused with `INVALID_RULES` (*changed during implementation*: the Worker ignores an invalid stored `game.defaultRules`, as for every other invalid value, so the Worker test checks that `"fog": true` gives a month without fog; the refusal is tested on `validateSetting` in `scripts/test/unit.test.ts`)

### Implementation for User Story 4

- [X] T039 [P] [US4] `apps/web/src/components/Rules.tsx`: the Fog row (after the hidden-fleet row) and include `fog` in the rules equality check near `!!a.hideFleet === !!b.hideFleet`
- [X] T040 [P] [US4] `apps/web/src/lib/moments.ts` `notableOptions`: add the fog entry with anchor `option-fog`
- [X] T041 [P] [US4] `apps/web/src/pages/Options.tsx`: a `ROWS` entry "Fog" with id `option-fog` (current: "None", "Fog" or "Thick fog"; what each does, from the spec's Overview table); `OPTION_FOR_RULE.fog: 'Fog'`; the combinations from research R11 in "How the options combine"; the scenario "A blind month: thick fog plus a hidden fleet. Nobody knows what they hit or what they are hunting until the results are final." (*changed during implementation*: the existing hidden-fleet scenario "Fog of war" is renamed "Unknown enemy" so it is not confused with the Fog option; fog entries were also added to "When the month ends" and "Certificates")
- [X] T042 [P] [US4] `apps/web/src/pages/Help.tsx`: a "Fog" section explaining both strengths, why to spread contacts across the board, that fog never changes a result, and when it clears (from the month's `submissionClosesAt`)
- [X] T043 [US4] Search `apps/web/src` and `apps/web/index.html` for the em dash (U+2014) and replace any with "-"

**Checkpoint**: the option is documented wherever players look.

---

## Phase 7: Polish & cross-cutting concerns

- [X] T044 [P] Write `docs/decisions/0027-fog.md` (context, decision: one `fog` field with two strengths, secrecy by not sending, clears at finalisation, `on_board_contacts` as shots fired, `PublicGameRules.mask: null`, CSS fog; consequences: committed masks are public so fog's real protection is results; alternatives from research R2, R4, R6, R8) and add it to `docs/decisions/README.md`
- [X] T045 [P] `docs/OPERATIONS.md`: `--fog [thick]` beside `--hide-fleet` (around the `"hideFleet": true` paragraph), the `game.defaultRules` key, what players see in each strength, and the advice to pair fog with an all-deployable mask when the mask should mean nothing
- [X] T046 [P] `docs/ARCHITECTURE.md`: `fog` in the rules table and a short "Fogged views" paragraph (where fogging happens, which routes)
- [X] T047 [P] `README.md` "Optional rules" list: fog and thick fog
- [X] T048 [P] `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`: change-log entry for spec 017 with the fields from `specs/017-fog-of-war/contracts/api-changes.md`
- [X] T049 [P] `docs/TRACEABILITY.md`: FR-1701 to FR-1713 and SC-1701 to SC-1706 mapped to the tests in T003, T005, T009, T010, T011, T018, T019, T020, T031, T032, T033, T037, T038; run `npm run traceability` (*changed during implementation*: `scripts/traceability.ts`, named by `npm run traceability`, did not exist in the repository; it was written in a follow-up commit and passes)
- [X] T050 Mark `specs/017-fog-of-war/spec.md` Status "Implemented" and note any change made during implementation in the affected task (as spec 016 does with "*changed during implementation*")
- [ ] T051 Run the full gate: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, `npm run test:e2e`; then the quickstart by hand, including the devtools check (quickstart step 4) (automated gate passed 2026-12-11: 665 unit tests, 46 e2e tests, typecheck, lint, prettier and build; the hand-run quickstart, including the devtools check, is still to do)

---

## Dependencies & execution order

### Phase dependencies

- **Setup (Phase 1)**: none. T002 needs T001; T004 needs T003.
- **Foundational (Phase 2)**: needs Phase 1. Blocks all stories (every story depends on `fogMode` and the public rules).
- **US1 (Phase 3)**: needs Phase 2.
- **US2 (Phase 4)**: needs Phase 2. Shares `Board.tsx` and `styles.css` with US1, so do US1's T014 and T016 first or merge carefully; otherwise independent. T023 replaces T012.
- **US3 (Phase 5)**: needs US1 (fog layers) and is most useful after US2.
- **US4 (Phase 6)**: needs only Phase 2; can run beside US1 to US3.
- **Polish (Phase 7)**: after the stories it documents.

### Within each story

Tests first and failing, then engine, then Worker, then web. T021 (types) before the other US2 implementation tasks.

### Parallel opportunities

- Phase 1: T003 beside T001 and T002.
- Phase 2: T007 and T008 beside T005 and T006.
- US1: T009, T010, T011 together; then T013 and T016 beside T012 and T014.
- US2: T018, T019, T020 together; after T021 and T022, T026 to T030 together (different files).
- US3: T031, T032, T033 together; T035 beside T034.
- US4: every task except T043 in parallel.
- Polish: T044 to T049 in parallel.

## Parallel example: User Story 2

```text
# Tests first, together:
T018 packages/game-engine/test/fog.test.ts   (thickFogBoard, thickFogCounters, two-fleet property test)
T019 apps/worker/test/fog.test.ts            (every route, three viewers, byte-identical for two fleets)
T020 apps/web/src/web.test.tsx               (fired cells, hidden panel, fogged leaderboard, upload line)

# After T021 (types) and T022 (engine), web tasks together:
T026 Board.tsx   T027 Game.tsx   T028 moments.ts   T029 seen-board.ts   T030 upload
```

## Implementation strategy

### MVP first (User Story 1 only)

1. Phase 1 and Phase 2: the rule exists, the mask and hash are never sent while fogged, organisers can prepare a month.
2. Phase 3: the fog board.
3. **Stop and validate**: a fog month is playable and passes its leak test. Ship it.

### Incremental delivery

1. MVP (fog) as above.
2. US2 (thick fog): the larger change, with the strongest test (two-fleet byte identity).
3. US3 (clearing): the payoff animation and end-to-end tests across finalisation.
4. US4 and Polish: explanations, docs, ADR. The game options page must be done before any thick-fog month is offered to players.
