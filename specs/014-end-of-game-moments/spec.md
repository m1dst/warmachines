# Feature Specification: End-of-game moments

**Feature Branch**: `014-end-of-game-moments`

**Created**: 2026-12-07

**Status**: Accepted

**Input**: Product owner: "What ideas do you have for when the game is over? Animations? Messages?" followed by "spec for all" of the proposed ideas: the whole fleet destroyed early, out of ammunition, the month ending (grace period), results final (fleet reveal, debrief card, podium, club stats, verification, next battle) and a team honour roll.

Builds on: [005 game board and member experience](../005-game-board-and-member-experience/spec.md) (the board replay of what is new), [006 leaderboards, history and game lifecycle](../006-leaderboards-history-and-game-lifecycle/spec.md), [010 shared hit mode](../010-shared-hit-mode/spec.md), [012 armour, team games and hidden fleet](../012-armour-team-hidden-fleet/spec.md), [013 upload deadline](../013-upload-deadline/spec.md).

## Overview

A War Machines month does not end at one moment. For each player it ends in up to four ways: they destroy the whole fleet early, they use up their contact allowance, the calendar month ends (uploads stay open for a grace period), and the organiser finalises the results. Today these pass with a line of text or not at all. This feature gives each one a short, themed moment (stamps, stencils, a radar sweep, dispatch paper, all in the gunmetal and camo palette, never confetti) with a clear message saying what it means for the player.

Every moment:

- plays once per browser for that player and month, and can be played again with a "Show again" button;
- has a text equivalent that says the same thing, so nothing is learned only by watching;
- shows its finished state with no movement when the viewer prefers reduced motion (the same rule as the existing board replay);
- reveals nothing the player could not already see (Constitution V).

## Clarifications

### Session 2026-12-07

- Q: When a player has seen a moment on one device, should it still play once on their other devices? → A: Yes. "Seen" is per browser; each device plays each moment once, and the server stores nothing about what was seen.
- Q: Can other players see a player's debrief card from the final standings? → A: Yes, but without the best contact; only the player sees their own best contact.
- Q: Who gets the grace-period "you can still upload" nudge? → A: Only players who uploaded something for the month and whose last upload was before the month ended; members with no upload for the month get no nudge.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Results are final: the fleet reveal and the debrief (Priority: P1)

When the organiser finalises a month, a player opening that month sees the machines they never found appear on their own board one at a time, as outlines over their hits and misses, each with a caption ("Command vehicle: JO31-JO33, never found"). Then a debrief card, styled as a stamped dispatch, sums up their month: final rank, points, accuracy (hits out of shots), machines destroyed, their best contact (the contact that destroyed a machine) and how they compare with the club average.

**Why this priority**: Finalisation is the real end of the game and the moment every player reaches. Seeing "I was one square off the missile launcher" is the most satisfying close, and the debrief gives each player something to keep even if they did not win.

**Independent Test**: Finalise a month with a revealed fleet for a player who found some machines but not all; open the month and check the reveal order, captions, debrief values and the reduced-motion state.

**Acceptance Scenarios**:

1. **Given** a finalised month with a revealed fleet, **When** a player who has not seen the reveal opens the month, **Then** each machine they did not destroy appears one at a time as an outline over their board, with a caption naming the machine, its squares and "never found" (or "found N of M squares" if they hit part of it).
2. **Given** the same player, **When** the reveal ends, **Then** the debrief card shows rank, points, hits/shots with a percentage, machines destroyed, best contact and the club average points.
3. **Given** a player whose month destroyed no machine, **Then** the debrief card shows their first hit as their best contact, or, with no hits, says "No hits this month" instead of a best contact.
4. **Given** a player who has seen the reveal in this browser, **When** they open the month again, **Then** the board shows the finished reveal without replaying it, and "Show again" replays it.
5. **Given** an organiser chose not to reveal the fleet, **Then** no machine outlines are shown, the caption says the organiser chose not to reveal it, and the debrief card is still shown.
6. **Given** a viewer with reduced motion, **Then** the outlines, captions and debrief appear in their final state at once and nothing moves.
7. **Given** a visitor who did not play the month, **Then** there is no debrief card of their own, and the revealed fleet board is shown as today, without the reveal moment.
8. **Given** anyone selects another player's callsign in the final standings, **Then** that player's board shows their debrief card without the best contact line; no moment plays on another player's board.

---

### User Story 2 - Whole fleet destroyed before the month ends (Priority: P1)

A player who destroys every machine before the month is over sees, after the board replay stamps the last machine, a radar sweep cross the board, the squares they never played dim, and a stencilled stamp "ALL TARGETS DESTROYED" with the UTC date and time of the contact that did it. A message tells them how many contacts it took and that later contacts cannot add points but can still matter: ties are decided by machines destroyed, hits, fewer contacts needed and the earlier last scoring contact. The first time the "Entire fleet destroyed" achievement badge appears, it is stamped on.

**Why this priority**: It is the biggest achievement in the game and currently passes almost silently. It also answers a real question players have: "Is there any point in uploading more?"

**Independent Test**: In a test month, upload contacts that destroy every machine; open the board and check the sweep, dimming, stamp, message values and the badge stamp, then reload and check it does not replay.

**Acceptance Scenarios**:

1. **Given** a player whose contacts destroy the last machine, **When** they next open the board, **Then** after the replay stamps that machine, the sweep plays, unplayed squares dim, and the stamp shows the UTC date and time of the destroying contact.
2. **Given** the same moment, **Then** the message states the number of counting contacts used to reach the final score and the allowance (for example "87 of your 250 contacts"), and explains that later contacts cannot add points but tie-breaks still apply.
3. **Given** the player has already seen this moment in this browser, **When** they reopen the board, **Then** the board shows the dimmed squares and the stamp at rest, with "Show again".
4. **Given** an individual month with a hidden fleet, **Then** the moment appears in the same way (the existing achievement already tells the player the fleet is destroyed, so nothing new is revealed).
5. **Given** an armoured month, **Then** the moment waits until every square of every machine has taken all its hits.

---

### User Story 3 - The club destroys the fleet together (team and first-come months) (Priority: P2)

In a team month or a first-come-first-served month, everyone shares one board. When the last machine on it is destroyed, every player sees the fleet-destroyed moment on the shared board, followed by an honour roll card: "Fleet destroyed by" and every callsign that hit a machine, with the player who destroyed each machine marked, and the time the last machine fell.

**Why this priority**: Shared months are about the club working together, so the club's win needs its own credit. It depends on the moment in Story 2.

**Independent Test**: In a team month with three players hitting different machines, destroy the fleet; each player's view shows the shared moment and an honour roll listing all three.

**Acceptance Scenarios**:

1. **Given** a team month, **When** the last machine is destroyed, **Then** every player who opens the board sees the fleet-destroyed moment and the honour roll, whether or not they hit anything.
2. **Given** a first-come month, **Then** the honour roll lists the callsign credited with each hit, as the board already does, and marks who destroyed each machine.
3. **Given** the honour roll, **Then** it lists callsigns only, never the stations they worked.
4. **Given** a player later deletes their account, **Then** the honour roll shows them as the final standings already do for deleted players.

---

### User Story 4 - Final standings podium and club month in numbers (Priority: P2)

When a finalised month's standings are first opened, the top three rise onto a podium in turn (third, second, first) and the winner's callsign is stamped "VICTORY". Below the standings, a "Month in numbers" panel shows club statistics: squares no one played, the most-shot square and how many players shot it, the machine that survived longest (or was never found by anyone) and the first hit of the month with its callsign and time.

**Why this priority**: The podium makes winning visible to the whole club, and the stats give everyone something to talk about. It needs only final standings and the revealed fleet.

**Independent Test**: Finalise a month with at least four players and check the podium order, ties, the stamp, and each statistic against the stored results.

**Acceptance Scenarios**:

1. **Given** final standings with a clear top three, **Then** the podium shows them in rank order and the winner gets the "VICTORY" stamp.
2. **Given** a tie for a podium place, **Then** tied players share the step and the stamp goes to every player tied for first.
3. **Given** fewer than three players, **Then** the podium shows only the places that exist.
4. **Given** provisional standings (month in progress or grace period), **Then** there is no podium and no stamp.
5. **Given** the "Month in numbers" panel, **Then** each statistic matches what can be computed from the final results and revealed fleet, and none names a station that was worked.
6. **Given** a month whose fleet was not revealed, **Then** statistics that need the fleet (longest-surviving machine) are left out, and no statistic names a square (the first hit gives only callsign and time), since a square could show where a machine was.

---

### User Story 5 - Out of ammunition (Priority: P2)

A player whose counting contacts reach the month's allowance sees an ammunition counter on their board drain as the replay plays, ending on a spent-casing state and the message "Your 250 contacts are used up. Your board is locked in at 23 points. Your rank can still change as others upload."

**Why this priority**: Players with busy logs reach the allowance without realising it, then wonder why new uploads change nothing. Telling them clearly saves confusion.

**Independent Test**: Upload more contacts than the allowance in a test month; check the counter, the state and the message values.

**Acceptance Scenarios**:

1. **Given** a player below the allowance, **Then** the counter shows contacts used and contacts remaining, and counts up during the replay.
2. **Given** a player whose counting contacts equal the allowance, **When** the replay ends, **Then** the counter shows the spent state and the message with their points.
3. **Given** a month with an upload deadline, **Then** contacts that were too late do not use the allowance (as now) and do not move the counter.
4. **Given** a player who has both destroyed the fleet and used up the allowance, **Then** both states show, fleet destroyed first.

---

### User Story 6 - Cease fire: the month has ended (Priority: P3)

When the calendar month ends and uploads are in their grace period, the board shows a "Cease fire" notice styled as a mission clock, counting down to when uploads close (in UTC). A player whose latest upload was before the end of the month gets a nudge: "Your last upload was on 29 Dec. Contacts from the rest of December can still count until 3 Jan 23:59 UTC."

**Why this priority**: The text for the grace period exists today; this makes it noticeable and helps players get late logs in. It is useful but not essential.

**Independent Test**: Set a test month to the grace period; check the countdown, the nudge for a player whose last upload was before the month ended, and no nudge for one who uploaded after it ended.

**Acceptance Scenarios**:

1. **Given** a month in its grace period, **Then** the notice shows the time left until uploads close, updating at least every minute, and the exact UTC close time in text.
2. **Given** a player whose most recent upload was before the month ended, **Then** the nudge shows with the date of that upload.
3. **Given** a player who uploaded after the month ended, who has used up their allowance, or who has no upload for the month at all, **Then** there is no nudge.
4. **Given** a month with an upload deadline, **Then** the nudge says that contacts still count only if they are within the deadline, and is not shown when the deadline makes every remaining contact too late.
5. **Given** the countdown reaches zero while the page is open, **Then** the notice says uploads have closed and results are waiting to be finalised.

---

### User Story 7 - Proof and what comes next (Priority: P3)

After the reveal on a finalised month, the existing fleet check (recomputing the fleet from its revealed seed and comparing it with the commitment published at the start) becomes a visible moment: a sealed envelope stamp opens to "Fleet verified: matches the commitment published on 1 Dec". Under the debrief, a "Next battle" line says how the following month is going (usually already under way, as results are finalised after the grace period) and which playing options it uses, with a link to the Game options page.

**Why this priority**: The proof already exists but few players notice it; the next-battle line keeps players coming back. Both are small.

**Independent Test**: Finalise a month with a revealed seed and a scheduled next month that uses non-default options; check the verified state, a failed check state, and the next-battle line.

**Acceptance Scenarios**:

1. **Given** the check succeeds, **Then** the moment shows "verified" with the date the commitment was published.
2. **Given** the check fails or cannot run, **Then** it shows a clear "could not verify" state with the reason, never a success stamp.
3. **Given** the following month is already under way (the usual case, since results are finalised after the grace period), **Then** the line says it is under way with the days left, its board and any optional rules, each linking to its entry on the Game options page.
4. **Given** the following month has been prepared but has not started, **Then** the line gives its start date (UTC) and days to go instead.
5. **Given** the following month does not exist yet and cannot be shown, **Then** the line is left out.

### Edge Cases

- A player opens a finalised month for the first time months later: the full sequence plays once (reveal, debrief, verification), and the board's own replay of what is new is not played in addition.
- Several moments are due at once on the same page: they play in game order and can be skipped together.
- A player first looks after the month is final, having never seen the fleet-destroyed or out-of-ammunition moment: those moments are not shown once the month is final; the debrief covers what they would have said.
- A player skips or leaves partway: the moment counts as seen, and the finished state is shown on return.
- The same player uses two browsers: each browser plays each moment once (no server record of what was seen).
- Results change during the grace period after a moment was seen (late uploads from others change the player's rank): provisional moments that state a rank update quietly without replaying.
- Finalised months cannot be changed, so the debrief and the month in numbers never change after finalisation.
- Board areas other than the default (for example the UK and north-west Europe board): every moment works on any board, with captions using that board's locator squares.
- Visitors not signed in see the podium, month in numbers, verification and next battle (unless the club has made the leaderboard members-only), but no personal moments.
- A player who deleted their account appears in the podium and honour roll the same way as in the final standings.
- Very small screens: stamps and cards fit the width with no sideways scrolling, and the podium becomes a vertical list.

## Requirements *(mandatory)*

### Functional Requirements

**Common to all moments**

- **FR-1401**: Each moment MUST play at most once per browser for each player and month, and MUST then show its finished state without movement on every later visit in that browser. What has been seen MUST be kept only in the browser, never sent to or stored by the server.
- **FR-1402**: Each moment MUST offer "Show again" to replay it and a way to skip it while it plays; with reduced motion, "Show again" MUST be hidden, as for the board replay.
- **FR-1403**: With a reduced-motion preference, every moment MUST show its finished state at once, with nothing moving, flashing or sweeping.
- **FR-1404**: Each moment MUST have a text line or card with the same information, announced once to assistive technology, and MUST not rely on colour alone.
- **FR-1405**: Each moment MUST let the player read its message within 8 seconds of starting, and MUST NOT stop the player using the rest of the page while it plays.
- **FR-1406**: Moments MUST use the gunmetal and camo palette and military motifs (stamps, stencils, radar sweep, dispatch paper), in light and dark themes; confetti and party effects MUST NOT be used.
- **FR-1407**: Moments MUST NOT reveal a machine position, fleet size or other hidden information before the player could already see it, and MUST NOT show which stations a player worked, except the player's own best contact on their own debrief.

**Fleet destroyed (Stories 2 and 3)**

- **FR-1410**: When every machine on a player's board (or the shared board, in team and first-come months) is destroyed before the month is final, the board MUST show the fleet-destroyed moment after its replay: sweep, dimmed unplayed squares and the "ALL TARGETS DESTROYED" stamp with the UTC date and time of the destroying contact.
- **FR-1411**: In individual months, the message MUST state the counting contacts used to reach the final score and the allowance, and that further contacts cannot add points but tie-breaks still apply.
- **FR-1412**: The first time the "Entire fleet destroyed" badge appears for a player and month, it MUST be stamped on.
- **FR-1413**: In team and first-come months, the honour roll MUST list every callsign credited with a hit, mark who destroyed each machine and give the time the last machine fell.

**Out of ammunition (Story 5)**

- **FR-1420**: The player's board MUST show counting contacts used and remaining for the month, and the count MUST advance with the shots during the replay.
- **FR-1421**: When counting contacts reach the allowance, the board MUST show the spent state with the player's locked-in points and say that their rank can still change while the month is open.

**Cease fire (Story 6)**

- **FR-1430**: During the grace period the board MUST show the cease-fire notice with a countdown and the exact UTC close time.
- **FR-1431**: A signed-in player who uploaded something for the month, whose most recent upload was before the month ended, and who has allowance left, MUST see the nudge with the date of that upload, adjusted for an upload deadline as in Story 6.

**Results final (Stories 1, 4 and 7)**

- **FR-1440**: On a finalised month with a revealed fleet, each machine the viewing player did not destroy MUST appear in turn as an outline over their board, with a caption giving the machine type, its squares and how much of it they found (squares hit on the board they see, which is the shared board in shared and team months).
- **FR-1441**: A player who played the month MUST see a debrief card with final rank, points, hits and shots with accuracy percentage, machines destroyed, best contact (the contact that destroyed their first machine, else their first hit) with its time, and the club average points.
- **FR-1441a**: Another player's board opened from the final standings MUST show that player's debrief card without the best contact; the best contact MUST only ever be shown to the player it belongs to.
- **FR-1442**: The final standings MUST show a podium for the top three places with ties shared, and stamp "VICTORY" on every player ranked first; provisional standings MUST NOT.
- **FR-1443**: A finalised month MUST show "Month in numbers": squares no one played, the most-shot square and how many players shot it, the longest-surviving or never-found machine (revealed fleets only) and the first hit of the month with callsign and time.
- **FR-1444**: The fleet check MUST show as a verified or could-not-verify moment with the date the commitment was published.
- **FR-1445**: A finalised month MUST show the following month when it exists: under way with days left, or its start (UTC) and days to go if it has not started, plus its board and optional rules, linking to the Game options page.

**Options page**

- **FR-1450**: The Game options page MUST describe how the end-of-game moments differ for team, first-come, hidden-fleet, armoured, upload-deadline and other-board months.

### Key Entities

- **Seen moment**: a record kept in the player's browser of which moments they have seen, for which month (the full list of moments is in [data-model.md](data-model.md)). Never sent to the server.
- **Debrief**: a player's summary of one finalised month: rank, points, hits, shots, machines destroyed, best contact, club average. Derived from final results.
- **Month in numbers**: club statistics for one finalised month, derived from final results and the revealed fleet.
- **Honour roll**: for a shared-board month whose fleet was destroyed, the callsigns credited with hits, who destroyed each machine and when the last machine fell.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-1401**: Every moment can be demonstrated in a test month, and each plays once per browser and shows its finished state afterwards.
- **SC-1402**: With reduced motion, no moment has any movement, verified on every moment.
- **SC-1403**: Every fact a moment shows is also available as text, and an automated accessibility check of each moment reports no violations.
- **SC-1404**: Every moment's message can be read within 8 seconds of it starting, and every moment can be skipped with one action.
- **SC-1405**: Tests for every player-facing view of the moments find no machine position, fleet size or worked-station callsign before the player was allowed to see it.
- **SC-1406**: The debrief, podium and month-in-numbers values match the stored final results for every finalised month in the test data.
- **SC-1407**: Every moment fits a 360-pixel-wide screen with no sideways scrolling.

## Assumptions

- Club average points is the mean over players with at least one counting contact that month.
- "Best contact" uses the player's own contacts only; it is never shown to anyone else (FR-1441a).
- The month in numbers is worked out once, when the month is finalised, and kept. Months finalised before this feature show only the player count and club average.
- The fleet check stays in the browser as it is today; this feature only changes how its result is shown.
- Sound is out of scope.
- No new organiser settings: the moments are always on, and follow each month's existing options.
