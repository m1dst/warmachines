# UI contract: End-of-game moments

Where each moment appears, what its text says, and how it behaves. The wording is the starting point; numbers come from the API. UK English, no em dashes, UTC times as elsewhere in the app.

## Shared behaviour

| Rule | Contract |
|---|---|
| Plays once | Per page load: moments are not remembered between visits (changed 22 Dec 2026). The browser keeps only whether the debrief was opened (for the board's link to it) and the contacts used at the last visit (where the ammunition counter starts) |
| Skip | One "Skip" button on screen while any moment plays; it ends the whole sequence and marks it seen |
| Show again | A text button by each moment at rest; hidden with reduced motion |
| Reduced motion | Final state at once; every new animation is also switched off in CSS under `prefers-reduced-motion: reduce` |
| Text | Each moment has a visible text line with every fact it shows, announced once through a polite live region |
| Time | Message readable within 8 s of starting; the page stays usable while it plays |
| Look | Gunmetal and camo tokens only, in light and dark themes; motifs: stencil stamp, radar sweep, dispatch paper, shell casing; no confetti |
| Width | Fits 360 px with no sideways scroll; podium stacks vertically under 480 px |

## `/board` (My battle board)

| Moment | Where | Text |
|---|---|---|
| Fleet destroyed | Over the board after the replay; stamp stays at rest on the board | "ALL TARGETS DESTROYED · 14 Dec 18:42 UTC". Line: "You destroyed the whole fleet with 87 of your 250 contacts. Later contacts cannot add points, but ties are decided by machines destroyed, hits, fewer contacts needed and the earlier last scoring contact." |
| Fleet destroyed (shared board) | As above | "The club destroyed the whole fleet at 14 Dec 18:42 UTC." then the honour roll card |
| Honour roll | Card under the board, shared and team months | "Fleet destroyed by" + callsigns; each machine with "destroyed by G4ABC" |
| Badge stamp | Achievements list | The "Entire fleet destroyed" badge stamps on |
| Ammunition | Counter in the scorecard: "Contacts 187 / 250" | Spent: "Your 250 contacts are used up. Your board is locked in at 23 points. Your rank can still change as others upload." |
| Cease fire | Notice above the board while the month is closed | "CEASE FIRE. December has ended. Uploads close in 2 days 4 hours (Sun 3 Jan 23:59 UTC); standings are provisional." At zero: "Uploads have closed. Results are waiting to be finalised." |
| Nudge | Under the cease-fire notice | "Your last upload was on 29 Dec. Contacts from the rest of December can still count until 3 Jan 23:59 UTC." With a deadline: adds "if uploaded within 24 hours of the contact" |
| Results final notice | Top of the page, until the reveal is seen | "December's results are final: see your debrief." linking to `/history/2026-12` |

## `/history/:id` (finalised month)

| Moment | Where | Text |
|---|---|---|
| Reveal | The viewer's own board, with each machine they did not destroy drawn as an outline in turn | Caption per machine: "Command vehicle: JO31-JO33, never found" or "found 2 of 3 squares". Not signed in or did not play: the revealed board as today |
| Not revealed | Instead of the reveal | "The organiser chose not to reveal this fleet." |
| Debrief | Card styled as a stamped dispatch, beside or under the board | "DEBRIEF · December 2026 · G4ABC". Rank 3 of 18; 23 points (club average 14.2); 9 hits from 41 shots (22%); 2 machines destroyed; best contact "DL1XYZ in JO31, 14 Dec 18:42 UTC, destroyed the tank". No hits: "No hits this month." |
| Verification | Under the board | Opening envelope stamp, then "Fleet verified: matches the commitment published on 1 Dec 2026." Failure: "Could not verify the fleet: <reason>." never with a success stamp |
| Next battle | Under the debrief | "Next battle: January 2027 is under way, 24 days left. Board: Europe. Options: armoured machines (2 hits), hidden fleet." Options link to `/options#<option>` |
| Podium | Above the final standings | Third, then second, then first rise; "VICTORY" stamped on each player ranked first. Ties share a step. Its turn is last, and it then waits (keeping its space) until at least half of it is scrolled into view |
| Month in numbers | Under the standings | Squares nobody played; most-shot square and how many players shot it; longest survivor or "never found"; first hit with callsign and time. Unrevealed fleet: no squares (see [api-changes](api-changes.md)) |

## Another player's board (`/history/:id/player/:callsign`)

The debrief card without the best contact line. No moments play.

## `/options` (Game options)

A new section, "When the month ends", saying for each option how the end-of-game moments differ:

- Team and first come, first served: one fleet-destroyed moment for the whole club and an honour roll.
- Hidden fleet: the fleet-destroyed moment still shows; the reveal shows the whole fleet for the first time.
- Armoured machines: a machine counts as destroyed only when every square has taken all its hits.
- Upload deadline: the nudge only covers contacts still within the deadline.
- Another board: captions use that board's squares.
