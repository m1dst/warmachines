# UI contract: Fog handicap

What players see. The fog's look, cells, legend, square details, score panel and clearing reveal are spec 017's ([017 ui-fog.md](../../017-fog-of-war/contracts/ui-fog.md)), driven by the player's effective fog. This file lists only what differs. All text uses a normal dash (-), never an em dash (FR-1813).

## Badge (FR-1809)

- A small fog symbol followed by text: "Fog handicap" or "Thick fog handicap". Never colour alone. Uses the existing palette; contrast tested.
- Shown by the callsign on: the leaderboard (live and final), the final standings, a public player board (after finalisation), the player's own board heading and the certificate.
- Has an info tip: "This player plays under a {thick} fog handicap set by the organisers: {what it hides}."

## The handicapped player's own board

Status line, in place of 017's when the handicap decides the strength:

- Fog handicap: "You are playing under a fog handicap: the map and the deployable squares are hidden from you until the results are final on {date}."
- Thick fog handicap: "You are playing under a thick fog handicap: the map, the deployable squares and all your results are hidden until the results are final on {date}."
- When the month's own fog is the same strength or stronger, 017's line is shown, followed by "You also have a {thick} fog handicap."

Score panel line under a thick handicap: "You are playing under a thick fog handicap: your points, hits and rank are revealed when the results are final."

## Banner (added 2026-12-12, after release)

A signed-in player with a handicap sees a banner under the site header on every page, a region named "Your fog handicap":

- Thick: "You are playing under a thick fog handicap, set by the organisers. Your board, score and rank are hidden from you and from everyone else until each month's results are final. It never changes your score. How handicaps work"
- Fog: "You are playing under a fog handicap, set by the organisers. The map and the deployable squares are hidden from you only; your hits, score and rank show as usual. It never changes your score. How handicaps work"
- "How handicaps work" links to `/options#player-handicaps`. A "Dismiss" button (accessible name "Dismiss the fog handicap notice") hides it in this browser for this player (`localStorage` `wm.handicapBanner.<CALLSIGN>` holds `<strength>@<fogHandicapSince>`). It shows again when the handicap changes: another strength, or the same one set again later.
- Look (design record for the gunmetal and camo theme): `--c-panel2` background, `--c-text` text, `--c-accent` link, a `--c-line` bottom border, and the badge's three-line fog symbol in `--c-muted` at the start. `contrast.test.ts` checks the text and link (at least 4.5:1) and the symbol (at least 3:1).

## Welcome page

When a signed-in player has a handicap (`principal.fogHandicap`), the welcome page's battlefield is drawn with the stronger of the month's fog and that handicap: no map, no deployable squares, the fog layers, and the same status line as their own board. Signed-out visitors and unhandicapped players see it as today.

## Leaderboard (live month)

- Thick-handicapped players are listed after the ranked players, under a sub-heading "In the fog", with callsign, badge, shots fired and contacts used, and "Hidden in the fog" in the score column. No rank. As built: one cell across the Points, Shots, Hits and Destroyed columns reads "Hidden in the fog ({n} shots fired)", so shots fired is not read as the Shots column (different squares). The "In the fog" heading row is styled like the column headings (muted, upper case), not like the leader's amber row.
- A caption when any row is withheld: "Players with a thick fog handicap are not ranked until the results are final on {date}."

## When the fog clears

017's reveal, once per browser. The line names the handicap when the month had no fog of its own: "Your fog handicap has cleared. Here is what you hit." / "Your thick fog handicap has cleared. Here is what really happened."

## Certificate

A line under the placing: "Played under a fog handicap" / "Played under a thick fog handicap". On the PDF and PNG too.

## Help and game options

- **Help**: a "Fog handicap" paragraph in the Fog section: what it is, who sets it, that it never changes a score, and that a plain fog handicap is honour-based.
- **Game options page** (`/options`): a "Player handicaps" section below the month options (research R12): both strengths, the honour-based notes, the combinations table and the scenario idea.

## Accessibility

- The badge is text plus a decorative symbol (`aria-hidden`), and its info tip is keyboard operable like the other info tips.
- The "In the fog" group is a separate table body with its own heading, so screen readers hear that these players are unranked.
- Everything else is 017's (reduced motion, contrast over both densities, axe scans).
