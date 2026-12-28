# Feature Specification: Game Board and Member Experience

**Feature Branch**: `005-game-board-and-member-experience`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "The member-facing web experience: Welcome/rules, Join (register + first upload), Sign in, Recover, Upload, My Board with tactical grid and accurate geographic layer, Leaderboard, History with revealed boards, Profile (aliases, import history, sign-out, export, deletion request), Help/FAQ with values from the active game's rules; counters; cell states with non-colour symbols; keyboard and screen-reader accessibility (WCAG 2.2 AA); responsive desktop/tablet/mobile; military/radio visual theme with original artwork; clear error states. Source: WAR_MACHINES_SPEC.md §4, §6, §9."

## Clarifications

### Session 2026-11-27

- Q: Until when can a month's logs be uploaded, and how is that shown? → A: Imports for a month are accepted until month end + `submissionGraceDays` (default 3); then the game is finalised and immutable. The interface shows the submission deadline for every open month and labels a closed-but-not-final month as "awaiting final results". (C-1)
- Q: Who appears on the leaderboard and how are ties shown? → A: Players with zero eligible QSOs do not appear; ties share a rank (1, 1, 3); suspended and deleted players are hidden from current leaderboards. Completed games show deleted players as "Deleted player". (C-7, C-14)
- Q: How is the geographic layer rendered? → A: As an equirectangular (plate carrée) drawing of bundled Natural Earth outlines, not a tile map: no tiles, no extra dependency, and the 2°×1° locator grid is exactly rectangular in that projection (ADR-0010). (C-15)
- Q: What happens to the leaderboard for signed-out visitors when the club restricts it? → A: Visibility is `public` (default) or `members`; in `members` mode signed-out visitors see a sign-in prompt instead of standings and winners. (C-16)
- Q: When is the hidden fleet shown in History? → A: After finalisation, when the rules say `revealFleetOnCompletion` (default true), together with the seed so anyone can recompute the layout and check the commitment published when the game was created; the interface performs and displays that check. (C-18)
- Q: How long does a sign-in last on a device? → A: 30 days absolute; the interface explains expiry and offers sign-out and sign-out-everywhere. (C-12)
- Q: What colours does the military theme use? → A: Gunmetal-grey surfaces with a camouflage pattern (product owner request). The camo appears on large surfaces only (the top bar and, under a dark veil, the page background), never directly behind panel, card, board or form content, and every text colour keeps WCAG 2.2 AA contrast against the lightest camo patch. Accent is olive-khaki; amber and red remain for hits, warnings and errors. (FR-530)

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Join and make my first upload (Priority: P1)

A newcomer lands on the Welcome page, reads what War Machines is, and chooses "Join & upload". They enter their callsign, pick their log file, see a local preview of what will count this month, register, save their access key (shown once), and the upload runs. They end on their board seeing their first shots.

**Why this priority**: The first-run journey is how every player starts; without it there is no game.

**Independent Test**: In a fresh browser on a test installation, complete Welcome → Join → key acknowledgement → upload → My Board using a synthetic 5,000-record log, using only the keyboard.

**Acceptance Scenarios**:

1. **Given** a signed-out visitor on Welcome, **When** they open the page, **Then** they see the brand, a one-paragraph explanation, the current month, its state and time remaining, and "Join & upload" and "Sign in" actions.
2. **Given** a visitor on Join who entered a callsign and chose a log, **When** the preview finishes, **Then** they see total records, FT8 QSOs in each open month, locator coverage, potential shots and validation errors — before any account is created.
3. **Given** a successful registration, **When** the key is shown, **Then** it appears in grouped form with Copy and "Save as file" actions and a warning that it will not be shown again, and "Continue to upload" stays disabled until "I have saved my key" is ticked.
4. **Given** the key is unacknowledged, **When** the visitor tries to leave the page, **Then** the browser asks for confirmation.
5. **Given** the upload is in progress, **When** batches complete, **Then** progress is shown visually and announced to assistive technology, and on completion a summary (inserted, duplicates, rejected, shots gained) is shown with a link to My Board.
6. **Given** the upload failed after registration (e.g. network loss), **When** the player retries, **Then** the upload resumes without duplicating data and without re-registering.

---

### User Story 2 - See my battle board (Priority: P1)

A signed-in player opens My Board and sees the 10×10 tactical grid with their misses, hits and destroyed machines, the counters, their score and rank, and the status of each enemy machine. They can switch on the geographic layer to see coastlines and borders under the same grid, and inspect any square.

**Why this priority**: The board is the game's core feedback loop and the reason players keep uploading.

**Independent Test**: With seeded results for a player (misses, hits, one destroyed machine, a shot on a blocked square), open My Board on desktop and mobile; verify every cell state, counter and machine status matches the server data, and that keyboard and screen-reader users can read every cell.

**Acceptance Scenarios**:

1. **Given** a player with results, **When** My Board opens, **Then** the grid shows column letters A–J (west→east) and row numbers 1–10 (north→south), each cell in one of the states unplayed, miss, hit or destroyed, blocked cells marked, and a legend explaining each symbol.
2. **Given** the board, **When** the player views the counters, **Then** FT8 used/remaining of the allowance, on-board valid contacts, distinct shots, duplicates, missing locator and out of board are shown exactly as reported by the server.
3. **Given** a machine is destroyed, **Then** its cells show the destroyed symbol and a silhouette of that machine type, and the machine list marks it destroyed; machines not yet destroyed show only their type and length.
4. **Given** the geographic layer is switched on, **Then** coastline and country outlines appear aligned under the identical grid, and each cell's locator and latitude/longitude bounds can be viewed.
5. **Given** keyboard focus is on the grid, **When** the player uses arrow keys, Home/End and Ctrl+Home/Ctrl+End, **Then** focus moves cell by cell, and Enter/Space opens that cell's details (label, locator, bounds, state, and for shots the UTC date/time and worked station).
6. **Given** a screen reader, **When** a cell receives focus, **Then** it announces e.g. "B3, locator JO20, hit, worked DL1ABC 3 November 2026 12:34 UTC".
7. **Given** a shot on a blocked square, **Then** the cell shows both the miss symbol and the blocked marker.

---

### User Story 3 - Return, sign in and upload again (Priority: P1)

A returning player on a new device signs in with callsign and key and uploads their updated full log; only new contacts count, and the board updates. If their session expired mid-upload, they sign in again and the upload continues.

**Why this priority**: Players upload repeatedly across the month from several devices.

**Independent Test**: Sign in on a second browser, upload the same log plus 50 new QSOs; summary reports duplicates and new inserts; force session expiry mid-upload and confirm resumption after sign-in.

**Acceptance Scenarios**:

1. **Given** a signed-out player, **When** they sign in with callsign and key in any capitalisation/spacing, **Then** they reach the page they were trying to open.
2. **Given** a wrong key, **When** they sign in, **Then** a single generic message appears ("Callsign or access key not recognised") with a link explaining how to ask the organiser for recovery.
3. **Given** a signed-in player on Upload, **When** they drop a file onto the drop zone or choose it with the file picker, **Then** parsing progress and then a preview appear before anything is sent.
4. **Given** the preview, **When** the player chooses "Replace this month's QSOs", **Then** they must confirm a warning describing what replacement removes before submission.
5. **Given** the session expires during an upload, **When** the next batch is refused, **Then** the player is asked to sign in (in place, without losing the parsed file) and the upload resumes from the first unconfirmed batch.

---

### User Story 4 - Check the leaderboard and history (Priority: P2)

Anyone (or any member, if the club restricts it) views the current month's leaderboard, switches to earlier months, and opens a completed game to see final standings and the revealed fleet with a verification badge.

**Why this priority**: Competition visibility drives engagement, but play works without it.

**Independent Test**: With seeded games (active with ties, completed with reveal, members-only setting), verify rank/tie display, month switching, revealed board and verification result, and the members-only prompt.

**Acceptance Scenarios**:

1. **Given** the current game, **When** the Leaderboard opens, **Then** each row shows rank, callsign, points, shots, hits, destroyed machines, QSO count and achievement badges; tied players show the same rank; the viewer's own row is highlighted; the standings are labelled "provisional" until final.
2. **Given** a month selector, **When** the viewer picks an earlier month, **Then** that month's standings load and the URL reflects the month.
3. **Given** a completed game with revealed fleet, **When** opened from History, **Then** the final leaderboard and the full fleet board are shown, with the seed, the commitment, and a "Verified" (or "Verification failed") result computed in the viewer's browser.
4. **Given** visibility `members` and a signed-out visitor, **When** the Leaderboard or History is opened, **Then** a sign-in prompt replaces standings and winners.
5. **Given** a deleted player in a completed game, **Then** their row reads "Deleted player".

---

### User Story 5 - Manage my profile (Priority: P2)

A signed-in player sees their callsign and approved aliases, reviews past imports, signs out here or everywhere, rotates their key, downloads their data and can request account deletion.

**Why this priority**: Account hygiene and privacy controls; not needed for day-one play.

**Independent Test**: Signed in with seeded aliases and imports, exercise each Profile action and confirm the visible result and the server call.

**Acceptance Scenarios**:

1. **Given** Profile, **Then** callsign, display name, approved aliases (with "ask the organiser to add aliases"), session expiry date and an import history table (date, mode, records inserted/duplicate/rejected, status) are shown.
2. **Given** "Sign out everywhere", **When** confirmed, **Then** all sessions end and the player returns to Welcome signed out.
3. **Given** "Rotate access key", **When** the player enters their current key, **Then** the new key is shown with the same once-only acknowledgement as Join.
4. **Given** "Download my data", **Then** a file containing all their data downloads (following multiple pages transparently).
5. **Given** "Request deletion", **When** the player types their callsign to confirm, **Then** the request is submitted and Profile shows "Deletion requested on <date> — pending organiser action".

---

### User Story 6 - Learn the rules (Priority: P3)

A visitor reads Help: how scoring works, what counts as an eligible FT8 QSO, the allowance, fleet composition, board region, deadline and FAQ — with every number taken from the active game's rules, plus the privacy notice.

**Why this priority**: Helpful and required for transparency, but players can start without it.

**Independent Test**: Change the active game's rules snapshot (e.g. allowance 150, destroy bonus 3) on a test installation; Help shows the new values with no code change.

**Acceptance Scenarios**:

1. **Given** the active game's rules, **When** Help opens, **Then** allowance, fleet (names and lengths), points per hit, destruction bonus, grace days, board bounds and reveal policy shown equal the rules snapshot values.
2. **Given** Help, **Then** a privacy section states what data is stored, leaderboard visibility, retention periods and the club contact.

---

### Edge Cases

- No game data yet (first day of installation / scheduled game): board shows an empty grid with "Game starts <date>"; leaderboard shows "No standings yet".
- Player with zero eligible QSOs: board shows counters at zero and a hint to upload; they are absent from the leaderboard.
- Upload contains no FT8 QSOs in an open month: preview says so and the submit action is disabled.
- File too large or not ADIF: clear message naming the limit; nothing is sent.
- Server reports rate limited: message with the retry time; actions disabled until then.
- Server reports the club's free daily allowance is exhausted: message "The club's free daily capacity is used up; try again after 00:00 UTC"; parsed data kept for retry.
- Month closes between preview and submit: the batch for that month is refused; the message explains the deadline passed.
- Offline / network error: retry option; no duplicate data on retry.
- Very small screens (320 px) and 200% zoom: board fits width; labels remain readable; no horizontal page scroll.
- Reduced-motion preference: no animated transitions.
- Geographic data fails to load: tactical grid remains fully usable with a notice.
- Deep link to a route while signed out that needs sign-in: redirect to Sign in, then back.
- Unknown route: "Page not found" with navigation.
- Old browser without required features: a plain message listing supported browsers.

## Requirements *(mandatory)*

### Functional Requirements

**Navigation and shell**

- **FR-501**: Every view MUST have a stable, bookmarkable address; reloading or deep-linking MUST open the same view; browser back/forward MUST work; unknown addresses MUST show a "Page not found" view with navigation.
- **FR-502**: A persistent navigation MUST show Welcome, My Board, Upload, Leaderboard, History, Help and either "Sign in"/"Join" or the signed-in callsign with a link to Profile; views requiring sign-in MUST redirect signed-out visitors to Sign in and return them afterwards.

**Welcome, Join, Sign in, Recover**

- **FR-503**: Welcome MUST show the brand, a plain-language explanation (≤ 120 words), the current month, its state, the submission deadline and time remaining, and "Join & upload" and "Sign in" actions.
- **FR-504**: Join MUST follow the order callsign → choose log → local preview → register (with human verification when configured) → key reveal → acknowledgement → upload, and MUST NOT create an account before the visitor confirms registration after seeing the preview.
- **FR-505**: Key reveal (Join, Recover, key rotation) MUST show the key once in grouped form with Copy and "Save as file" actions, warn that it will not be shown again, keep continue disabled until "I have saved my key" is ticked, warn before leaving the page while unacknowledged, and never write the key to browser storage or the address bar.
- **FR-506**: Sign in MUST accept callsign and key with forgiving formatting, show one generic failure message for any credential failure, explain suspension when reported, and link to recovery instructions.
- **FR-507**: Recover MUST accept callsign and recovery code (with human verification when configured), then show the new key per FR-505; failures MUST show one generic message.

**Upload**

- **FR-508**: Upload MUST accept `.adi`/`.adif` files by drag-and-drop and by a keyboard-accessible file picker, show parsing progress for large files, and present a preview (records, FT8 per open month, locator coverage, potential shots, validation errors) before submission.
- **FR-509**: Upload MUST offer "merge" (default) and "replace this month" modes; replace MUST require explicit confirmation of what will be removed.
- **FR-510**: Upload MUST show progress per batch, announce progress and completion to assistive technology, show a result summary (inserted, duplicates, rejected with reasons, shots gained, new score), and resume an interrupted upload from the first unconfirmed batch without duplication, including after re-sign-in.

**My Board**

- **FR-511**: My Board MUST show a tactical grid sized to the game's region (default 10×10) with column letters west→east and row numbers north→south, a legend, the player's score and rank, and a list of the fleet's machines (type, name, length, destroyed or not) without revealing positions of machines not destroyed.
- **FR-512**: Each cell MUST display exactly one of the states unplayed, miss, hit or destroyed, plus a blocked marker where machines cannot be placed; each state and the blocked marker MUST have a distinct shape symbol, a text label (in legend and accessible name) and a distinct colour; a shot on a blocked cell shows both.
- **FR-513**: Destroyed machines MUST be drawn with an original silhouette of their machine type over their cells.
- **FR-514**: My Board MUST show the counters FT8 used and remaining of the allowance, on-board valid contacts, distinct shots, duplicates, missing locator and out of board, exactly as reported by the server.
- **FR-515**: A geographic layer MUST be switchable on/off, drawing coastline and country outlines from data bundled with the installation (no third-party map service or key), aligned with the identical grid so that cell edges coincide with locator boundaries; if the data cannot load, the tactical grid MUST remain usable with a notice.
- **FR-516**: Selecting a cell MUST show its label, 4-character locator, latitude/longitude bounds, state, blocked status, and for shots the UTC date/time and worked callsign of the shot contact.
- **FR-517**: The board MUST show only server-reported state; the interface MUST NOT contain, derive or store hidden machine positions.

**Leaderboard and History**

- **FR-518**: Leaderboard MUST show rank, callsign, points, shots, hits, destroyed machines, QSO count and achievement badges for each listed player; shared ranks for ties; the viewer's own row highlighted; "provisional" vs "final" label; and a month selector reflected in the address.
- **FR-519**: In `members` visibility mode, signed-out visitors MUST see a sign-in prompt in place of standings and winners on Leaderboard and History.
- **FR-520**: History MUST list past games (month, state, number of players, winner(s) when visible) newest first; a completed game page MUST show the final standings and, when revealed, the full fleet board, the seed and commitment, and the result of recomputing the commitment and layout in the browser ("Verified" / "Verification failed").
- **FR-521**: Deleted players in completed standings MUST be shown as "Deleted player".

**Profile and Help**

- **FR-522**: Profile MUST show callsign, display name, approved aliases (read-only), session expiry, import history, and actions: sign out, sign out everywhere (with confirmation), rotate key (requires current key), download my data (all pages), request deletion (type callsign to confirm) with pending status.
- **FR-523**: Help MUST present rules and FAQ where allowance, fleet composition, scoring values, grace days, region bounds and reveal policy are read from the active game's rules snapshot (never fixed text), plus a link to the privacy notice (FR-538).

**Errors and states**

- **FR-524**: Every server error code MUST map to a plain-language message and a next action: session expired/revoked (sign in and return, keeping unsent upload state), rate limited (retry time, actions disabled until then), daily capacity exhausted (retry after 00:00 UTC), payload too large, game not open (deadline passed), conflict, validation, suspended, network/offline (retry), and unexpected error (reference id).
- **FR-525**: Every data view MUST have loading, empty and error states; loading states longer than 1 second MUST show a visible indicator.

**Accessibility, responsiveness, identity**

- **FR-526**: All functionality MUST be keyboard-operable; the board grid MUST be a single tab stop navigable by arrow keys, Home/End (row), Ctrl+Home/Ctrl+End (grid), with Enter/Space opening cell details and Escape closing them; modal dialogs MUST keep focus inside while open, close with Escape and return focus to the control that opened them.
- **FR-527**: Each view MUST have a unique page title, one main heading and landmarks; each cell MUST have an accessible name with label, locator, state and shot details; form fields MUST have visible labels and associated error messages; status changes MUST be announced via live regions; after each navigation, focus MUST move to the new view's main heading.
- **FR-528**: The interface MUST meet WCAG 2.2 AA: text contrast ≥ 4.5:1 (large text 3:1), non-text/UI contrast ≥ 3:1, visible focus indicator ≥ 2 CSS px with ≥ 3:1 contrast, pointer targets ≥ 24×24 CSS px, no information by colour alone, reflow at 320 CSS px and 200% zoom without loss, and honour reduced-motion preferences.
- **FR-529**: Layouts MUST adapt to mobile (< 600 px), tablet (600–1023 px) and desktop (≥ 1024 px) widths; the board MUST scale to the available width with no horizontal page scrolling from 320 px upward.
- **FR-533** (2026-11-27): A public "Game options" page MUST list every setting a month can use (counting modes, QSO allowance, locator rule, hit mode, fleet presets, scoring, placement, upload grace period, fleet reveal, board area) with its choices, usual value and the current month's value taken from its rules, give example scenarios, and tell members how to ask the organisers for one; it MUST be linked from the rules page and the footer.
- **FR-534** (2026-11-27): Square details MUST NOT show the eligibility mask's per-square review notes (land fraction and historical club activity counts). They are organiser review material (ADR-0007), read as live data by players, and the Deployment row already says whether a square is eligible or blocked. The notes stay in the mask and rules snapshot unchanged.
- **FR-535** (2026-12-06): A player's own board MUST play in what changed since they last looked at it in this browser (last-seen state kept in the browser only): changed squares appear in the order the shots were fired (misses fade in, hits burst with a flash, destroyed squares are stamped), the whole replay within about two seconds, then newly destroyed machines are stamped in the fleet list. A first look in a browser replays the whole board. When it is not a first look, a text line MUST state what is new (hits, misses, squares hit by other players, machines destroyed), so nothing depends on the motion. A Replay button on the board MUST replay the whole month in firing order, and the text line MUST offer to show the new changes again. The live heatmap glow MUST fade between levels, and a square rising to level 2 or above MUST give a single radar ping, but not during the first two minutes of listening. With a reduced-motion preference none of this moves and the replay buttons are not shown.
- **FR-532** (2026-11-27): When enabled (setting `activity.pskreporter`, default on), a selected square of the current board MUST show how many stations were heard transmitting from that square in the last hour and the most recently heard few (callsign, band, mode, time), from PSKReporter via the Worker with a shared 15-minute cache, crediting the source and stating that activity says nothing about the hidden fleet; when unavailable it MUST say so rather than show stale data as current (ADR-0015).
- **FR-537** (2026-11-27; numbered FR-533 until 2026-12-11, which the Game options page already used): Boards of the current game MUST offer an opt-in, per-viewer **live heatmap** (setting `activity.live`, default on): the browser subscribes to the PSKReporter MQTT feed for the board's eligible squares only, keeps a rolling 15-minute window of distinct stations heard transmitting from each square (only bands and modes the month counts, never beacon modes such as WSPR), shows each square's level with its count as text as well as colour, shows connection status, pauses while the page is hidden, and remembers the choice in the browser. While it is on, square details MUST show the live list instead of querying the Worker (ADR-0017).
- **FR-538** (2026-12-28): The privacy notice MUST be a public page of its own (`/privacy`), linked from the footer and the rules page, built from the club's settings and naming each optional third-party service only when this installation uses it. It MUST show the club's own privacy contact (setting `privacy.contact`) and legal basis (setting `privacy.legalBasis`) as plain text when set, and nothing in their place when not. Visitor statistics (Cloudflare Web Analytics) MUST be off unless the club sets its own site token (setting `analytics.cloudflareToken`), and nothing of it may load without one (ADR-0030).
- **FR-536** (2026-11-27; numbered FR-531 until 2026-12-11, which UTC display already used): Because counting rules can differ between months (ADR-0014), every page that shows or accepts a month's contacts (board, upload preview per open month, rules, history) MUST state that month's counting rules in plain words (modes, allowance, locator rule, scoring, upload deadline) from its own rules snapshot; changes made by organisers after a month started MUST be announced on its pages with the date, the old and new values, and what players should do (upload again when modes are widened); next month's counting rules MUST be shown in advance when that game already exists and they differ.
- **FR-530**: The visual identity MUST follow a military/radio theme (gunmetal-grey surfaces, with an original camouflage pattern on large surfaces only; see Clarifications) with an original logo and original silhouettes for the five machine types (tank, artillery battery, fighter squadron, missile launcher, command vehicle), using only artwork and fonts with licences compatible with open-source distribution; concept art MUST NOT be used as geographic data. Originality, licence compatibility and theme fit are confirmed by a recorded design review.
- **FR-531**: All competition dates and times (month boundaries, submission deadline, shot times, import times) MUST be displayed in UTC and labelled "UTC"; time remaining MUST be shown in days and hours.

### Key Entities

- **View route**: a named view with an address pattern and whether sign-in is required.
- **Board cell view**: position (column, row, label), locator, geographic bounds, state, blocked flag, optional shot details and destroyed-machine reference, and its accessible description.
- **Counters**: the six reported counters plus allowance.
- **Leaderboard row view**: rank, callsign or "Deleted player", points, shots, hits, destroyed, QSO count, achievements, is-me flag.
- **Upload session**: parsed file summary, preview figures, mode, batches and their confirmation status — kept only in the page until done.
- **Fleet reveal view**: revealed machines and cells, seed, commitment and verification result.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-501**: At least 90% of first-time testers complete Welcome → saved key → first upload finished within 5 minutes using a 5,000-record log.
- **SC-502**: Every view has zero serious or critical issues in an automated accessibility scan, and a keyboard-only tester completes join, upload, board inspection, leaderboard month change and sign-out without a pointing device.
- **SC-503**: At 320 px width and at 200% zoom, every view shows no horizontal page scroll and every board cell is at least 24×24 px.
- **SC-504**: With the geographic layer on, grid lines coincide with true locator boundaries to within 1 screen pixel at the default board size.
- **SC-505**: In a greyscale rendering, testers identify each of the five cell indications correctly in 100% of trials.
- **SC-506**: 100% of rule values on Help match the active game's rules snapshot after the snapshot is changed, with no code change.
- **SC-507**: 100% of documented server error codes have a mapped message and action.
- **SC-508**: After sign-in, My Board is readable within 2 seconds on a mid-range phone over a typical 4G connection.
- **SC-509**: Verification results are displayed for 100% of completed games with a revealed fleet, and a deliberately altered layout shows "Verification failed".

## Assumptions

- Log parsing, preview figures, batching and resumption rules are provided by 003-adif-parsing-and-chronological-imports; this feature presents them.
- Identity behaviour (keys, sessions, recovery, deletion) is specified in 004-player-identity-credentials-and-sessions; all data shapes come from the API contract in 006-leaderboards-history-and-game-lifecycle.
- Board geometry, cell labels and locator conversion follow 001-game-engine-maidenhead-and-scoring; blocked cells come from the game's eligibility mask (002-fleet-generation-and-deployment-eligibility). Shots on blocked cells are always misses (clarification C-3).
- Supported browsers: the latest two versions of Chrome, Edge, Firefox and Safari (desktop and mobile).
- Text is English only for the trial; strings are kept in one place to allow later translation.
- The supplied War Machines concept art is visual inspiration only; all shipped artwork is original.
