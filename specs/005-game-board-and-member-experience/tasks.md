---

description: "Task list for 005-game-board-and-member-experience"
---

# Tasks: Game Board and Member Experience

**Input**: Design documents from `/specs/005-game-board-and-member-experience/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ui-routes.md, contracts/components.md

**Tests**: REQUESTED (Constitution VII, VIII). Component/unit tests (Vitest 4.1 + jsdom + Testing Library) are co-located `*.test.ts(x)`; journeys and accessibility scans are Playwright specs in `tests/e2e/`. Write tests first; confirm they fail.

**Organization**: Grouped by user story (spec.md US1–US6). API behaviour comes from 004/006; parsing/batching from 003.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup (Shared Infrastructure)

- [ ] T001 Scaffold `apps/web` (extend if 008 created it): `apps/web/package.json` (runtime deps `react@19`, `react-dom@19` only), `apps/web/vite.config.ts` (Vite 8, module worker support, no inline script injection), `apps/web/tsconfig.json` (strict, `jsx: react-jsx`), `apps/web/index.html` with `<script type="module" src="/src/main.tsx">` and no inline script/style
- [ ] T002 [P] Configure component tests in `apps/web/vitest.config.ts` (jsdom) with `apps/web/src/test/setup.ts` (Testing Library, `user-event`, matchMedia/clipboard stubs)
- [ ] T003 [P] Configure Playwright in `playwright.config.ts` (webServer `npm run dev`, Chromium/Firefox/WebKit, viewports 320×640, 768×1024, 1280×800) and seed script `tests/e2e/fixtures/seed.ts` (players, current game with results incl. tie and blocked-cell shot, completed revealed game, deleted player row) and helper `tests/e2e/fixtures/axe.ts` using `@axe-core/playwright` with WCAG 2.2 A/AA tags
- [ ] T004 [P] Write failing contrast test `apps/web/src/styles/contrast.test.ts` (every text/background token pair ≥ 4.5:1, UI/non-text ≥ 3:1, focus ring ≥ 3:1) then create `apps/web/src/styles/tokens.css` and `apps/web/src/styles/base.css` (military/radio palette, system font stacks, `prefers-reduced-motion` disables transitions) to pass it

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [ ] T005 [P] Write failing tests `apps/web/src/router.test.ts`: route table of contracts/ui-routes.md, `:gameId` must match `^\d{4}-(0[1-9]|1[0-2])$` else `notFound`, `next` accepted only if it starts with `/` and not `//`, `popstate` handling, `<Link>` ignores modified clicks
- [ ] T006 Implement `apps/web/src/router.ts` to pass T005 (depends on T005)
- [ ] T007 [P] Write failing tests `apps/web/src/api/client.test.ts`: error envelope → `ApiError {status, code, message, details, requestId}`, network failure → `NETWORK_ERROR`, `credentials: 'same-origin'`, JSON `Content-Type` on POST
- [ ] T008 Implement `apps/web/src/api/client.ts` and `apps/web/src/api/hooks.ts` (`useResource` with in-memory cache and focus refetch ≥ 60 s, `useConfig`, `useCurrentGame`) to pass T007 (depends on T007)
- [ ] T009 [P] Write failing test `apps/web/src/api/errorMessages.test.ts` asserting an entry for every `ErrorCode` in `packages/shared/src/errors.ts` plus `NETWORK_ERROR`, then implement `apps/web/src/api/errorMessages.ts` as `Record<ErrorCode | 'NETWORK_ERROR', {message, action}>` (SC-507)
- [ ] T010 [P] Write failing tests and implement `apps/web/src/session/SessionContext.tsx` (states `loading|signedOut|signedIn` from `GET /auth/me`; any `401 UNAUTHENTICATED` → `signedOut` with `details.reason`)
- [ ] T011 Write failing tests then implement `apps/web/src/components/AppShell.tsx`, `apps/web/src/components/Nav.tsx`, `apps/web/src/components/LiveAnnouncer.tsx`: skip link, landmarks, nav items per FR-502, signed-in callsign link, `document.title` per route, focus to `<h1>` and announcement after navigation (FR-501, FR-502, FR-527) in `apps/web/src/components/AppShell.test.tsx`
- [ ] T012 [P] Write failing tests then implement `apps/web/src/components/ErrorBanner.tsx` (`role="alert"`, `ERROR_UI` copy, `retryAfterSeconds` countdown, `requestId` for `INTERNAL_ERROR`) and `apps/web/src/components/ConfirmDialog.tsx` (native `<dialog>`, focus contained, Escape cancels, focus returns to opener, optional `requireText`)
- [ ] T013 [P] Write failing tests then implement original artwork `apps/web/src/art/Logo.tsx` and `apps/web/src/art/MachineSilhouette.tsx` (tank, artillery, fighter, missile, command + generic fallback; horizontal/vertical; scales to length) (FR-530)
- [ ] T014 [P] Write failing tests then implement `apps/web/src/model/game.ts`: `toGameSummaryView`, `toRulesView` (all values from the rules snapshot DTO), `formatUtc` (always suffixed "UTC"), `timeRemaining` in days/hours (FR-531)
- [ ] T015 Implement `apps/web/src/main.tsx`, `apps/web/src/App.tsx` (route → view mapping, auth redirects to `/signin?next=`, `visibility` routes) `apps/web/src/views/NotFoundView.tsx` and `apps/web/src/views/UnsupportedBrowserView.tsx` (shown when `File.prototype.stream`, `crypto.subtle`, module `Worker` or `<dialog>` is missing; lists supported browsers), with tests in `apps/web/src/App.test.tsx` (depends on T006, T010, T011)

**Checkpoint**: Shell, routing, API client, session and error infrastructure ready.

---

## Phase 3: User Story 1 - Join and make my first upload (Priority: P1) 🎯 MVP

**Goal**: Welcome → Join → preview → register → key acknowledgement → upload → board link.

**Independent Test**: Keyboard-only join with `tests/fixtures/ft8-5000.adi` on a fresh install.

### Tests for User Story 1 ⚠️

- [ ] T016 [P] [US1] Component tests `apps/web/src/views/WelcomeView.test.tsx`: brand, explanation ≤ 120 words, month, state, deadline in UTC, time remaining, Join/Sign in actions
- [ ] T017 [P] [US1] Component tests `apps/web/src/components/KeyReveal.test.tsx`: grouped key display, Copy calls clipboard and announces, Save creates `war-machines-key-<CALL>.txt`, Continue disabled until checkbox, `beforeunload` registered until acknowledged, no `localStorage`/`sessionStorage`/URL writes
- [ ] T018 [P] [US1] Component tests `apps/web/src/components/FileDropZone.test.tsx` (picker + drop, rejects non-`.adi/.adif` and oversize with message) and `apps/web/src/components/UploadPreview.test.tsx` (records, FT8 per open month, locator coverage, potential shots, errors; submit disabled when no FT8 in open months)
- [ ] T019 [P] [US1] Unit tests `apps/web/src/upload/uploadController.test.ts` with mocked client: sequential batches, retry with backoff 1/2/4 s (max 3), `401` → `paused-auth` then resume from first unconfirmed batch with same `importToken`, totals summed from responses, no batch sent twice after confirmation
- [ ] T020 [P] [US1] Component tests `apps/web/src/components/UploadProgress.test.tsx` and `apps/web/src/components/ImportSummary.test.tsx`: `<progress>` + "Batch n of m", polite announcement per batch, assertive on done/error
- [ ] T021 [P] [US1] Component tests `apps/web/src/views/JoinView.test.tsx`: step order; `POST /auth/register` not called before preview confirmation; Turnstile widget rendered only when `config.turnstileSiteKey`; `CALLSIGN_TAKEN`/`REGISTRATION_CLOSED`/`NOT_ALLOWLISTED` messages; upload starts only after acknowledgement
- [ ] T022 [P] [US1] E2E `tests/e2e/join.spec.ts`: keyboard-only journey with 5,000-record fixture, key once, leave-page warning, upload summary, board link; network drop after batch 2 resumes without duplicates; records elapsed time (proxy for SC-501)

### Implementation for User Story 1

- [ ] T023 [P] [US1] Implement `apps/web/src/views/WelcomeView.tsx` to pass T016
- [ ] T024 [P] [US1] Implement `apps/web/src/components/KeyReveal.tsx` to pass T017
- [ ] T025 [P] [US1] Implement `apps/web/src/components/FileDropZone.tsx` and `apps/web/src/components/UploadPreview.tsx` to pass T018
- [ ] T026 [P] [US1] Implement `apps/web/src/upload/parse.worker.ts` (streams `File.stream()` through `packages/adif-parser`, filters open months, builds preview and batches with 003's batch builder, progress every 1,000 records)
- [ ] T027 [US1] Implement `apps/web/src/upload/uploadController.ts` to pass T019 (depends on T026)
- [ ] T028 [P] [US1] Implement `apps/web/src/components/UploadProgress.tsx` and `apps/web/src/components/ImportSummary.tsx` to pass T020
- [ ] T029 [US1] Implement `apps/web/src/views/JoinView.tsx` (callsign field, file, preview, optional Turnstile via `https://challenges.cloudflare.com/turnstile/v0/api.js`, register, `KeyReveal`, upload) to pass T021 and T022 (depends on T024, T025, T027, T028)

**Checkpoint**: A newcomer can join and upload (MVP with 003/004).

---

## Phase 4: User Story 2 - See my battle board (Priority: P1)

**Goal**: Tactical grid + geographic layer, cell states, counters, machines, details; keyboard and screen reader.

**Independent Test**: Seeded results render correctly on desktop and 320 px; keyboard/screen-reader access to every cell.

### Tests for User Story 2 ⚠️

- [ ] T030 [P] [US2] Unit tests `apps/web/src/components/board/geometry.test.ts`: equirectangular φ₁ = 60° projection `x = (lon − west)/2`, `y = north − lat`; `JO20` → col 1, row 2 (B3) with bounds 2–4°E, 50–51°N; all 100 default-region cells have integral edges; projected grid lines within 1 px of locator boundaries at default size (SC-504)
- [ ] T031 [P] [US2] Unit tests `apps/web/src/model/board.test.ts`: `toBoardView` mapping table of data-model.md (state precedence `destroyed > hit > miss > unplayed`, `blocked` from mask `'0'`, label/locator/bounds, counters renames), invariants (cols×rows cells, shot non-null iff shot state, destroyed ⇒ `destroyedMachine`), description text, and no cell derived from undestroyed machine data
- [ ] T032 [P] [US2] Component tests `apps/web/src/components/board/BoardGrid.test.tsx` and `apps/web/src/components/board/useGridKeyboard.test.ts`: one tab stop, arrows, Home/End, Ctrl+Home/Ctrl+End, Enter/Space selects, Escape clears, `aria-label` = description, headers `A…J` / `1…10`
- [ ] T033 [P] [US2] Component tests `apps/web/src/components/board/CellSymbol.test.tsx` (each state and blocked overlay renders a distinct shape element; miss + blocked shows both) and `apps/web/src/components/board/BoardLegend.test.tsx` (symbol + text per state)
- [ ] T034 [P] [US2] Component tests `apps/web/src/components/board/CellDetails.test.tsx` (label, locator, bounds, state, blocked, UTC shot time, worked call, destroyed machine; focus returns to cell) and `apps/web/src/components/Counters.test.tsx` (six counters and "FT8 used X of Y (Z remaining)" exactly from DTO) and `apps/web/src/components/MachineList.test.tsx` (no positions for undestroyed machines)
- [ ] T035 [P] [US2] Component tests `apps/web/src/components/board/GeoLayer.test.tsx` (clips to region ± 1°, projects, loading/error notice, tactical grid still rendered on error) and `apps/web/src/views/BoardView.test.tsx` (loading > 1 s indicator, empty state "Game starts <date> UTC", zero-QSO hint, error banner)
- [ ] T036 [P] [US2] Unit test `scripts/geo/build-web-geo.test.ts`: output `format:"wm-geo/v1"`, quantum 0.01°, sample coastline point within 0.01° of source, file ≤ 700 KB raw
- [ ] T037 [P] [US2] E2E `tests/e2e/board.spec.ts`: seeded board at 1280/768/320 px, geo toggle persists in `localStorage['wm.geoLayer']`, keyboard inspection of a hit, axe scan 0 serious/critical

### Implementation for User Story 2

- [ ] T038 [P] [US2] Implement `apps/web/src/components/board/geometry.ts` (using `packages/game-engine` locator helpers) to pass T030
- [ ] T039 [P] [US2] Implement `apps/web/src/model/board.ts` to pass T031
- [ ] T040 [P] [US2] Implement `apps/web/src/components/board/CellSymbol.tsx`, `apps/web/src/components/board/BoardLegend.tsx` and `apps/web/src/styles/board.css` per research R6 to pass T033
- [ ] T041 [US2] Implement `apps/web/src/components/board/useGridKeyboard.ts` and `apps/web/src/components/board/BoardGrid.tsx` (HTML grid overlay, cells ≥ 24×24 CSS px) to pass T032 (depends on T038)
- [ ] T042 [P] [US2] Implement `apps/web/src/components/board/CellDetails.tsx`, `apps/web/src/components/Counters.tsx`, `apps/web/src/components/MachineList.tsx`, `apps/web/src/components/ScoreSummary.tsx`, `apps/web/src/components/AchievementBadges.tsx` to pass T034
- [ ] T043 [P] [US2] Implement `scripts/geo/build-web-geo.ts` and generate/commit `apps/web/public/geo/ne-50m.json` from Natural Earth 1:50m land and boundary lines (attribution and public-domain note in `apps/web/public/geo/README.md`) to pass T036
- [ ] T044 [US2] Implement `apps/web/src/components/board/useGeoData.ts` and `apps/web/src/components/board/GeoLayer.tsx` to pass T035 (depends on T038, T043)
- [ ] T045 [US2] Implement `apps/web/src/components/board/TacticalLayer.tsx` (grid, labels, symbols, destroyed silhouettes via `MachineSilhouette`) and `apps/web/src/components/board/Board.tsx` (`figure`, `aria-hidden` SVG, overlay, legend, details, geo switch) (depends on T040, T041, T044)
- [ ] T046 [US2] Implement `apps/web/src/views/BoardView.tsx` (`GET /games/:id` + `GET /me/games/:id`, `/board/:gameId`) to pass T035 and T037 (depends on T039, T042, T045)

**Checkpoint**: Board fully usable and accessible.

---

## Phase 5: User Story 3 - Return, sign in and upload again (Priority: P1)

**Goal**: Sign in, recover, repeat uploads with merge/replace, in-place re-auth.

**Independent Test**: Second browser signs in, re-uploads log + 50 new QSOs; mid-upload session revocation resumes after sign-in.

### Tests for User Story 3 ⚠️

- [ ] T047 [P] [US3] Component tests `apps/web/src/views/SignInView.test.tsx`: generic failure text for `INVALID_CREDENTIALS`, suspension message, recovery-instructions link, redirect to safe `next`, `//evil` rejected
- [ ] T048 [P] [US3] Component tests `apps/web/src/views/RecoverView.test.tsx`: callsign + code, Turnstile when configured, `RECOVERY_INVALID` generic message, success shows `KeyReveal`
- [ ] T049 [P] [US3] Component tests `apps/web/src/components/SignInDialog.test.tsx` and `apps/web/src/components/ReplaceConfirmDialog.test.tsx`; `apps/web/src/views/UploadView.test.tsx`: drop/picker, merge default, replace requires confirmation listing months, `paused-auth` shows dialog and resumes, `GAME_NOT_OPEN`/`PAYLOAD_TOO_LARGE`/`QUOTA_EXCEEDED`/`RATE_LIMITED` banners keep parsed data
- [ ] T050 [P] [US3] E2E `tests/e2e/returning-upload.spec.ts`: second context signs in with lower-case key; re-upload reports duplicates and new inserts; revoke session row mid-upload → dialog → resume → no duplicates

### Implementation for User Story 3

- [ ] T051 [P] [US3] Implement `apps/web/src/views/SignInView.tsx` to pass T047
- [ ] T052 [P] [US3] Implement `apps/web/src/views/RecoverView.tsx` (reuses `KeyReveal`) to pass T048
- [ ] T053 [P] [US3] Implement `apps/web/src/components/SignInDialog.tsx` and `apps/web/src/components/ReplaceConfirmDialog.tsx`
- [ ] T054 [US3] Implement `apps/web/src/views/UploadView.tsx` (FileDropZone, preview, mode, controller, summary) to pass T049 and T050 (depends on T053, T027)

**Checkpoint**: Returning players fully supported.

---

## Phase 6: User Story 4 - Check the leaderboard and history (Priority: P2)

**Goal**: Leaderboard with ties/month selection/visibility; history with revealed, verified fleet.

**Independent Test**: Seeded active (tie), completed revealed, deleted player and members-only setting.

### Tests for User Story 4 ⚠️

- [ ] T055 [P] [US4] Unit tests `apps/web/src/model/leaderboard.test.ts`: `tied` flags for 1,1,3; `displayName` "Deleted player" when `deleted`; `isMe`; `restricted` when members-only and signed out
- [ ] T056 [P] [US4] Component tests `apps/web/src/components/LeaderboardTable.test.tsx` (columns rank, callsign, points, shots, hits, destroyed, QSOs, badges; `aria-current` own row; "provisional"/"final"; tie text) and `apps/web/src/components/MonthSelector.test.tsx` (labelled select, URL update)
- [ ] T057 [P] [US4] Component tests `apps/web/src/components/FleetVerification.test.tsx`: matching seed/layout/commitment → "Verified"; altered layout or commitment → "Verification failed" (uses Web Crypto and lazy `packages/game-engine` `placeFleet`)
- [ ] T058 [P] [US4] Component tests `apps/web/src/views/HistoryView.test.tsx` and `apps/web/src/views/HistoryGameView.test.tsx`: newest first, winners hidden when `winners: null`, reveal board in `mode="reveal"`, members-only notice
- [ ] T059 [P] [US4] E2E `tests/e2e/leaderboard-history.spec.ts`: tie display, month switch updates URL, members-only prompt (Leaderboard + History), revealed game verified, deleted player label

### Implementation for User Story 4

- [ ] T060 [P] [US4] Implement `apps/web/src/model/leaderboard.ts` to pass T055
- [ ] T061 [P] [US4] Implement `apps/web/src/components/LeaderboardTable.tsx`, `apps/web/src/components/MonthSelector.tsx`, `apps/web/src/components/MembersOnlyNotice.tsx` to pass T056
- [ ] T062 [P] [US4] Implement `apps/web/src/components/FleetVerification.tsx` to pass T057
- [ ] T063 [US4] Implement `apps/web/src/views/LeaderboardView.tsx`, `apps/web/src/views/HistoryView.tsx`, `apps/web/src/views/HistoryGameView.tsx` to pass T058 and T059 (depends on T045, T060–T062)

**Checkpoint**: Competition views complete.

---

## Phase 7: User Story 5 - Manage my profile (Priority: P2)

**Goal**: Profile details, imports, sign-out(s), rotation, export, deletion request.

**Independent Test**: Exercise each Profile action with seeded aliases/imports.

### Tests for User Story 5 ⚠️

- [ ] T064 [P] [US5] Component tests `apps/web/src/views/ProfileView.test.tsx`: callsign, display name, read-only aliases with organiser note, session expiry (UTC), import history table; sign out; sign out everywhere confirm; rotate key requires current key then `KeyReveal`; export follows `nextQsoCursor` and downloads one merged file; deletion requires typing callsign, then pending status
- [ ] T065 [P] [US5] Unit tests `apps/web/src/api/exportDownload.test.ts`: merges pages, filename `war-machines-<CALL>-<YYYY-MM-DD>.json`
- [ ] T066 [P] [US5] E2E `tests/e2e/profile.spec.ts`: rotate key then sign in with new key; export downloads; deletion pending shown after reload

### Implementation for User Story 5

- [ ] T067 [P] [US5] Implement `apps/web/src/api/exportDownload.ts` to pass T065
- [ ] T068 [US5] Implement `apps/web/src/views/ProfileView.tsx` to pass T064 and T066 (depends on T024, T067, T012)

**Checkpoint**: Account controls complete.

---

## Phase 8: User Story 6 - Learn the rules (Priority: P3)

**Goal**: Help/FAQ values from the active rules snapshot; privacy notice.

**Independent Test**: Seed a game whose rules have allowance 150 and destroy bonus 3; Help shows those values.

### Tests for User Story 6 ⚠️

- [ ] T069 [P] [US6] Component tests `apps/web/src/views/HelpView.test.tsx`: allowance, fleet names/lengths, hit points, destroy bonus, grace days, region bounds, reveal policy rendered from `RulesView`; no hard-coded rule numbers in `apps/web/src/strings/en.ts` (regex check); privacy section from `config.privacy` (visibility, retention, contact); projection note
- [ ] T070 [P] [US6] E2E `tests/e2e/help.spec.ts`: seed with `--rules allowance=150,destroyBonus=3` → Help shows 150 and 3 (SC-506)

### Implementation for User Story 6

- [ ] T071 [US6] Implement `apps/web/src/strings/en.ts` (all UI copy; Help prose with placeholders) and `apps/web/src/views/HelpView.tsx` (anchors `#scoring`, `#eligibility`, `#fleet`, `#board`, `#deadlines`, `#faq`, `#privacy`) to pass T069 and T070

**Checkpoint**: All stories independently functional.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T072 [P] E2E `tests/e2e/a11y.spec.ts`: every route × 320/768/1280 px, signed-in and signed-out, axe WCAG 2.2 A/AA → 0 serious/critical; keyboard-only completion of join, upload, board inspection, month change, sign-out; with `reducedMotion: 'reduce'` emulated, computed `transition-duration`/`animation-duration` are 0 on all interactive elements (SC-502, FR-528)
- [ ] T073 [P] E2E `tests/e2e/responsive.spec.ts`: every route at 320 px and at 1280 px with 200% zoom has `scrollWidth ≤ clientWidth`; board cells ≥ 24×24 px (SC-503, FR-529)
- [ ] T074 [P] E2E `tests/e2e/errors.spec.ts`: route-intercepted responses for every `ErrorCode` show the mapped message/action; offline → retry (FR-524, FR-525)
- [ ] T075 [P] Post-build test `apps/web/src/test/bundle.test.ts`: initial route JS ≤ 150 KB gzip; geo and engine are separate lazy chunks; built assets contain no `fleet_seed`, `cells_json` or seed-like 32-hex strings from seeded fixtures (FR-517)
- [ ] T076 [P] E2E `tests/e2e/performance.spec.ts` (Chromium, CDP 4× CPU throttle + "Fast 4G" network): My Board readable (grid and counters visible) ≤ 2 s after sign-in (SC-508)
- [ ] T077 Moderated usability session with ≥ 5 club testers: timed join-to-first-upload (target 90% ≤ 5 min, SC-501), greyscale cell identification (100%, SC-505) and design review sign-off that the logo/silhouettes are original and fit the military/radio theme (FR-530); record method and results in `docs/USABILITY.md`
- [ ] T078 Run `specs/005-game-board-and-member-experience/quickstart.md` scenarios 1–15 and record results in that file's §Results

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup → Foundational → US1–US6 → Polish.
- External: API routes from 004 (auth, me) and 006 (games, leaderboard, fleet); `packages/adif-parser` and batch builder (003) for T026; `packages/game-engine` locator helpers and `placeFleet` (001/002) for T038/T062.

### User Story Dependencies

- **US1 (P1)**: after Phase 2.
- **US2 (P1)**: after Phase 2; independent of US1 (board tested with seeded results).
- **US3 (P1)**: after Phase 2; reuses `KeyReveal` (T024) and `uploadController` (T027) from US1.
- **US4 (P2)**: after Phase 2; reuses `Board` (T045) for the reveal board.
- **US5 (P2)**: after Phase 2; reuses `KeyReveal` (T024).
- **US6 (P3)**: after Phase 2.

### Within Each User Story

Tests (failing) → models/mappers → components → view wiring → e2e green.

## Parallel Example: User Story 2

```bash
Task: "T030 geometry.test.ts"   Task: "T031 board.test.ts"   Task: "T032 BoardGrid tests"
Task: "T033 CellSymbol tests"   Task: "T034 CellDetails/Counters/MachineList tests"
Task: "T035 GeoLayer/BoardView tests"   Task: "T036 build-web-geo test"
# then
Task: "T038 geometry.ts"  Task: "T039 model/board.ts"  Task: "T040 CellSymbol/Legend"  Task: "T042 status components"  Task: "T043 geo build"
```

## Implementation Strategy

### MVP First

Phases 1–2 → US1 (join + upload) → US2 (board) → validate quickstart 1–7. US1 + US2 together are the playable MVP.

### Incremental Delivery

MVP → US3 (returning players) → US4 (competition views) → US5 (profile) → US6 (help) → Polish (full a11y/responsive/perf sweeps).

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-501 | T005, T006, T011, T015 |
| FR-502 | T011, T015 |
| FR-503 | T016, T023 |
| FR-504 | T021, T029 |
| FR-505 | T017, T024, T048, T064 |
| FR-506 | T047, T051 |
| FR-507 | T048, T052 |
| FR-508 | T018, T025, T026, T049 |
| FR-509 | T049, T053, T054 |
| FR-510 | T019, T020, T022, T027, T028, T050 |
| FR-511 | T034, T042, T046 |
| FR-512 | T031, T033, T040 |
| FR-513 | T013, T045 |
| FR-514 | T034, T042 |
| FR-515 | T035, T036, T043, T044 |
| FR-516 | T034, T042 |
| FR-517 | T031, T034, T075 |
| FR-518 | T055, T056, T061 |
| FR-519 | T055, T058, T059, T061 |
| FR-520 | T057, T058, T062, T063 |
| FR-521 | T055, T059 |
| FR-522 | T064, T066, T068 |
| FR-523 | T069, T070, T071 |
| FR-524 | T009, T012, T049, T074 |
| FR-525 | T015, T035, T074 |
| FR-526 | T012, T032, T041 |
| FR-527 | T011, T032, T072 |
| FR-528 | T004, T041, T072, T073 |
| FR-529 | T073 |
| FR-530 | T004, T013, T077 (design review sign-off) |
| FR-531 | T014, T016, T034, T064 |
| SC-501 | T022, T077 |
| SC-502 | T072 |
| SC-503 | T073 |
| SC-504 | T030 |
| SC-505 | T033, T077 |
| SC-506 | T070 |
| SC-507 | T009, T074 |
| SC-508 | T076 |
| SC-509 | T057, T059 |

## Notes

- [P] = different files, no dependency on incomplete tasks.
- Never use real member logs in fixtures.
