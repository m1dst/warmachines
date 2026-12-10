---

description: "Task list for 016 battle certificates"
---

# Tasks: Battle certificates

**Input**: Design documents from `/specs/016-battle-certificates/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md), [data-model.md](data-model.md), [contracts/api-changes.md](contracts/api-changes.md), [contracts/ui-certificate.md](contracts/ui-certificate.md), [quickstart.md](quickstart.md)

**Tests**: Included. The constitution (VII) requires test-first work and verified acceptance, and research R14 lists the tests. Within each story, write the tests first and see them fail.

**Organization**: Tasks are grouped by user story so each story can be built, tested and shipped on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: The user story the task belongs to (US1 to US6, as in spec.md)

## Path conventions

Monorepo: `packages/game-engine/src`, `packages/shared/src`, `apps/worker/src`, `apps/worker/test`, `apps/web/src`, `apps/web/public`, `scripts/`, `migrations/`, `tests/e2e/`, `docs/`.

## Rules that apply to every task

- No em dashes in any user-facing text or docs; use "-" or rewrite.
- Certificate colours come only from `apps/web/src/lib/certificate/palette.ts` (research R11), which uses the gunmetal and camo palette; no confetti, no glossy gradients.
- The on-screen SVG uses presentation attributes only: no `<style>` element and no `style` attribute in the page (CSP `style-src 'self'`, research R6).
- No worked station callsign, no contact time other than destruction times and the best shot, and no cell index or square of an unrevealed fleet in any certificate response (research R3).
- No new runtime dependency (ADR-0009).

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: Storage, types, fonts and pure helpers that every story uses.

- [X] T001 Create `migrations/0006_certificates.sql`: `ALTER TABLE game_results ADD COLUMN certificate_json TEXT;` with a header comment in the style of `migrations/0004_game_summaries.sql` (certificate record per ranked player, written once at finalisation or on first view, never updated; "holds no worked callsign and no time other than destruction times and the best shot"; cleared on account deletion; rollback: ignore the column, or `ALTER TABLE game_results DROP COLUMN certificate_json`)
- [X] T002 [P] Add the API types to `packages/shared/src/api.ts` exactly as in data-model.md: `Medal`, `CertificateResponse`, `CertificateDetails`, `CertificateBoard` (with `cells` "One character per cell, row by row: '.' unplayed, 'o' miss, 'x' hit, '#' destroyed, '-' blocked"), `MyCertificatesResponse`, each field with its doc comment
- [X] T003 [P] Write failing tests `packages/shared/test/certificate.test.ts`: `medalFor` (1 gold, 2 silver, 3 bronze, 4 null); `placing(3, 24, false)` is "3rd of 24 operators", `placing(2, 24, true)` is "Joint 2nd of 24 operators", `placing(1, 1, false)` is "1st of 1 operator", 11th/12th/13th/21st/22nd/23rd; `crockford32` uses the alphabet `0123456789ABCDEFGHJKMNPQRSTVWXYZ`; `certificateNumber('2026-12b', 'K7Q4XM2D')` is `WM-2612B-K7Q4XM2D` and `('2026-01', ...)` is `WM-2601-...`; `certificateFileName('DL/G4ABC/P', '2026-12b', 'pdf')` is `DL-G4ABC-P-war-machines-2026-12b.pdf` and characters outside `[A-Za-z0-9-]` become `-`; `certificatePath('2026-12b', 'DL/G4ABC/P')` is `/certificates/2026-12b/DL%2FG4ABC%2FP`
- [X] T004 Implement `packages/shared/src/certificate.ts` (`medalFor`, `ordinal`, `placing`, `crockford32`, `certificateNumber`, `certificateFileName`, `certificatePath`) to pass T003, and export it from `packages/shared/src/index.ts`
- [X] T005 [P] Write failing tests `packages/game-engine/test/certificate.test.ts` for `certificateRecord(shots: ShotRecord, fleet)` (the rules turned out not to be needed): `v` is 1; `h` and `m` sorted and unique (a square shot twice appears once; a square that was a miss and later a hit, as in armoured months, counts as a hit); `d` oldest first; best shot `b` is `[at, ordinal, cell]` of the shot that destroyed the first machine (the latest-time hit on that machine's cells at or before its destruction time), else `[at, -1, cell]` of the first hit, else absent; the record has no other times; `parseCertificateRecord` returns null for malformed JSON or `v` other than 1
- [X] T006 Implement `packages/game-engine/src/certificate.ts` (`CertificateRecord`, `certificateRecord`, `parseCertificateRecord`) to pass T005 and export from `packages/game-engine/src/index.ts`
- [X] T007 [P] Add the certificate body font: download Saira Semi Condensed Regular (400) and Bold (700) from the Google Fonts repository (OFL) into `apps/web/public/fonts/SairaSemiCondensed-Regular.ttf` and `SairaSemiCondensed-Bold.ttf` (*changed during implementation*: TTF as for Black Ops One, about 95 KB each, and simpler to measure), with the licence as `apps/web/public/fonts/OFL-SairaSemiCondensed.txt`; add `@font-face` rules for `'Saira Semi Condensed'` (400, 700, `font-display: swap`) in `apps/web/src/styles.css`; check the CSP allows them (`font-src 'self'`)
- [X] T008 [P] Create `apps/web/src/lib/certificate/palette.ts` with the fixed certificate colours from research R11 (ground `#24282d`, camo patches as in `--camo`, accent `#bcc47f`, paper `#e6dec2`, ink `#1f2023`, muted ink `#4b4a40`, stamp `#9b2318`, gold `#d4af37`, silver `#c0c4c8`, bronze `#b0703c`, light text `#e6e8ea`), and extend `apps/web/src/contrast.test.ts` so every text pair on the certificate meets 4.5:1 (or 3:1 for text 24 px and larger at A4 size)

**Checkpoint**: types, helpers, record builder, font and palette exist and pass their tests.

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: The server stores records and serves certificates. Every story's UI reads this endpoint.

- [X] T009 Write failing Worker tests `apps/worker/test/certificates.test.ts` (use `register`, `secretFleet`, `importBody`, `qso`, `squareOf` from `apps/worker/test/helpers.ts`, and the `finalise` pattern from `apps/worker/test/end-of-game.test.ts`): after finalisation every ranked row has `certificate_json` set and `shots_json` cleared; `GET /games/2026-11/certificates/M0ABC` returns rank, operators, tied, points, hits, shots, machinesDestroyed, fleetSize, achievements, medal and victory matching `/games/2026-11/leaderboard`; `number` matches `/^WM-2611-[0-9A-HJKMNP-TV-Z]{8}$/` and is the same on two requests; `path` is `/certificates/2026-11/M0ABC`; lower-case callsign in the URL works; `DL%2FM0ABC%2FP` works for a portable callsign
- [X] T010 [P] Add failing hidden-information and access tests to `apps/worker/test/certificates.test.ts`: with `revealFleetOnCompletion: false`, `details.board` is null, `details.bestShot` has no `square`, and the response text contains no locator square of any fleet cell; no response contains any worked callsign used in the test imports; not-final battle gives 403 `FORBIDDEN`; an unranked callsign gives 404; a deleted player (`players.status = 'deleted'`) gives 404; with setting `leaderboard.visibility` `members`, a signed-out request gives 401 and a signed-in one 200
- [X] T011 [P] Add failing backfill tests to `apps/worker/test/certificates.test.ts`: a battle finalised with `certificate_json` set to NULL afterwards (simulating one finalised before this feature) gets a record built on first request from the player's contacts and stored; when the player's `qsos` rows for the battle are deleted first, `details` is null and the numbers and honours are still returned
- [X] T012 In `apps/worker/src/services/summary.ts`, extend `FinalRow` handling: `summaryStatements` adds, before the statement that clears `shots_json`, one statement `UPDATE game_results SET certificate_json = json_extract(?2, '$."' || player_id || '"') WHERE game_id = ?1 AND final_rank IS NOT NULL` bound to a JSON object of `certificateRecord` per player with a shot record (research R2); rows without a shot record are skipped (left NULL for backfill). Since `final_rank` is set earlier in the same batch, keep the statement order in `maybeFinalise` in `apps/worker/src/services/games.ts` (ranks first, then summary statements)
- [X] T013 Create `apps/worker/src/services/certificates.ts`: `loadCertificate(c, game, callsign)` finds the ranked entry with `leaderboardEntries` (404 for none or "Deleted player"); reads `certificate_json`; if missing, backfills once (count the player's `qsos` rows for the battle; if none and `consumedQsos > 0`, details are null; else `playerView` then `shotRecord` then `certificateRecord`, stored with `UPDATE ... WHERE certificate_json IS NULL`); computes `number` from SHA-256 of `installationId:gameId:playerId` (first 40 bits, `crockford32`, 8 chars, lengthened to 12 for any clash within the battle's ranked players, research R5); `tied` from the entries; `medal` via `medalFor`; `victory` for rank 1; `fleetDestroyedTogether` from `loadSummary(...).fleetDestroyed` when the player's callsign is in `by`; `clubAverage` is the summary's `averageScore` when its `players > 0`, else null; `details` built with the R3 filters: `destroyed` from record `d` with fleet names and ISO times, `bestShot` with `machineName` when ordinal >= 0 and `square` only when `game.fleet_revealed === 1`, `board` only when revealed (cells string from `h`, `m`, destroyed machine cells as `#`, mask blocked as `-`; `unfound` machines not in `d`; `firstSquare`/`lastSquare` from `cellSquare`)
- [X] T014 Add `GET /games/:id/certificates/:callsign` to `apps/worker/src/routes/games.ts`: `leaderboardCache`, `resolveGame`, 403 `FORBIDDEN` "Certificates are issued once the results are final." when not finalised, then `loadCertificate`; cache `public, max-age=3600` when public, else the leaderboard's value. Make T009 to T011 pass
- [X] T015 Update `scripts/admin.ts`: `game finalise` stores certificate records with the same `certificateRecord` call and the same single statement before clearing shot records (beside the `game_summaries` insert near the existing `UPDATE game_results SET shots_json = NULL` line, with the same `guard`); `player delete` adds `UPDATE game_results SET certificate_json = NULL WHERE player_id = ...` to its batch. Add or extend tests in the scripts test project for both
- [X] T016 [P] Extend `scripts/bench-summary.ts` so the measured finalise step includes building and serialising certificate records for 25/50/100/250 players; run `npm run bench:summary` and record the numbers for `docs/FREE_TIER_BUDGET.md`

**Checkpoint**: `npm run test:integration` passes the certificate tests; the endpoint returns correct, filtered data.

---

## Phase 3: User Story 1 - View my certificate for a finished battle (Priority: P1) 🎯 MVP

**Goal**: A signed-in player opens a finalised battle they played and sees their certificate in the page, with every fact also as text.

**Independent Test**: Finalise a test battle with several players; sign in as one, open the battle and view the certificate; check every value against the final standings.

### Tests for User Story 1

- [X] T017 [P] [US1] Write failing tests `apps/web/src/lib/certificate/layout.test.ts` for `layoutCertificate(data, opts)`: the canvas is 2970 by 2100 units; every text element has a box and a font, size and anchor; the callsign, battle name, placing and each stat appear as text elements; for `'DL/G4ABC/P'` and the name `'December 2026 (game 2)'`, no element extends outside the page or its panel (using the metrics tables; elements whose estimated width exceeds the box get `fit: true` so the renderer sets `textLength`); the contacts stat uses `qsosToFinalScore` when set, else `consumedQsos`; accuracy is `Math.round(100 * hits / uniqueShots)` and "0%" with no shots; an ended-early or replacement battle adds that line
- [X] T018 [P] [US1] Write failing component tests in `apps/web/src/web.test.tsx` for the certificate page: loading text; the 403 state says "Certificates are issued once the results are final."; the 404 state says "There is no certificate for G4ABC in December 2026."; with data, an `img` role SVG with the page heading as its name, and a "Certificate details" list containing the callsign, placing, points, accuracy, machines destroyed and contacts used; the SVG contains no `<style>` element and no `style` attribute *(Done in `apps/web/src/pages/Certificate.test.tsx`, which mocks the app and router contexts.)*

### Implementation for User Story 1

- [X] T019 [P] [US1] Create `scripts/font-metrics.ts` that reads the three bundled fonts (`BlackOpsOne-Regular.ttf`, the two Saira WOFF2 files) and writes `apps/web/src/lib/certificate/metrics.ts`: advance widths per character for printable ASCII and Latin-1 in units per em, plus a default width; parse the `hmtx`/`cmap` tables directly (WOFF2 needs decompressing: if that needs a library, convert to TTF once with a documented command and keep only the generated `metrics.ts` in the repo). Add an npm script `fonts:metrics` *(As built: the Saira fonts are bundled as TTF, so no decompression was needed.)*
- [X] T020 [US1] Implement `apps/web/src/lib/certificate/layout.ts` (`layoutCertificate`, `textWidth`) to pass T017: header (logo slot, club name, "WAR MACHINES", "CERTIFICATE OF SERVICE"), citation ("This certifies that", callsign, "served in the battle of <name> (<dates> UTC) on the <board> board and placed <placing>"), the ended-early or replacement line, stat strip (Points with club average, Accuracy, Machines destroyed "4 of 6", Contacts used "87 of 250"), empty slots for honours, battle log, board and verification (filled in later stories), footer ("Issued by <club>", "Produced on <date> UTC"); border, rivets, corner brackets and camo as shape elements
- [X] T021 [US1] Create `apps/web/src/lib/certificate/render-svg.tsx`: `CertificateSvg({ layout, logoHref, labelledBy, describedBy })` renders the layout as `<svg viewBox="0 0 2970 2100" role="img">` with presentation attributes only; camo as an SVG `<pattern>` built from the `--camo` paths; `textLength` and `lengthAdjust="spacingAndGlyphs"` on elements marked `fit`; fonts by `font-family` attribute
- [X] T022 [US1] Create `apps/web/src/pages/Certificate.tsx` (default export, lazy loaded): fetch `GET /games/:id/certificates/:callsign`; heading "Certificate: <callsign>, <battle>"; states per [contracts/ui-certificate.md](contracts/ui-certificate.md) (loading, 403, 404, 401 with the sign-in prompt as on `PlayerBoardPage`, details null line); the SVG; the "Certificate details" `<dl>` with every fact; "Back to the battle" link
- [X] T023 [US1] Route `/certificates/:gameId/:callsign` in `apps/web/src/App.tsx` with `React.lazy(() => import('./pages/Certificate.js'))` and a `Suspense` fallback "Loading certificate…"; check `isGameId`
- [X] T024 [US1] On the battle history page (`HistoryGame` in `apps/web/src/pages/Game.tsx`): when final and the signed-in player is ranked, a "View my certificate" button-styled link to `certificatePath(id, principal.callsign)` beside the debrief; when not final, the line "Certificates are issued once the results are final."
- [X] T025 [P] [US1] Certificate page styles in `apps/web/src/styles.css`: `.certificate` wrapper max 1100 px, the SVG `width: 100%; height: auto`, no sideways scroll at 360 px, details list layout

**Checkpoint**: US1 works on its own: the certificate shows with all numbers and text equivalents.

---

## Phase 4: User Story 3 - Medals and badges on the certificate (Priority: P1)

**Goal**: Medals, the VICTORY stamp, achievement insignia and "Fleet destroyed together" appear on the certificate.

**Independent Test**: In a test battle with a winner, a tie for second and a player with all three badges, check each certificate shows exactly what they earned.

- [X] T026 [P] [US3] Add failing tests to `apps/web/src/lib/certificate/layout.test.ts`: rank 1 gives a gold medal element with the text "Gold: 1st place" and a VICTORY stamp; tied rank 2 gives "Silver: Joint 2nd place"; rank 3 bronze; rank 4 with no badges gives the text "Served with distinction in <battle>"; each achievement gives an insignia element with its name from `ACHIEVEMENT_LABEL` in `apps/web/src/lib/format.ts`; `fleetDestroyedTogether` gives "Fleet destroyed together, <date>"; the honours never overflow their panel with all honours present
- [X] T027 [US3] Implement the honours area in `apps/web/src/lib/certificate/layout.ts`: medal (disc with rim, star, ribbon in medal colour, name and place text), VICTORY stamp (angled, `stamp` colour, double rule, as the 014 `Stamp`), insignia (one chevron, three chevrons, full roundel), fleet-destroyed-together roundel; and render them in `render-svg.tsx`
- [X] T028 [US3] Add the honours to the "Certificate details" list in `apps/web/src/pages/Certificate.tsx` (medal name and place, VICTORY, each badge, fleet destroyed together)

**Checkpoint**: US1 and US3 work together; honours checked for each kind of player.

---

## Phase 5: User Story 2 - Download the certificate as PDF or PNG (Priority: P1)

**Goal**: "Download PDF" (one A4 landscape page, selectable text) and "Download PNG" (3508 by 2480, 300 dpi), plus Print.

**Independent Test**: Download both formats; open each and compare with the on-screen certificate.

### Tests for User Story 2

- [X] T029 [P] [US2] Write failing tests `apps/web/src/lib/certificate/pdf.test.ts` for `buildPdf({ jpeg, widthPx, heightPx, texts, info })`: output starts with `%PDF-1.4` and ends with `%%EOF`; every xref offset points at `n 0 obj`; one `/Type /Page` with `/MediaBox [0 0 841.89 595.28]`; the image XObject has `/Filter /DCTDecode`, the right width and height and `/Length` equal to the JPEG size; the content stream uses `3 Tr` and contains `(G4ABC) Tj`; parentheses and backslashes are escaped; a character outside WinAnsi becomes `?` in the text layer; the Info dictionary has Title, Author, Subject, Creator "War Machines"
- [X] T030 [P] [US2] Write failing tests `apps/web/src/lib/certificate/export.test.ts` for `setPngDpi(bytes, 300)`: inserts a `pHYs` chunk right after `IHDR` with 11811 pixels per metre on both axes and unit 1, with a correct CRC; replaces an existing `pHYs`; leaves other chunks byte-identical
- [X] T031 [P] [US2] Add failing component tests to `apps/web/src/web.test.tsx`: "Download PDF", "Download PNG", "Print" and "Copy link" buttons; while a download runs, its button reads "Making PDF…", is disabled with `aria-busy="true"`; a failure shows "Could not make the PDF in this browser. Try again, or download the PNG." in a polite live region and the button is usable again *(Done in `apps/web/src/pages/Certificate.test.tsx`.)*

### Implementation for User Story 2

- [X] T032 [P] [US2] Implement `apps/web/src/lib/certificate/pdf.ts` (`buildPdf`) to pass T029: objects Catalog, Pages, Page, Image, Font (Helvetica, WinAnsiEncoding), Contents, Info; text positions converted from layout units (0.1 mm) to points with the y axis flipped; font size in points from the layout size
- [X] T033 [US2] Implement `apps/web/src/lib/certificate/export.ts` to pass T030: `serialiseCertificate(svgElement, { fonts, logo })` clones the SVG, adds a `<style>` with `@font-face` rules whose sources are the fonts fetched and converted to data URIs, inlines the logo as a data URI, returns a `data:image/svg+xml` URL (not `blob:`, research R6); `renderToCanvas(url, 3508, 2480)` waits for `document.fonts.ready` and the image; `pngBlob(canvas)` with `setPngDpi`; `jpegBytes(canvas, 0.92)`; `downloadBlob(blob, fileName)` with an object URL on a temporary link
- [X] T034 [US2] Add the actions bar to `apps/web/src/pages/Certificate.tsx`: Download PDF (canvas, JPEG, `buildPdf` with the layout's text elements and Info "Certificate of Service: <callsign>, <battle>", author club name), Download PNG, Print (`window.print()`), Copy link (clipboard with the full URL, "Link copied" in the live region); busy, disabled and error states to pass T031; file names from `certificateFileName`
- [X] T035 [P] [US2] Print styles in `apps/web/src/styles.css`: `@media print` hides everything on the certificate page but the SVG, `@page { size: A4 landscape; margin: 0 }`, SVG fills the page

**Checkpoint**: Both downloads work and match the screen.

---

## Phase 6: User Story 4 - Battle details that make the certificate personal (Priority: P2)

**Goal**: Battle log (machines destroyed with dates, best shot, club average, options) and the mini board (revealed fleets only).

**Independent Test**: For a player who destroyed two machines in an armoured team month, check the machine list, best shot, board, club average and options.

- [X] T036 [P] [US4] Add failing tests to `apps/web/src/lib/certificate/layout.test.ts`: machines destroyed listed oldest first with "<name>, <d Mon yyyy>"; more than 6 machines wrap into two columns without overflow; best shot texts "Destroyed the <machine>, <date time> UTC", "First hit, <date time> UTC" (with " in <square>" only when `square` is present), "No hits this battle"; options list uses the names from the Game options page for `hitMode`, `armour`, `hideFleet`, `uploadWithinHours`, `modes`, `bands`, `locatorRequired` when not default; the board element exists only when `details.board` is present, with one cell per board square and distinct symbol kinds for `o`, `x`, `#` and `-`, plus a dashed outline per `unfound` machine and a legend; with `details` null, the battle log and board are left out and the "no longer kept" line is present
- [X] T037 [US4] Implement the battle log and mini board in `apps/web/src/lib/certificate/layout.ts` and `render-svg.tsx` (board grid sized to fit its panel for any `cols` by `rows`, symbols: miss dot, hit cross, destroyed filled square with cross, blocked hatched; outline path around each unfound machine; caption "<firstSquare> to <lastSquare>"; legend). Move the option naming used by `RulesSummary` into a shared function in `apps/web/src/lib/format.ts` if it is not one already, so the certificate and the Options page use the same names *(As built: the option labels stay in `layout.ts`. The Options page names option categories ("Hits", "Armour") rather than values ("Team game", "Armour 2"), so there was no shared label to move.)*
- [X] T038 [US4] Add the battle details to the "Certificate details" list in `apps/web/src/pages/Certificate.tsx`, with a text description of the board ("Board: 38 hits, 74 misses, 4 machines destroyed, 2 not destroyed: <names>")

**Checkpoint**: Details render for individual, team, armoured and unrevealed battles.

---

## Phase 7: User Story 5 - Share and check a certificate online (Priority: P2)

**Goal**: Verification block with number, finalised date, fleet check, QR code and link; verified note; links from standings and player boards; members-only handling.

**Independent Test**: Open a certificate link signed out; check the verified note; scan the QR from a printed PDF.

- [X] T039 [P] [US5] Write failing tests `apps/web/src/lib/certificate/qr.test.ts` for `qrMatrix(text)`: version chosen is the smallest of 1 to 10 for level M byte mode; the matrix for the ISO/IEC 18004 worked example matches the reference; committed vectors in `apps/web/src/lib/certificate/qr-vectors.json` (URLs of 30, 60, 90 and 150 bytes, generated once with a reference encoder and recorded with its name and version in the file) match module for module; finder, timing and format information are in place; text over the version 10 capacity throws *(As built: no `qr-vectors.json`. Generating vectors by running a downloaded reference encoder was not allowed in the implementation session, so the tests use the standard's published values plus a round-trip reader written for the tests (research R9). A phone scan is in the quickstart.)*
- [X] T040 [US5] Implement `apps/web/src/lib/certificate/qr.ts` to pass T039 (byte mode, level M, versions 1 to 10, Reed-Solomon over GF(256) with generator polynomials computed at load, all eight masks scored by the four penalty rules, format and version information)
- [X] T041 [US5] Move the fleet check from `HistoryGame` in `apps/web/src/pages/Game.tsx` into `apps/web/src/lib/fleet-check.ts` (outside the certificate folder so the history page does not pull in the lazy certificate chunk) (`checkFleet(game, fleet): Promise<{ ok: true } | { ok: false; reason: string }>`), use it from both the history page and the certificate page; the certificate page fetches `/games/:id/fleet` only when `game.fleetRevealed`
- [X] T042 [US5] Verification block in `apps/web/src/lib/certificate/layout.ts` and `render-svg.tsx`: certificate number, "Results final: <date>", fleet check text ("Fleet verified against the commitment published <date>", "Fleet not revealed by the organiser", "Could not verify: <reason>"), QR code from `qrMatrix(origin + path)` at least 250 units (25 mm) square with a 4-module quiet zone, link text; add a test to `layout.test.ts` for the three fleet-check texts and the QR size
- [X] T043 [US5] Verified note (role `note`) on `apps/web/src/pages/Certificate.tsx`: "Verified: this certificate matches the final standings of <battle> on this site." with the number
- [X] T044 [US5] Links: a "Certificate" column in `LeaderboardTable` in `apps/web/src/pages/Game.tsx` when `lb.provisional` is false, with a link per ranked row except "Deleted player" (`aria-label` "<callsign>'s certificate"); "View certificate" on `PlayerBoardPage`

**Checkpoint**: Certificates can be shared and checked by anyone allowed to see the standings.

---

## Phase 8: User Story 6 - All my certificates in one place (Priority: P3)

**Goal**: "My certificates" on the profile.

**Independent Test**: A player with three finalised battles and one open battle sees the three, newest first.

- [X] T045 [P] [US6] Add failing Worker tests to `apps/worker/test/certificates.test.ts` for `GET /me/certificates`: 401 signed out; lists only finalised battles the player is ranked in, newest first (`startsAt` descending, then `sequence` descending), each with `gameId`, `name`, `startsAt`, `endsAt`, `rank`, `operators`, `score`, `medal`, `path`; empty list for a player with none; `Cache-Control: private, no-store`
- [X] T046 [US6] Implement `GET /me/certificates` in `apps/worker/src/routes/me.ts` with one query (the player's rows with `final_rank IS NOT NULL` joined to `games` with `finalised_at IS NOT NULL`, operator count from a grouped subquery) to pass T045
- [X] T047 [US6] "My certificates" section (h2) in `apps/web/src/pages/Profile.tsx`: a row per battle with name, placing, points, medal name, "View" link and "PDF"/"PNG" links to the certificate page with `?download=pdf|png` (the page starts that download once loaded); empty text "Your certificates appear here once a battle you played is final."; handle `?download=` in `apps/web/src/pages/Certificate.tsx`

**Checkpoint**: All stories work.

---

## Phase 9: Polish and cross-cutting concerns

- [X] T048 [P] End-to-end tests `tests/e2e/certificates.spec.ts` with mocked API responses in the style of `tests/e2e/replacement.spec.ts` (fixtures in `tests/e2e/fixtures/certificates.ts`): view; download PDF (file name, starts `%PDF-1.4`, contains the callsign text) and PNG (file name, 3508 by 2480 from the IHDR bytes); medal and badges for a winner and a fourth place; unrevealed battle has no board; signed-out view with the verified note; members-only shows the sign-in prompt; 360 px wide has no sideways scrolling; axe finds no serious or critical violations; history and profile entry points *(Runs on the desktop-chromium project; the mobile project only runs smoke and a11y specs, so the 360 px check sets the viewport instead.)*
- [X] T049 [P] Game options page: a "Certificates" subsection in "When the month ends" in `apps/web/src/pages/Options.tsx` describing the differences for team, first-come, hidden-fleet and unrevealed, armoured, upload-deadline and other-board battles (FR-1660)
- [X] T050 [P] Write `docs/decisions/0026-battle-certificates.md` (status, date 2026-12-10, context, decision from research R1, R2, R6, R8, R9, R10, alternatives, consequences) and add it to `docs/decisions/README.md`
- [X] T051 [P] Update `specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`: the two new routes, the hidden-information rule for certificates, and a change-log entry pointing to `specs/016-battle-certificates/contracts/api-changes.md`
- [X] T052 [P] Update `docs/OPERATIONS.md` (certificates, records kept after retention, deletion clears them), `docs/ARCHITECTURE.md` (certificate flow), `docs/FREE_TIER_BUDGET.md` (endpoint cost, benchmark numbers from T016), `README.md` (feature list), `apps/web/src/pages/Help.tsx` (a short "Certificates" entry)
- [X] T053 [P] Add FR-1601 to FR-1660 with their tests to `docs/TRACEABILITY.md` *(`docs/TRACEABILITY.md` did not exist yet; created with the 016 table.)*
- [X] T054 Run `npm run ci:local` (typecheck, lint, all tests, build) and fix anything; check the certificate chunk is separate from the main bundle in the build output *(All steps pass; the certificate page is a separate 38 KB chunk.)*
- [X] T055 Run the manual walk-through in [quickstart.md](quickstart.md), including the downloads in Chromium, and record any browser that could not be checked; mark the spec Status "Implemented" and update the checklist notes *(Results in quickstart.md. Not yet checked: phone scan of the QR code, Firefox and Safari, a physical print.)*

---

## Dependencies and execution order

- **Phase 1** has no dependencies. T002, T003, T005, T007 and T008 can start together; T004 after T003, T006 after T005.
- **Phase 2** depends on T001, T002, T004 and T006. T009 to T011 are written first; T012 to T014 make them pass; T015 and T016 can follow in parallel.
- **US1 (Phase 3)** depends on Phase 2 and T007, T008. It is the MVP.
- **US3 (Phase 4)** depends on US1's layout and renderer.
- **US2 (Phase 5)** depends on US1 (it exports what US1 draws). T029, T030 and T032 can run alongside US3.
- **US4 (Phase 6)** depends on US1. **US5 (Phase 7)** depends on US1; T039 and T040 can start any time. **US6 (Phase 8)** depends on Phase 2 only for the server part and on US1 for the links.
- **Phase 9** after the stories it documents or tests.

## Parallel examples

- Phase 1: T002, T003, T005, T007, T008 together.
- Phase 2: T009, T010, T011 written together; after T014, T015 and T016 together.
- During US1: T017, T018, T019, T025 together.
- US2 and US5 helpers: T029, T030, T032, T039, T040 are pure modules and can be written at the same time.

## Implementation strategy

1. MVP: Phases 1 and 2, then US1. A player can view their certificate.
2. Add US3 (honours) and US2 (downloads): the product owner's core request is then met.
3. Add US4 and US5 for detail and sharing, then US6.
4. Polish: options page, ADR, docs, traceability, full CI run.
