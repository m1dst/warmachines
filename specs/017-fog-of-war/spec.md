# Feature Specification: Fog and thick fog

**Feature Branch**: `017-fog-of-war`

**Created**: 2026-12-11

**Status**: Implemented

**Input**: Product owner: "Fog. When there is fog, the board is blurred so it can't be seen properly. The point of the fog is that players don't know which area they should be targeting until it clears, at the end of the game. The fog could drift over the board as a CSS animation, which would look nice. While fog is in force, nothing should hint at which squares are live. Even the map must be hidden. Blur alone isn't enough to hide the live squares, because anyone can undo a blur in the browser's developer tools. The page must not receive the live squares at all until the fog clears."

Builds on: [002 fleet generation and deployment eligibility](../002-fleet-generation-and-deployment-eligibility/spec.md) (eligibility mask), [005 game board and member experience](../005-game-board-and-member-experience/spec.md) (board, map, live heatmap, replay), [006 leaderboards, history and game lifecycle](../006-leaderboards-history-and-game-lifecycle/spec.md) (finalisation, fleet reveal), [012 armour, team games and hidden fleet](../012-armour-team-hidden-fleet/spec.md), [014 end-of-game moments](../014-end-of-game-moments/spec.md), [016 battle certificates](../016-battle-certificates/spec.md).

## Overview

Fog is a new optional playing option that an organiser can switch on for a month, like armour, team months or a hidden fleet. It comes in two strengths:

| | **Fog** | **Thick fog** |
|---|---|---|
| Map under the board | Hidden | Hidden |
| Which squares are deployable or blocked (the mask) | Hidden | Hidden |
| Board labels (column letters, row numbers, square names) | Readable | Readable |
| A player's own shots | Hits and misses as normal | Only "fired", no hit or miss |
| Score, hits, machines destroyed | As normal | Hidden |
| Leaderboard | Scores and ranks as normal | Players and shots fired only, no scores or ranks |
| Other players' hits (team and shared months) | As normal | Hidden |
| Destroyed machines, moments, achievements | As normal | Hidden |

In both, drifting fog covers the squares of the board, and it clears when the month is finalised.

- **Fog** takes away the map and the deployable squares, so players can't tell which part of the board is worth aiming at. They still learn from their own hits, as in a normal month.
- **Thick fog** takes away all feedback. Players fire blind for the whole month and find out what they achieved only when the fog clears.

Fog is real secrecy, not just a visual effect. Hiding is done by **not sending** fogged information to the browser at all, so nothing can be recovered by removing the blur, reading the page's data or calling the API directly. The drifting fog is how the page shows that the information is missing. It is not what hides it.

Scoring is unchanged in both strengths. Fog changes only what players can see, never what a contact scores. When the fog clears, every result is exactly what it would have been without fog.

## Clarifications

### Session 2026-12-11

- Q: How much of their own results does a player see during fog? → A: There are two fog modes. **Fog**: own hits and misses as normal; only the map, mask and heatmap clues are hidden. **Thick fog**: only that a shot was fired at a square, with no hit, miss, score, hits or destroyed count until the fog clears.
- Q: What does the leaderboard show during fog? → A: **Fog**: scores and ranks as normal. **Thick fog**: players and how many shots each has fired, with no scores or ranks until the fog clears.
- Q: Is the board's extent visible during fog? → A: Yes, in both modes. The grid's column letters, row numbers and square labels stay readable, so players know which contacts land on the board. The squares themselves are fogged.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Play in fog (Priority: P1)

A player opens their board in a foggy month. Fog drifts slowly across the squares and there is no map under it. The labels are still readable, so they know which squares are on the board, but nothing tells them which squares are deployable and which are blocked. Their own hits and misses appear as usual, and so do their score and the leaderboard.

**Why this priority**: The lighter mode, and the one most months are likely to use. It hides the board's geography while keeping the game's usual feedback.

**Independent Test**: Prepare a foggy month on a mask with blocked squares, upload contacts on deployable and blocked squares, then check the board, square details, heatmap and every response a player or visitor can request. None of them may reveal the mask or map. Hits, misses, scores and the leaderboard must match a month without fog.

**Acceptance Scenarios**:

1. **Given** a foggy month that has not cleared, **When** a player opens their board, **Then** drifting fog covers the squares, no map is drawn, the labels are readable, and no square is shown as deployable or blocked.
2. **Given** the same, **When** the player inspects what their browser received (page data, API responses), **Then** they find no eligibility mask and no map.
3. **Given** a player fires at a blocked square, **Then** the shot shows as a plain miss, with no sign that the square is blocked.
4. **Given** a player hits a machine, **Then** the hit, their score, destroyed machines and the leaderboard show as in a normal month.
5. **Given** a team or shared-hit month with fog, **Then** other players' hits show as in a normal month without fog.

---

### User Story 2 - Play in thick fog (Priority: P1)

A player opens their board in a thick-fog month. Fog drifts across the squares. Each square they have fired at is marked only as "fired". They cannot see whether any shot hit, how many points they have, or how other players are doing beyond how many shots each has fired.

**Why this priority**: The full version of the idea: players do not know which area to target until the fog clears.

**Independent Test**: Prepare a thick-fog month with a known fleet, upload contacts that hit and miss, then check the board, leaderboard, public player boards, summary, moments and every response a player or visitor can request. None may reveal the mask, the map, any machine position, or whether any shot hit.

**Acceptance Scenarios**:

1. **Given** a thick-fog month that has not cleared, **When** a player opens their board, **Then** it looks as in fog (US1-1), and the squares they fired at are marked "fired", with no hit or miss.
2. **Given** a player whose contacts hit a machine, **Then** they see no hit, score, hit count, destroyed machine, achievement, moment or best shot until the fog clears.
3. **Given** a thick-fog month, **When** anyone opens the leaderboard, **Then** it lists the players and how many shots each has fired, with no scores and no ranks.
4. **Given** a team or shared-hit month with thick fog, **Then** other players' shots and hits are not shown, and no square is shown as "taken".
5. **Given** the same, **When** anyone inspects any response, **Then** no machine position or hit result can be found or worked out.

---

### User Story 3 - The fog clears at the end of the game (Priority: P1)

When the game is over, the fog lifts. The player opens their board and watches the fog drift away to show the map, the deployable squares and, after thick fog, every result. Then the board plays its usual replay of the month.

**Why this priority**: The payoff of the option. Players must find out what they achieved, and every number must match what fog-free scoring would have given.

**Independent Test**: Finalise a foggy and a thick-fog month, then compare every result, board, leaderboard and certificate with the same month computed without fog. They must be identical. Check that the reveal plays once per browser.

**Acceptance Scenarios**:

1. **Given** a foggy or thick-fog month, **When** it is finalised (after the upload window closes), **Then** the mask, the map and every result become visible as in a normal month.
2. **Given** a foggy month that has ended but is still inside its upload grace window, **Then** the fog has not cleared.
3. **Given** a player opens their board for the first time after the fog clears, **When** motion is allowed, **Then** the fog drifts off the board before the normal replay plays, and a text line says that the fog has cleared.
4. **Given** a reduced-motion preference, **Then** no fog moves: the fogged board is a still, plain veil, and after clearing the board appears at once.
5. **Given** a foggy or thick-fog month is finalised, **Then** results, ranks, achievements, end-of-game moments and certificates equal those of the same contacts without fog.

---

### User Story 4 - Organiser chooses fog for a month (Priority: P2)

An organiser decides that next month will be foggy, or thick-foggy. They choose the strength when preparing the month, or set it for every new month in the default rules. Players can read about it on the rules, help and game options pages, and see that the month is foggy.

**Why this priority**: Needed to use the option, but follows the existing pattern for optional rules.

**Independent Test**: Prepare one month with fog, one with thick fog and one without. Check that each page describes the right strength (or none), and that the month without fog behaves exactly as before.

**Acceptance Scenarios**:

1. **Given** an organiser prepares a month with fog or thick fog, **Then** the month's rules record the strength, and every page that describes the month names it and says when the fog clears.
2. **Given** a month without fog, **Then** every result, response and page is unchanged from today.
3. **Given** any month, **Then** the game options page explains both strengths and how they combine with the other options.

---

### Edge Cases

- **Square details**: in both modes, opening a square must not show whether it is deployable or blocked, or any club activity that is only shown for deployable squares. In thick fog it shows only whether the viewer fired at it, and when.
- **Live heatmap**: today it listens only to deployable squares, so the set of squares it listens to would give the mask away. In both modes it must listen to every square on the board, or be off.
- **Counters**: in fog every counter shows as normal. In thick fog, counts that depend on the fleet are not sent: hits, machines destroyed, score, rank, squares taken by others, and also distinct squares shot and repeat squares, because a hit changes how those two are counted (in team and armoured months). Counts that come from the player's own log alone (contacts, allowance used, shots fired, off-board contacts, missing locators) may be shown.
- **Rules and rules hash**: in both modes, the public rules leave out the mask until the fog clears. The rules hash, which covers the mask, is withheld until then, as hidden fleet already does for the fleet.
- **Fleet make-up**: neither mode hides the fleet's types and sizes. That is the hidden-fleet option, and it can be combined with either.
- **Hits next to blocked squares (fog)**: a run of hits can still suggest the shape of a machine, as in any month. Fog only stops the board from showing where machines may not be.
- **Thick fog and the "too late" outcome**: in team months a contact on a square already knocked out by others scores nothing. In thick fog the player must not see that outcome either, because it reveals a hit square. It shows as "fired".
- **Replacement games**: a replacement month has its own rules. It is foggy only if its own rules say so.
- **Organiser tools**: organisers keep full sight of the month through their command-line tools. Fog applies to the web app and its API.
- **Public masks**: masks are committed to the public repository and the board's labels are readable, so a determined player could guess the mask from the repository or a land map. The web app must not hand it over, but fog cannot make a committed mask secret. See Assumptions.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-1701**: Rules MUST carry an optional `fog` setting with the values "fog" and "thick". When it is absent, every result, response and page MUST be exactly as before.
- **FR-1702**: Neither mode MUST change any score, hit, destruction, rank or achievement. Results are computed as they would be without fog, and only what is sent is held back.
- **FR-1703**: In both modes, until the month is finalised, no response to a player or visitor MUST contain, or let anyone derive, the eligibility mask or the map. This includes the board, square details, rules, the rules hash, activity and the heatmap's set of squares.
- **FR-1704**: In both modes, a shot on a blocked square MUST be shown as a plain miss (fog) or as "fired" (thick fog), never as blocked.
- **FR-1705**: In thick fog, until the month is finalised, no response to a player or visitor MUST contain, or let anyone derive, the position of any machine or whether any shot hit. This includes the board, counters, the leaderboard, public player boards, the month summary, the fleet list, destroyed machines, moments, achievements, best shot and certificates.
- **FR-1706**: In thick fog, the leaderboard MUST list the players and how many shots each has fired, with no score and no rank.
- **FR-1707**: The fog MUST clear when the month is finalised, not when contacts stop counting, so uploads made during the grace window learn nothing.
- **FR-1708**: In both modes, the board MUST show drifting fog over the squares, with no map under it. The column letters, row numbers and square labels MUST stay readable.
- **FR-1709**: The fog MUST use only the existing gunmetal and camo palette, MUST keep text over it at the contrast the app already requires, and MUST be still (no drift) under a reduced-motion preference. Thick fog MUST look denser than fog, so players can tell the two apart, and each MUST be named in text on the board.
- **FR-1710**: The first time a player opens a board after its fog has cleared (per browser), the fog MUST drift away before the normal replay plays, with a text line saying that the fog has cleared. Under reduced motion the board appears at once with the same text.
- **FR-1711**: Organisers MUST be able to set fog for one month when preparing it (`game prepare --fog` or `game prepare --fog thick`) or for all new months through the default rules. Like the other playing options, it is frozen once the month exists.
- **FR-1712**: The rules page, help, the "What counts" box and the game options page (a row, how each strength combines with the other options, and a scenario idea) MUST explain fog and thick fog when a month uses them. README, operations and architecture docs and an ADR MUST record them.
- **FR-1713**: All website text for this feature MUST use a normal dash (-) and never an em dash.

### Key Entities

- **Fog setting**: an optional part of a month's rules ("fog" or "thick"), frozen with them and covered by the rules hash.
- **Fog state**: whether the fog is in force for a month. It is in force until the month is finalised.
- **Fogged view**: what a player or visitor is sent while fog is in force. It is built on the server from the full results, with the fogged parts left out according to the strength.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-1701**: For a foggy month before finalisation, automated tests that collect every response a player or visitor can request find no mask or map in any of them.
- **SC-1702**: For a thick-fog month before finalisation, the same tests also find no machine position, hit result, score or rank.
- **SC-1703**: A foggy month, a thick-fog month and the same month without fog produce identical final results for every player (property test over random contacts).
- **SC-1704**: All existing engine, Worker and web tests pass unchanged for months without fog.
- **SC-1705**: The fogged board and the clearing reveal pass the app's existing accessibility checks, including contrast and reduced motion.
- **SC-1706**: A player can tell within 5 seconds of opening the board which strength of fog the month has and when it will clear.

## Assumptions

- "Live squares" means the deployable squares of the mask in both modes, and also the squares machines occupy in thick fog. In fog, a player's own hits show occupied squares as in any month. This was chosen by the product owner.
- "The end of the game" means finalisation, after the upload grace window closes, when results become final and fixed.
- Fog hides the mask from the web app, but masks are committed to the public repository and the region's geography is public knowledge. Hiding the mask stops the app making the game easy; it does not stop a determined player reading the repository. A club that wants the mask secret too can pair fog with an all-deployable mask (land 0%), where the mask carries no information.
- Both strengths are independent of hidden fleet, armour, team and shared-hit modes, and can be combined with any of them.
- The fog's look (decided 2026-12-11, design record for the gunmetal and camo theme): gunmetal mist `rgb(96, 104, 112)` (`--c-fog-rgb`) in soft radial patches, drawn over the sea and under the cell symbols, so symbols, locators and the outside labels keep their contrast. Fog has two layers peaking at alpha 0.4 (`--c-fog-a`), drifting in opposite directions over 16 s and 22 s each way, easing at each turn. Thick fog has three layers peaking at 0.48 (`--c-fog-thick-a`), the third drifting over 28 s. (Changed on 2026-12-12: sped up from 70, 90 and 120 s because the slower drift could not be seen moving, and thickened from 0.3 and 0.36 so the fog reads as fog.) Motion is `transform` only. Under reduced motion the layers stand still as one veil. A line above the board says in words what the fog hides and when it clears. `contrast.test.ts` checks every symbol and text colour against the layers stacked at their densest.
