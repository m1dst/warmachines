# Feature Specification: Replacement games

**Feature Branch**: `015-replacement-games`

**Created**: 2026-12-10

**Status**: Accepted

Design record: [ADR-0025](../../docs/decisions/0025-replacement-games.md).

**Input**: Product owner: "Can you close off the current war machines game early and generate another. Run it in the same place, new machine locations and add some armour." Follow-up: "I don't want it to be first come first served." Chosen approach: support starting a new game part-way through a month, rather than waiting for the next month.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Replace the running game (Priority: P1)

Part-way through a month, the organiser decides the running game should stop and a fresh one should take its place for the rest of the month: for example, December 2026 is too easy, so on 10 December they end it and start a new game on the same board with new machine positions and armour 2. They run one organiser command. The running game ends at that moment and is finalised (standings frozen, fleet revealed if its rules say so). The replacement game starts at the same moment and runs to the end of the month, with its own rules, fleet and fleet commitment.

**Why this priority**: This is the request. Without it the club must either let an unwanted game run on or have no game for the rest of the month.

**Independent Test**: In a test installation with a running month that has contacts, run the replace command. Check that the old game is completed with its standings, a new game is active from that moment to the end of the month with the chosen rules, and contacts are attributed to the right game.

**Acceptance Scenarios**:

1. **Given** December 2026 is active with contacts from two players, **When** the organiser replaces it on 10 December at 14:00 UTC with armour 2 on the same board, **Then** December 2026 is completed with an end time of 10 December 14:00 UTC and final standings, and a new game is active from 10 December 14:00 UTC to 1 January 00:00 UTC with armour 2, individual hit mode, the same board, and a newly drawn fleet with a new fleet commitment.
2. **Given** the replacement game is active, **When** a player uploads a log covering all of December, **Then** only contacts made at or after 10 December 14:00 UTC become shots in the replacement game, and they use the replacement game's full allowance.
3. **Given** the replacement game is active, **When** a player uploads a contact made on 5 December, **Then** it is not counted in any game and the upload preview says it falls before the current game started.
4. **Given** the organiser does not pass a rules option (for example no `--region`), **Then** the replacement keeps that rule from the game it replaces, so "same place, new fleet" needs only the options that change.
5. **Given** the organiser asks for armour together with first-come-first-served (shared) hit mode, **Then** the command is refused with the same message as when preparing a month.

---

### User Story 2 - Players see the change clearly (Priority: P1)

Players opening the site after a replacement see the new game as the current game, with a short note that it replaced the earlier game on a given date. The earlier game appears in history like any completed game, with its standings and month-in-numbers summary.

**Why this priority**: Without it, players are confused about why their board was reset and where their earlier hits went.

**Independent Test**: After a replacement, load the board, leaderboard, rules and history pages as a player and as a visitor.

**Acceptance Scenarios**:

1. **Given** a replacement game is active, **When** a player opens the board, **Then** they see the replacement game's board, rules (including armour) and their results in it, plus a note such as "This game replaced the earlier December 2026 game on 10 Dec 2026".
2. **Given** a replacement has happened, **When** anyone opens history, **Then** both games of December 2026 are listed separately with names that tell them apart (for example "December 2026" and "December 2026 (game 2)"), each with its own dates, standings and summary.
3. **Given** a replaced game, **When** anyone views its completed page, **Then** it shows that it was ended early, and when.

---

### User Story 3 - Normal monthly cycle continues (Priority: P2)

After a replacement, everything else carries on as before: the replacement game is finalised automatically when its submission window closes (end of month plus the grace days), and the next month's game is created by the daily job as normal.

**Why this priority**: The organiser should not have to do anything extra after the replacement.

**Independent Test**: Advance the clock past the end of the month and past the submission window in a test installation and run the daily job.

**Acceptance Scenarios**:

1. **Given** a replacement game for December 2026, **When** the daily job runs on 1 January 2027, **Then** January 2027 is created as normal and becomes the current game.
2. **Given** a replacement game for December 2026, **When** the daily job runs after its submission window closes, **Then** the replacement game is finalised with its standings and summary.
3. **Given** a month with no replacement, **Then** its behaviour, identifiers and results are exactly as before this feature.

---

### Edge Cases

- **Replacing a replacement**: a replacement game may itself be replaced later in the same month; each new game gets the next number ("game 3", and so on). At most one game is active at any time.
- **Replacing a game that has not started or is already finished**: refused. Before a month starts, the organiser should prepare or regenerate it instead; after the month ends there is nothing to replace.
- **Replacing in the last hours of a month**: allowed, but the command warns when less than 24 hours of play would remain.
- **Uploads in flight**: an upload that is being processed at the moment of replacement is attributed by contact time, so the result is the same whatever the order: contacts before the replacement moment belong to the old game (which is now closed, so they no longer change it), contacts at or after it belong to the new game.
- **Late uploads for the replaced game**: once replaced, the old game accepts no more contacts (as with any early finalise). The command warns the organiser and asks for typed confirmation.
- **Contacts exactly at the replacement moment**: belong to the replacement game (the window starts inclusive, the old game's window ends exclusive).
- **Upload deadline months** (`uploadWithinHours`): the deadline is measured as before; a contact made before the replacement moment never counts for the replacement, whatever its upload time.
- **Team and first-come months**: a replacement may use any hit mode, armour or other option that preparing a month allows, with the same validation.
- **Hidden fleets**: the replaced game's fleet is revealed on finalise if its rules say so; the replacement's fleet stays hidden until it completes. Neither fleet's positions appear in any player or public response before its game completes.
- **QSO retention and deletion**: a replacement game is kept, purged and replayed by the same rules as any other game.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-1501**: The organiser tooling MUST offer a single command that, for the currently active game, ends it at the current moment, finalises it, and creates a replacement game starting at that same moment and ending when the calendar month ends. The replacement's rules MUST start from the replaced game's rules, changed only by the options given. The command MUST take the same rules options as preparing a month (hit mode, armour, hidden fleet, region, fleet preset, bands, modes, upload deadline) and MUST validate them the same way.
- **FR-1502**: The command MUST require typed confirmation, MUST print what will happen (old game, end moment, new game's rules and window, the fact that the old game will accept no more uploads), and MUST support a dry run that changes nothing.
- **FR-1503**: Ending the old game and creating the replacement MUST happen together: if either fails, neither takes effect, and there MUST never be two active games at once.
- **FR-1504**: The replaced game's end moment MUST be recorded and shown; its final standings, ranking, month-in-numbers summary and fleet reveal MUST work exactly as for any finalised game, computed only from contacts made before its end moment.
- **FR-1505**: The replacement game MUST have its own immutable rules snapshot, newly drawn fleet, fleet commitment, rules hash, results, finalisation and summary, and MUST be identifiable separately from the replaced game in every page, API response, admin command and audit entry.
- **FR-1506**: Contacts MUST be attributed to the game whose window contains the contact's time. A contact before a replacement game's start MUST NOT count for it. Each game's allowance applies separately.
- **FR-1507**: The "current game" shown to players and visitors MUST be the game whose window contains the present moment.
- **FR-1508**: The daily job MUST keep creating each calendar month's first game as before, and MUST finalise replacement games when their submission window closes.
- **FR-1509**: Months without a replacement MUST keep their identifiers and produce byte-identical results to before this feature (verified by replaying existing games).
- **FR-1510**: The board, leaderboard and history MUST show that a game replaced another (with the date) and that a game was ended early (with the date), using text and not only colour.
- **FR-1511**: The upload preview MUST tell players how many contacts fall before the current game's start and are therefore not counted.
- **FR-1512**: Every replacement MUST write an audit entry naming the old game, the new game, the end moment and the new rules hash.
- **FR-1513**: The organiser runbook MUST describe the command, and the Game options page MUST describe replacement games and how they combine with the other options.
- **FR-1514**: A replacement MUST be refused for a game that has not started, has ended, or is completed.

### Key Entities

- **Game**: gains an optional link to the game it replaced, and a sequence number within its month (1 for the month's first game). Its window may now start or end part-way through a month. Each game still has exactly one immutable rules snapshot and fleet.
- **Replacement**: the act of ending one game and starting its successor at one moment, recorded in the audit log.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: An organiser can end the running game and have its replacement accepting uploads within 2 minutes, with one command.
- **SC-002**: There is no moment during the month when players have no current game to upload to.
- **SC-003**: Replaying every existing game after this feature gives results identical to those stored.
- **SC-004**: In a test with contacts on both sides of the replacement moment, 100% of contacts are counted in the correct game and none in both.
- **SC-005**: Players can tell from the board alone, without asking the organiser, that the game was replaced and when.

## Assumptions

- The first use is December 2026: replace on the day of deployment, same board (`central-europe-v1`), fresh fleet, armour 2, individual hit mode (not first come, first served). The current fleet covers 14 squares, so with armour 2 a player needs 28 hits to destroy it all; the 250-contact allowance leaves room for that, so the standard fleet is kept.
- A replacement always runs to the end of the calendar month in which it starts; replacements that span months, or start at a future moment, are out of scope.
- The replacement gets the full allowance from its rules (not the allowance left over from the old game).
- Contacts uploaded before the replacement and dated after the replacement moment cannot exist (contacts cannot be in the future), so no contacts move between games.
- Rankings across games (season tables, if any) treat a replacement game as a separate game.
- The month's first game keeps its existing identifier format, so existing links and history stay valid.
