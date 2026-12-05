# Feature Specification: Armoured machines, team months and hidden fleets

**Feature Branch**: `012-armour-team-hidden-fleet`

**Created**: 2026-12-05

**Status**: Accepted

**Input**: Product owner: "Another cool rule we could enable for some games, each machine requires multiple hits to destroy it. Also perhaps multiple hits from different people, making it a team event. Both people could score then. It would be good to also for some games to hide the fleet size so players don't know what they are looking for and only find out once one is destroyed."

Design record: [ADR-0021](../../docs/decisions/0021-armour-team-hidden-fleet.md).

## Clarifications

### Session 2026-12-05

- Q: What needs the extra hits, each square or the whole machine? → A: Each square. Every square of a machine needs N hits; the board shows a damaged square, e.g. `1/2`.
- Q: In an individual month, can one operator hit a square twice? → A: Yes, with a contact with a different station. The same station twice is a repeat square.
- Q: In a team month, who scores? → A: Everyone whose hit counts scores it, and everyone who hit a machine gets its destroy bonus when it is destroyed.
- Q: With a hidden fleet, what do players see before the month is final? → A: Nothing about the fleet (not the count or sizes) until a machine is destroyed; then that machine appears. Everything is revealed when the month is finalised.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Armoured machines (Priority: P1)

In an armoured month, every machine square needs several hits.

**Acceptance Scenarios**:

1. **Given** armour 2 in an individual month, **When** a player hits a machine square and later works a different station in the same square, **Then** both contacts score a hit and the square is knocked out.
2. **Given** the same, **When** the second contact is with the same station, **Then** it is a repeat square: allowance used, nothing scored, the square still shows `1/2`.
3. **Given** a machine with some squares knocked out and some only damaged, **Then** it is not destroyed until every square is knocked out.

### User Story 2 - Team months (Priority: P1)

The whole club fires at one board; hits from different operators add up.

**Acceptance Scenarios**:

1. **Given** a team month with armour 2 and two players who each worked a machine square, **Then** both score a hit and the square is knocked out; a third player's later contact with it is "too late" (allowance used, nothing scored).
2. **Given** a machine destroyed by hits from several players, **Then** every one of them gets the destroy bonus.
3. **Given** a team month, **Then** every board shows who hit each machine square and its damage; misses stay private.

### User Story 3 - Hidden fleet (Priority: P2)

Players do not know what they are looking for.

**Acceptance Scenarios**:

1. **Given** a hidden-fleet month, **Then** public rules show no fleet, the rules hash is withheld, and the board lists no machines until one is destroyed.
2. **Given** a machine is destroyed, **Then** it appears in the player's fleet list.
3. **Given** the month is finalised, **Then** the full rules, rules hash and fleet are public and verifiable as before.

## Requirements *(mandatory)*

- **FR-1201**: Rules MUST carry optional `armour` (1–5), `hitMode: 'team'` and `hideFleet`; absent values MUST give exactly the previous results.
- **FR-1202**: `armour` above 1 MUST be rejected with `hitMode: 'shared'`.
- **FR-1203**: Team months MUST be computed for the whole month, in an order-independent way (QSO time, fingerprint, player id), like shared months.
- **FR-1204**: With `hideFleet`, no public response before finalisation MUST reveal the fleet's make-up, including through the rules hash.
- **FR-1205**: Organisers MUST be able to set each option for one month (`game prepare --hit-mode team --armour N --hide-fleet`) or for all new months via the default rules.
- **FR-1206**: The rules pages, game options page and "What counts" box MUST explain each option when a month uses it.

## Success Criteria *(mandatory)*

- **SC-1201**: Team-month results are identical for any order of players and contacts (property test).
- **SC-1202**: Existing individual and shared months recompute unchanged (existing engine and Worker tests pass unmodified).
