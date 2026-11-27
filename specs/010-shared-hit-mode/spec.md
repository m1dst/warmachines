# Feature Specification: Shared hits ("first come, first served") mode

**Feature Branch**: `010-shared-hit-mode`

**Created**: 2026-11-27

**Status**: Accepted

**Input**: Product owner: "If someone else makes a hit, that is shown to everyone and you can't hit it again. Meaning first come, first served. We might try that mode one month."

## Clarifications

### Session 2026-11-27

- Q: Who counts as first to hit a square? → A: The contact made earliest **on the air** (QSO time), whenever it is uploaded. Ties in the same second are broken by the QSO fingerprint, then the player id, so results never depend on upload order and can always be replayed. A late upload of an earlier QSO can take a hit from another player while the month is open (results are provisional until it closes).
- Q: What happens to a later contact with a square someone else already hit? → A: It uses allowance and scores nothing ("taken"), like working a square you already shot.
- Q: Who gets the destroy bonus when a machine's squares were hit by different players? → A: Whoever made the last hit that completed the machine (the latest of its claims, by the same ordering).
- Q: What do other players see? → A: The square shown as hit, with the callsign of the player who hit it.
- Q: Are misses shared? → A: No. Only hits are claimed; everyone can still shoot any square that is not hit.
- Q: Which players take part in the claims? → A: Players whose account is active. Suspended players' contacts claim nothing (a later recomputation releases their squares); deleted players' contacts are removed by deletion processing.
- Q: Can the mode change during a month? → A: No. It is part of the month's frozen rules (`hitMode`), chosen before the month is created (default rules, or `game prepare <YYYY-MM> --hit-mode shared`). The ADR-0014 exception covers counting rules only.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Race for the hidden fleet (Priority: P1)

In a shared-hits month, each machine square can be hit once for everyone. Players see the squares others have hit, and by whom, and race to hit the remaining machine squares first.

**Independent Test**: Two players upload logs that both contact the same machine square; the one with the earlier QSO time scores the hit and the square shows as hit by them on both players' boards; the other player's contact is "taken" (allowance used, no points).

**Acceptance Scenarios**:

1. **Given** a shared-hits month and two players who both contacted a machine square, **When** both have uploaded, **Then** only the player with the earlier QSO time scores the hit, regardless of who uploaded first.
2. **Given** a square already hit by player A, **When** player B's later contact with it is counted, **Then** B's contact uses one allowance slot, scores nothing and B's board shows the square as hit by A.
3. **Given** a machine whose squares were hit by different players, **When** its last square is hit, **Then** the destroy bonus goes to the player who made that last hit and the machine shows as destroyed on every player's board.
4. **Given** player B later uploads a contact that is earlier than A's claimed hit, **When** results are recomputed, **Then** B now holds that hit and A's contact becomes "taken"; both scores change.
5. **Given** an individual-mode month (the default), **Then** nothing changes from today: every player hunts the fleet separately.

### Edge Cases

- Two contacts with the same square in the same second: the tie-break (fingerprint, then player id) decides, deterministically.
- A player's own second contact with a square they already hit stays a "repeat square" (as in individual mode).
- Misses are never shared.
- Replay, rebuild and verification compute all players of the month together and match the stored results exactly.

## Requirements *(mandatory)*

- **FR-1001**: Rules MUST carry an optional `hitMode` (`individual` | `shared`); absent means `individual`, so existing games are unaffected. It is frozen with the month's rules.
- **FR-1002**: In `shared` mode each player's consumed contacts MUST be selected exactly as in individual mode (modes, locator rule, earliest N); the hit on each machine square MUST then belong to the earliest consumed contact of any active player by (QSO time, fingerprint, player id).
- **FR-1003**: A consumed contact with a machine square claimed by another player MUST use allowance and score nothing (outcome "taken"); a machine MUST count as destroyed when all its squares are claimed, and the destroy bonus MUST go to the player holding the latest of those claims.
- **FR-1004**: Every player's board in a shared month MUST show all claimed squares with the claiming player's callsign, and machines destroyed by anyone; misses MUST stay private to the player who made them.
- **FR-1005**: The server MUST recompute every active player of a shared month whenever any player's contacts for it change; rebuild, replay verification and disputes MUST use the same whole-month computation.
- **FR-1006**: The rules pages and the "What counts" box MUST explain the mode whenever a month uses it.
- **FR-1007**: Organisers MUST be able to choose the mode for a single month without changing the defaults (`game prepare <YYYY-MM> --hit-mode shared`), or for all new months via the default rules.

## Success Criteria *(mandatory)*

- **SC-1001**: For any set of uploads in any order, the shared-month results are identical (property test over shuffled upload orders).
- **SC-1002**: `npm run admin -- game verify` reports no differences for shared months.
