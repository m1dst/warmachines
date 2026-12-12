# Feature Specification: Fog handicap for individual players

**Feature Branch**: `018-player-fog-handicap`

**Created**: 2026-12-12

**Status**: Implemented

**Input**: Product owner: "Some players are finding this game very easy. How can we handicap some players and leave others playing normally?" Fewer contacts would not help, because those players solve the board in very few shots, and a daily shot limit only slows them down, because the score does not depend on when a hit is made. They win by deduction: hit a square, see the result straight away, then walk along the machine. The handicap must take that feedback away from them alone: organisers put individual players under fog or thick fog while everyone else in the same month plays normally.

Builds on: [017 fog and thick fog](../017-fog-of-war/spec.md) (what each strength hides, how hiding is enforced, the fog's look and the clearing reveal), [006 leaderboards, history and game lifecycle](../006-leaderboards-history-and-game-lifecycle/spec.md) (leaderboard, finalisation), [007 organiser operations](../007-organiser-operations-and-data-recovery/spec.md) (admin tools, audit log), [010 shared hit mode](../010-shared-hit-mode/spec.md), [012 armour, team games and hidden fleet](../012-armour-team-hidden-fleet/spec.md), [014 end-of-game moments](../014-end-of-game-moments/spec.md), [015 replacement games](../015-replacement-games/spec.md), [016 battle certificates](../016-battle-certificates/spec.md).

## Overview

A **fog handicap** is set by an organiser on one player's callsign. It puts that player alone in fog or thick fog, with the same meaning as spec 017, while every other player in the month plays as the month's rules say.

| | **Fog handicap** | **Thick fog handicap** |
|---|---|---|
| Map and deployable squares on the player's own board | Hidden | Hidden |
| The player's own hits and misses | As normal | Only "fired", no hit or miss |
| The player's own score, hits, machines destroyed, rank | As normal | Hidden from everyone |
| The player's row on the leaderboard | As normal | Shots fired only, no score or rank |
| Other players' hits on the player's board (team and shared months) | As normal | Hidden from the player |
| Everyone else's game | Unchanged | Unchanged, except that the player's results are not shown to anyone |

A handicap changes only what is shown, never what a contact scores. When the month is finalised the fog lifts for the handicapped player exactly as in spec 017, and their final results, rank and certificate are what they would have been without the handicap.

A handicap is open, not secret: everyone can see which players are handicapped and at what strength.

### What a handicap can and cannot hide

The two strengths differ in how far the hiding can be enforced, and the spec is explicit about it:

- **Thick fog handicap: the player's own results are truly hidden.** Their hits, score and rank are not sent to anyone (the player, other players or visitors) until the month is finalised, so the player cannot find them by logging out, using another browser or asking the site from another account. This is the part that defeats deduction. The exception is team and shared-hit months, where the player's hits stay visible to the other players as the month's rules require (FR-1808), so there it is partly honour-based too.
- **Fog handicap: honour-based.** The map and the deployable squares are hidden on the handicapped player's own board, but they stay visible to everyone else, including visitors who are not logged in, and the masks are in the public repository (spec 017, Assumptions). A handicapped player who wants to can look them up. The fog handicap is a visible commitment, not a lock.
- **Neither strength can stop players talking.** In any month a friend can tell a handicapped player what they hit. The handicap removes the feedback the site gives, not what other people choose to share.

## Clarifications

### Session 2026-12-12

- Q: How does a thick fog handicap work in team and shared-hit months, where a player's hits are part of what everyone else sees? → A: It applies as in any other month: the handicapped player sees no hits, theirs or anyone else's, until the month is finalised. Their hits still show to the other players as the month's rules say (taken squares, the club's shared hits), so the other players' game is unchanged. In these months the handicap is partly honour-based, because others can see the player's hits.
- Q: How long does a handicap last? → A: Until an organiser removes it. It applies to every month, including replacement games, from the moment it is set.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A strong player plays the month blind (Priority: P1)

An organiser puts a player who keeps clearing the board in a few shots under a thick fog handicap. That player opens their board and sees drifting thick fog and a line saying that they are playing under a thick fog handicap until the results are final. Squares they fire at are marked "fired". They cannot tell whether anything hit, so they cannot walk along a machine. Everyone else in the club plays the month as normal.

**Why this priority**: This is the handicap that answers the problem. Without it, the feature does nothing for the players it is for.

**Independent Test**: In a normal month, handicap one player with thick fog, upload contacts for them that hit and miss, and upload contacts for an unhandicapped player. Collect every response the handicapped player, the other player and a visitor can request. None may show or let anyone work out whether any of the handicapped player's shots hit, or their score or rank. The other player's view must be exactly as without the handicap, apart from the handicapped player's leaderboard row.

**Acceptance Scenarios**:

1. **Given** a player with a thick fog handicap in a month without fog, **When** they open their board, **Then** it looks like a thick-fog board (spec 017, US2-1), with a line naming the handicap and when it clears.
2. **Given** the same player hits a machine, **Then** they see no hit, score, hit count, destroyed machine, achievement, moment or best shot until the month is finalised.
3. **Given** the same, **When** the player requests any page or response of their own (board, counters, square details, rebuild, data export), **Then** none of them contains, or lets anyone work out, whether they hit anything, or their score or rank. (What other players and visitors see, including the leaderboard, is User Story 2, so the two stories ship together.)
4. **Given** an unhandicapped player in the same month, **Then** their board, counters and results are exactly as in a month with no handicaps.

---

### User Story 2 - The leaderboard stays fair and open (Priority: P1)

Anyone opening the leaderboard during the month sees every player, with a fog badge by each handicapped callsign. Players under a thick fog handicap appear with how many shots they have fired and no score or rank. The other players are ranked among themselves.

**Why this priority**: The leaderboard is public. If it showed the handicapped player's score, the thick fog handicap would leak, and if it hid the handicap, it would feel unfair.

**Independent Test**: With a thick fog handicapped player whose score would put them first, check that the leaderboard shows them unranked with shots fired only, and that the others are ranked 1, 2, 3 as if the handicapped player were not there. After finalisation, check that the final standings rank everyone together, and that the result matches the same month with no handicap.

**Acceptance Scenarios**:

1. **Given** a month with handicapped players, **When** anyone opens the leaderboard, **Then** each handicapped callsign carries a badge naming the strength (fog or thick fog), in text as well as by symbol.
2. **Given** a thick fog handicapped player, **Then** their row shows how many shots they have fired, with no score, hits, machines destroyed or rank, and the ranks of the other players are computed without them, so no gap or order gives the hidden score away.
3. **Given** a fog handicapped player, **Then** their row shows their score and rank as normal, with the badge.
4. **Given** the month is finalised, **Then** the final standings rank every player together, handicapped or not, exactly as they would rank with no handicaps, and the badge stays on the standings.
5. **Given** a thick fog handicapped player, **When** the player, another player or a visitor requests any page or response (board, counters, leaderboard, rules, square details, activity), **Then** none of them contains, or lets anyone work out, whether the handicapped player hit anything, or their score or rank.

---

### User Story 3 - The fog lifts at the end of the month (Priority: P1)

When the month is finalised, the handicapped player opens their board and the fog drifts away, as in a fogged month. They see the map and every result, and then the usual replay of their month. Their certificate shows their real placing and numbers, with a note that they played under a handicap.

**Why this priority**: The payoff. Handicapped players must get their full results and their place in the final standings.

**Independent Test**: Finalise a month with a fog handicapped player and a thick fog handicapped player. Compare every result, rank, achievement, moment and certificate with the same month without handicaps. They must be identical, apart from the handicap note. Check that the clearing reveal plays once per browser.

**Acceptance Scenarios**:

1. **Given** a handicapped player, **When** the month is finalised, **Then** the fog lifts for them as in spec 017 (US3), with a text line saying that their handicap fog has cleared.
2. **Given** the month has ended but is still inside its upload grace window, **Then** the handicap fog has not lifted.
3. **Given** the month is finalised, **Then** the handicapped player's results, rank, achievements, end-of-game moments and certificate equal those of the same contacts without a handicap.
4. **Given** a handicapped player's certificate, **Then** it says that they played under a fog or thick fog handicap.

---

### User Story 4 - An organiser sets and removes a handicap (Priority: P2)

An organiser handicaps a player by callsign with the admin tools, choosing fog or thick fog, and later removes it. They can list who is handicapped. Each change is recorded in the audit log.

**Why this priority**: Needed to use the feature, and follows the existing pattern of organiser commands.

**Independent Test**: Set, change, list and remove handicaps for several callsigns, including an unknown callsign, and check the audit log and what each player sees afterwards.

**Acceptance Scenarios**:

1. **Given** a registered callsign, **When** an organiser sets a fog or thick fog handicap on it, **Then** the handicap is stored and recorded in the audit log with the organiser's note.
2. **Given** an unknown callsign, **When** an organiser tries to handicap it, **Then** the command refuses with a clear message and nothing changes.
3. **Given** handicapped players, **When** an organiser lists handicaps, **Then** they see each callsign, its strength and when it was set.
4. **Given** a handicapped player, **When** the organiser removes the handicap, **Then** it is recorded in the audit log and the player stops being handicapped, as set out in FR-1810.
5. **Given** any handicap, **Then** the game options page explains both strengths, what each can and cannot hide, and how they combine with the month options.

---

### Edge Cases

- **Month fog and a handicap together**: the stronger of the two applies to the handicapped player. A month in thick fog makes either handicap irrelevant for that month. A month in fog with a thick fog handicap gives that player thick fog.
- **Team and shared-hit months with a thick fog handicap**: in these months a player's hits are part of what everyone else sees (a taken square in a shared month, the club's hits in a team month), so they cannot be hidden from others without changing their game. They stay visible to the other players, and only the handicapped player is blind (FR-1808). Other players could work out the handicapped player's score from those hits, so in these months the hidden leaderboard row is a courtesy, not a lock.
- **The "too late" outcome**: a handicapped player in thick fog must not see that a contact was too late, because that reveals a hit square (spec 017 edge case). It shows as "fired".
- **Counters**: under a thick fog handicap, the same counters are withheld as in a thick-fog month (spec 017 edge cases): hits, machines destroyed, score, rank, squares taken by others, distinct squares shot and repeat squares. Counts that come from the player's own log alone may be shown.
- **Live heatmap**: for a handicapped player, the heatmap must not give the mask away, as in a fogged month: it covers every square on the board, or is off for them.
- **Hidden fleet**: independent of the handicap and combines with either strength.
- **Replacement games**: a handicap belongs to the player, not the game, so it applies to a replacement month too.
- **A handicap set or removed during a month**: results the player has already seen cannot be taken back. From the moment it is set, the player's board and counters follow the handicap, and their leaderboard row follows within a minute (the leaderboard's cache time). When it is removed, their board and counters show their results straight away, and their leaderboard row within a minute, as for an unhandicapped player.
- **Suspended or deleted players**: a handicap is removed with the player. A suspended player keeps it.
- **Organiser tools**: organisers keep full sight of every result through their command-line tools, as in spec 017.
- **Effect on strong players with many contacts**: a player in thick fog can still fire at many squares. The handicap takes away deduction, not coverage. A club that wants both can lower the month's contact allowance for everyone; per-player allowances are out of scope.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-1801**: A player MAY carry a fog handicap with the strength "fog" or "thick". With no handicaps set, every result, response and page MUST be exactly as before.
- **FR-1802**: A handicap MUST NOT change any score, hit, destruction, rank or achievement, for the handicapped player or anyone else. Only what is shown is held back.
- **FR-1803**: For a handicapped player, the effective fog is the stronger of the month's fog and their handicap. Their board, square details, heatmap and the rules shown with their board MUST follow spec 017 for that strength (FR-1703, FR-1704, FR-1708 to FR-1710), for that player only. This applies on every page that draws the board for them while they are signed in, including the welcome page. Pages and responses shared with everyone (the public game and rules pages) are unchanged, which is why the fog handicap is honour-based (FR-1807).
- **FR-1804**: Under a thick fog handicap, until the month is finalised, no response to anyone (the player, another player or a visitor) MUST contain, or let anyone work out, whether any of the handicapped player's shots hit, or their score, hits, machines destroyed or rank. This includes the leaderboard, counters, the player's board, square details and activity. The one exception is FR-1808.
- **FR-1805**: Under a thick fog handicap, the player MUST NOT be shown any machine position, hit or result from their own contacts or from other players, as in a thick-fog month (spec 017, FR-1705), until the month is finalised.
- **FR-1806**: During the month, a thick fog handicapped player MUST appear on the leaderboard with their shots fired and no score or rank, and the other players MUST be ranked among themselves without them. Final standings MUST rank everyone together.
- **FR-1807**: Under a fog handicap, the map and the deployable squares MUST be hidden on the handicapped player's own board and in their own responses. The handicap MUST be described as honour-based wherever it is explained, because the mask stays visible to others.
- **FR-1808**: In team and shared-hit months, a thick fog handicap MUST apply as in any other month for the handicapped player (FR-1805), while their hits MUST still be shown to the other players as the month's rules say (taken squares, the club's shared hits), so the other players' game is unchanged. Wherever the handicap is explained, it MUST say that in these months it is partly honour-based.
- **FR-1809**: Every handicap MUST be shown openly: a badge with the strength in text by the callsign on the leaderboard, the final standings, the player's own board and their certificate.
- **FR-1810**: Organisers MUST be able to set, change, remove and list handicaps by callsign with the admin tools. Every change MUST be recorded in the audit log. A handicap MUST last until an organiser removes it, and MUST apply to every month, including replacement games, from the moment it is set.
- **FR-1811**: The handicap fog MUST lift when the month is finalised, not when contacts stop counting, with the same reveal as a fogged month (spec 017, FR-1707 and FR-1710).
- **FR-1812**: The game options page MUST explain both handicap strengths, what each can and cannot hide, and how they combine with every month option, including fog and thick fog. The help page, README and operations guide MUST describe the handicap and the admin commands, and an ADR MUST record the decision.
- **FR-1813**: All website text for this feature MUST use a normal dash (-) and never an em dash.

### Key Entities

- **Fog handicap**: belongs to a player. Holds the strength ("fog" or "thick"), and when it was set (the audit log records who set it and why), and lasts until an organiser removes it (FR-1810). It is not part of a month's rules and not covered by the rules hash, because it changes no result.
- **Effective fog**: for one viewer and one month, the stronger of the month's fog and the viewer's own handicap. It decides what that viewer's board and counters show.
- **Withheld player**: a thick fog handicapped player whose results are left out of every response until the month is finalised, for every viewer.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-1801**: For a month without team or shared hits and with a thick fog handicapped player, automated tests that collect every response the player, another player and a visitor can request before finalisation find none of that player's hits, score or rank in any of them, and cannot work them out from the other players' ranks.
- **SC-1802**: Unhandicapped players in the same month get responses identical to a month with no handicaps, apart from the handicapped players' leaderboard rows and badges, and live ranks, which leave thick fog handicapped players out (FR-1806).
- **SC-1803**: Final results for every player in a month with handicaps are identical to the same contacts with no handicaps (property test over random contacts and handicap sets).
- **SC-1804**: All existing engine, Worker and web tests pass unchanged when no handicaps are set.
- **SC-1805**: An organiser can set or remove a handicap with one command, in under a minute.
- **SC-1806**: On the leaderboard, every handicapped player has a badge by their callsign that names the strength in text ("Fog handicap" or "Thick fog handicap"), so anyone can tell at a glance who is handicapped and how.
- **SC-1807**: The handicapped board, badges and clearing reveal pass the app's existing accessibility checks, including contrast and reduced motion.

## Assumptions

- "Handicap" means taking feedback away, not taking points away. Score deductions and per-player contact allowances were considered and rejected for this problem: the players concerned need few shots and lose nothing from fewer contacts or a slower pace.
- The fog's look, wording and reveal are those of spec 017. A handicapped board is told apart from a fogged month by its text line ("You are playing under a thick fog handicap...") rather than a different look.
- The badge uses the existing palette and a fog symbol with text, never colour alone.
- Visitors and other players learn that a player is handicapped and at what strength, but nothing else about their results.
- Organisers manage handicaps by callsign only; players cannot handicap themselves. A self-chosen handicap could be added later.

## Changes during implementation

Recorded on 2026-12-12; each is noted as "*changed during implementation*" on its task in [tasks.md](tasks.md).

- The badge's look (design record for the gunmetal and camo theme): a pill in `--c-panel2` with `--c-text` text and a `--c-line` border; thick has a `--c-muted` border. A three-line fog symbol in `--c-muted` sits before the strength in words. `contrast.test.ts` checks the text (at least 4.5:1) and the symbol (at least 3:1).
- The live leaderboard's "In the fog" rows show "Hidden in the fog ({n} shots fired)" in one cell across the Points, Shots, Hits and Destroyed columns, so shots fired (contacts on the board) is not read as the Shots column (different squares). The "In the fog" heading row is styled like the column headings, not like the leader's amber row.
- The certificate's handicap line shares the note's place under the placing; with a battle note too, the two share one line. The details table gets a "Handicap" row.
- `Principal.fogHandicap` is optional in the shared type, because radio-kit builds the principal; the Worker always sends it.
- The history page's own board for a month not yet final draws from the player's own game, so it carries the handicap fog too.
- A player's live rank can change when someone else's thick handicap is set or removed, since live ranks leave thick-handicapped players out (FR-1806).
- Added after release (2026-12-12): a banner under the site header tells a signed-in handicapped player about their handicap on every page, so it is not mistaken for a foggy month. It can be dismissed per browser and shows again when the handicap changes; `/auth/me` gains `principal.fogHandicapSince` for that. See [contracts/ui-handicap.md](contracts/ui-handicap.md#banner-added-2026-12-12-after-release).
