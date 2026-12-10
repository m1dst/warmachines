# Feature Specification: Leaderboards, History and Game Lifecycle

**Feature Branch**: `006-leaderboards-history-and-game-lifecycle`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "Monthly UTC games (`YYYY-MM`) created idempotently and race-safely (daily schedule, first access, organiser prepare); states scheduled/active/closed/completed; submission grace period; finalisation with final ranks and immutable snapshots; optional fleet reveal with seed and commitment verification; leaderboard (rank, callsign, points, shots, hits, destroyed, QSO count; month selection; public vs members visibility); tie-breakers; achievements; history list; the complete versioned public/player API contract with stable error codes and caching rules. Source: WAR_MACHINES_SPEC.md §5, §6, §10, §11."

> **Later change (spec 015, ADR-0025):** a game may now end part-way through its month and be replaced by another game (`YYYY-MMb`) for the rest of the month. The current game is the one whose window holds the present, not simply the `YYYY-MM` of today. See [spec 015](../015-replacement-games/spec.md).

## Clarifications

### Session 2026-11-27

- Q: Until when are a month's imports accepted? → A: Until month end + `submissionGraceDays` (default 3); then the game is finalised and immutable. (C-1)
- Q: Who appears on the leaderboard and how are ties ranked? → A: Players with zero eligible QSOs do not appear; ties share a rank (1, 1, 3); suspended and deleted players are hidden from current leaderboards. (C-7)
- Q: What happens to a deleted player's standings? → A: Completed games' final standings are retained and shown as "Deleted player"; the player's results for non-completed games are removed. (C-14)
- Q: Who can see leaderboards? → A: Club setting `public` (default) or `members` (any signed-in player). (C-16)
- Q: When and how is the fleet revealed? → A: After finalisation, when the rules say `revealFleetOnCompletion` (default true), together with the seed so anyone can recompute the layout and check the commitment published at game creation. (C-18)
- Q: Does a later suspension change a completed game's standings? → A: No. Ranking eligibility is decided once at finalisation (active players with ≥ 1 eligible QSO); afterwards standings never change, except that deleted players are labelled "Deleted player".
- Q: When is the next month's game created ahead of time? → A: On the last day of a month the daily scheduled run also prepares the next month's game (state `scheduled`), so its commitment is public before play starts. Any game is otherwise created on demand for the current month.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A game exists for every month without manual work (Priority: P1)

When a new UTC month begins, a game for that month exists with its rules frozen and its secret fleet committed — whether the first event is the daily schedule, a visitor opening the site, or a player uploading. Even if many requests arrive at once, there is exactly one game and one fleet.

**Why this priority**: Every other capability (imports, boards, leaderboards) needs the month's game.

**Independent Test**: On an installation with no game for the current month, send 100 simultaneous "current game" requests; exactly one game and one fleet exist and every response reports the same game, rules hash and commitment.

**Acceptance Scenarios**:

1. **Given** no game for 2026-12 and the time is 2026-12-01T00:00:05Z, **When** the current game is requested, **Then** game `2026-12` exists with start 2026-12-01T00:00:00Z, end 2027-01-01T00:00:00Z, submission close 2027-01-04T00:00:00Z (grace 3 days), state `active`, a rules snapshot and a fleet commitment.
2. **Given** 100 concurrent first requests, **When** they complete, **Then** one game row and one set of machines exist and all responses carry the same commitment.
3. **Given** the club changes default rules on 2026-12-10, **When** game `2026-12` is viewed, **Then** its rules are unchanged; game `2027-01` uses the new rules.
4. **Given** 2026-12-31 and the daily schedule runs, **Then** game `2027-01` exists in state `scheduled` with a published commitment.

---

### User Story 2 - See the monthly leaderboard (Priority: P1)

Anyone (or any signed-in member, if the club restricts it) sees the month's standings: rank, callsign, points, shots, hits, machines destroyed, QSO count and achievements, ordered by the published tie-breakers, and can switch to earlier months.

**Why this priority**: The leaderboard is how the competition is decided.

**Independent Test**: Seed results including exact ties, partial ties broken by each tie-breaker, a zero-QSO player, a suspended player and a deleted player; verify order, ranks and inclusion; switch visibility to members and verify access rules.

**Acceptance Scenarios**:

1. **Given** players A (12 pts, 1 destroyed, 5 hits), B and C (both 12 pts, 1 destroyed, 7 hits, equal QSOs-to-final-score and equal last scoring time), **Then** B and C share rank 1 and A is rank 3.
2. **Given** D and E equal on points, destroyed and hits, where D needed 140 QSOs to reach the final score and E needed 120, **Then** E ranks above D; if they also needed the same number, the earlier last scoring contact ranks higher.
3. **Given** a player with zero eligible QSOs, **Then** they are not listed.
4. **Given** a suspended or deleted player in an active game, **Then** they are not listed and ranks are computed without them.
5. **Given** visibility `members`, **When** a signed-out visitor requests a leaderboard, **Then** access is refused with "sign-in required"; a signed-in player receives it.
6. **Given** game `2026-10` exists, **When** the leaderboard for `2026-10` is requested, **Then** that month's standings are returned.

---

### User Story 3 - Months close, finalise and stay fixed (Priority: P1)

After month end, players have the grace period to upload late logs for that month. When it ends, the game is finalised: final ranks are recorded, results become immutable, and later uploads for that month are refused.

**Why this priority**: Fair, final results are the competition's outcome and a constitution principle.

**Independent Test**: Advance the clock through end, grace and finalisation; verify imports are accepted during grace, refused after; final ranks recorded once; repeated/concurrent finalisation changes nothing; rebuild requests refused for completed games.

**Acceptance Scenarios**:

1. **Given** game `2026-11` and time 2026-12-02T10:00Z (within grace), **When** a player imports November QSOs, **Then** they are accepted and the game's state is `closed`.
2. **Given** time 2026-12-04T00:00:00Z or later, **When** a player imports November QSOs, **Then** they are refused as "game not open for submissions".
3. **Given** submission has closed, **When** the daily schedule runs or anyone first views that game, **Then** the game is finalised once: final ranks stored, state `completed`, fleet revealed if the rules say so.
4. **Given** two finalisation attempts at the same moment, **Then** the stored ranks and finalisation time are those of a single finalisation.
5. **Given** a completed game, **When** a rebuild is requested, **Then** it is refused as "game completed"; **When** the club later changes rules or suspends a listed player, **Then** the standings are unchanged.

---

### User Story 4 - Verify the hidden fleet after the game (Priority: P2)

After a completed game whose rules allow it, anyone can see where every machine was, the seed and the inputs used, and confirm the layout matches the commitment published when the game was created.

**Why this priority**: Builds trust in a game whose answer was hidden all month.

**Independent Test**: Complete a game with reveal enabled; fetch the reveal; recompute the commitment and the layout from seed + rules + mask and compare; confirm the reveal is unavailable before completion and when reveal is disabled.

**Acceptance Scenarios**:

1. **Given** a completed game with reveal enabled, **When** the fleet is requested, **Then** machine positions, seed, canonical layout and commitment are returned, and hashing seed + canonical layout reproduces the commitment.
2. **Given** an active or closed game, or a completed game with reveal disabled, **When** the fleet is requested, **Then** it is "not found", and no other response contains the seed or unhit machine cells.

---

### User Story 5 - Browse history (Priority: P2)

Visitors browse past months: state, dates, number of players, winners (if visible), and whether the fleet was revealed, newest first.

**Why this priority**: Long-term engagement and transparency.

**Independent Test**: Seed several games in different states; history lists them newest first with correct fields; winners hidden for signed-out visitors when visibility is `members`.

**Acceptance Scenarios**:

1. **Given** completed, closed and active games, **When** history is requested, **Then** all non-scheduled games are listed newest first with state, dates, player count and reveal flag.
2. **Given** a completed game with a tie for first, **Then** both winners are listed.
3. **Given** visibility `members` and a signed-out visitor, **Then** winners are omitted.

---

### User Story 6 - Integrators rely on a stable, documented API (Priority: P2)

The web client, tests and any club tooling rely on one documented, versioned API with typed request and response shapes, stable error codes and predictable caching.

**Why this priority**: Prevents drift between features and enables contract testing.

**Independent Test**: Contract tests call every documented route and validate status codes, response shapes, error codes and cache headers against the contract document.

**Acceptance Scenarios**:

1. **Given** any documented route, **When** called as documented, **Then** the response matches the documented shape and cache directive.
2. **Given** any failure, **Then** the response uses the error envelope with a code from the stable list and the documented status; unexpected failures return "internal error" with a request reference and no internal detail.

---

### Edge Cases

- Month boundaries in UTC: a QSO at 2026-11-30T23:59:59Z belongs to `2026-11`; one at 2026-12-01T00:00:00Z to `2026-12`.
- December → January rollover produces `2027-01`; February in leap years ends at March 1.
- No player ever uploads in a month: the game still finalises with an empty leaderboard; history shows 0 players and no winner.
- Every listed player has 0 points: all share rank 1.
- Finalisation is triggered lazily long after the deadline (no traffic, schedule missed): it uses the same stored results, so the outcome is identical.
- A deadline passes while an import batch is in flight: the batch is accepted only if it is processed before the deadline; otherwise refused.
- A game is requested for a month that does not exist (e.g. `2031-05`, `2026-13`): "not found" (or validation failure for malformed ids); no game is created by reading arbitrary months.
- Grace days configured as 0: submission closes at month end.
- A player deleted after finalisation: shown as "Deleted player" with unchanged rank and figures.
- The schedule runs twice in a day or concurrently with first-access creation: no duplicate games or fleets.
- Fleet regeneration requested after the game started or after any QSO references it: refused.

## Requirements *(mandatory)*

### Functional Requirements

**Calendar and creation**

- **FR-601**: Each game MUST correspond to one UTC calendar month, identified `YYYY-MM`, starting at the first day 00:00:00 UTC (inclusive) and ending at the first day of the next month 00:00:00 UTC (exclusive).
- **FR-602**: Game creation MUST be idempotent and race-safe: however many creators run concurrently, exactly one game and one fleet exist per month, and all callers observe the same game.
- **FR-603**: The current month's game MUST be created on demand by the daily scheduled run, by the first request needing the current game (current-game query or import), or by the organiser's prepare command; on the last day of a month the scheduled run MUST also prepare the next month's game. Reading a game by id MUST NOT create it.
- **FR-604**: At creation the game MUST freeze an immutable rules snapshot (allowance, fleet, scoring, placement options, grace days, reveal flag, region, eligibility mask, rules and engine versions) and its content hash; later settings changes MUST affect only games created afterwards. Sole exception: an organiser MAY change the counting rules (`modes`, `locatorRequired`) of a game that is not yet completed with the audited `game set-modes` / `game require-locator` commands, which keeps the fleet and commitment, records old and new rules hashes, and recomputes results (ADR-0014).
- **FR-605**: At creation the game MUST publish a fleet commitment; the seed and machine positions MUST NOT be disclosed until revealed.
- **FR-606**: Fleet regeneration (organiser, 007-organiser-operations-and-data-recovery) MUST be permitted only before the game starts and while no QSO references the game.

**States and submissions**

- **FR-607**: Each game MUST report its state: `scheduled` (before start), `active` (start ≤ now < end), `closed` (after end, not yet finalised) or `completed` (finalised).
- **FR-608**: Imports for a game MUST be accepted only from its start until month end + `submissionGraceDays` (default 3); afterwards any change to that game's QSOs MUST be refused as "game not open". The deadline MUST be published with the game.

**Finalisation and immutability**

- **FR-609**: After submission closes, the game MUST be finalised by the daily scheduled run or lazily on the first request concerning it, whichever comes first: final ranks recorded, finalisation time stored, state `completed`, and the fleet revealed if the rules say so. Finalisation MUST be idempotent and race-safe.
- **FR-610**: Completed games MUST be immutable: standings, final ranks, rules and fleet never change; rebuild requests and imports for them MUST be refused as "game completed" or "game not open"; later configuration changes and suspensions MUST NOT alter them; deleted players remain with label "Deleted player".

**Leaderboard**

- **FR-611**: Leaderboard rows MUST show rank, callsign (or "Deleted player"), points, shots (distinct squares shot), hits, machines destroyed, QSO count (eligible QSOs counted against the allowance) and achievements.
- **FR-612**: Ordering MUST be: points ↓, machines destroyed ↓, hits ↓, QSOs needed to reach final score ↑, time of last scoring contact ↑; players equal on all keys share a rank and the next rank skips (1, 1, 3); players with zero points compare equal on the last two keys.
- **FR-613**: Players with zero eligible QSOs MUST NOT be listed; suspended and deleted players MUST NOT be listed for non-completed games; for completed games the finalised standings are shown as frozen at finalisation.
- **FR-614**: The leaderboard MUST be available for any existing non-scheduled game (month selection) and MUST label standings as provisional or final.
- **FR-615**: Leaderboard visibility MUST follow the club setting: `public` (default) — anyone; `members` — only signed-in players, otherwise refused as "sign-in required"; the same rule applies to winners in history.
- **FR-616**: Achievements (first machine destroyed, three machines destroyed, entire fleet destroyed) MUST be displayed with each player's row and MUST NOT affect ranking.

**History and reveal**

- **FR-617**: History MUST list all non-scheduled games newest first with id, state, start, end, submission deadline, finalisation time, number of listed players, winner(s) (rank-1 players, subject to FR-615) and reveal flag, paginated in pages of at most 24.
- **FR-618**: For completed games with reveal enabled, the system MUST publish every machine's type, name, length and cells, the seed, the canonical layout and the commitment, such that hashing seed + canonical layout reproduces the commitment and recomputing placement from seed + rules + mask reproduces the layout; otherwise the fleet MUST be "not found".

**API contract**

- **FR-619**: All public and player operations MUST be exposed under one versioned API (v1) whose routes, request and response shapes, authentication requirements, error codes and cache directives are documented in a single contract.
- **FR-620**: Every error MUST use one envelope with a code from a stable, documented list and a documented status; unexpected failures MUST return "internal error" with a request reference and no internal detail.
- **FR-621**: Public, unchanging resources (rules snapshots, revealed fleets) MUST be cacheable for at least 24 hours and public completed leaderboards for at least 1 hour; changing public resources for at most 60 seconds; personal and authentication responses MUST NOT be cached.
- **FR-622**: No public or player response, before reveal, MUST contain the fleet seed or any machine cell the requesting player has not hit (except cells of machines that player destroyed).
- **FR-623**: A player's own game state (counters, shots with outcomes, destroyed machines, score, rank, achievements) MUST be available only to that player; a rebuild of their own results MUST be available for non-completed games, rate-limited to 10 per hour.
- **FR-624**: Health and version information MUST be public and MUST NOT reveal secrets, configuration values or player data.

### Key Entities

- **Game**: one UTC month; id, start, end, submission deadline, state, rules snapshot and hash, versions, region and mask ids, fleet commitment, finalisation time, revealed flag.
- **Fleet / Machine**: the month's hidden machines: type, name, length, cells; secret until reveal.
- **Player result**: one player's computed outcome for a game (points, shots, hits, destroyed, QSO count, counters, tie-break keys, achievements) and, once completed, final rank.
- **Leaderboard entry**: a ranked, displayable view of a player result.
- **Fleet reveal**: machines, seed, canonical layout, commitment, rules hash and mask id for verification.
- **Error code**: stable identifier with status and meaning.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-601**: In 100% of runs of 100 concurrent first requests at a month boundary, exactly one game and one fleet exist and all responses report the same commitment.
- **SC-602**: Every game is finalised within 24 hours after its submission deadline even with no visitor traffic, and immediately upon the first request after the deadline.
- **SC-603**: Replaying a completed game from its stored QSOs, rules and fleet reproduces 100% of non-deleted players' final figures and relative ranks.
- **SC-604**: For 100% of revealed games, independent recomputation confirms the commitment and layout; 100% of deliberately altered layouts fail verification.
- **SC-605**: An automated scan of every public and player response before reveal finds 0 seeds and 0 unhit machine cells.
- **SC-606**: A leaderboard of 250 players is displayed to a viewer within 2 seconds.
- **SC-607**: 100% of documented routes have passing contract tests, and 100% of error codes are documented with status and meaning.
- **SC-608**: Changing club settings after a game's creation changes 0 existing games.

## Assumptions

- QSO eligibility, shot resolution, scoring, achievements and ranking keys are computed by the engine in 001-game-engine-maidenhead-and-scoring; fleet placement, canonical layout format and commitment come from 002-fleet-generation-and-deployment-eligibility; imports and per-import recomputation from 003-adif-parsing-and-chronological-imports.
- Authentication, sessions and the persistent schema are defined in 004-player-identity-credentials-and-sessions; screens in 005-game-board-and-member-experience; organiser commands (prepare, regenerate, finalise, rebuild, verify) in 007-organiser-operations-and-data-recovery.
- The hosting platform's scheduled trigger runs at least once per day; correctness never depends on it because creation and finalisation also happen on access.
- "Number of listed players" counts players appearing on the leaderboard (FR-613).
