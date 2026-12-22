# UI contract: Fog and thick fog

What players see. Look and motion are in [research R8](../research.md#r8-the-fogs-look). All text uses a normal dash (-), never an em dash (FR-1713).

## Board (`/` and `/history/:id` while the fog is in force)

- **Status line** above the board (text, announced once): "Fog: the map and the deployable squares are hidden until the results are final on {date}." or "Thick fog: the map, the deployable squares and all results are hidden until the results are final on {date}."
- **Map**: not loaded, and the "Show map" toggle is not shown.
- **Grid**: column letters, row numbers and square names readable. Drifting fog over the squares (denser for thick fog), with cell symbols drawn above it.
- **Cells, fog**: unplayed, miss, hit, destroyed as today. No blocked styling.
- **Cells, thick fog**: unplayed, or **fired**: a new symbol (a small crosshair ring, distinct from miss and hit, not by colour alone). Accessible name: "{label}, square {square}: Fired, shot by contact with {call}".
- **Legend**: "Blocked (sea)" removed while fogged. Thick fog: "Fired - result hidden until the fog clears" replaces miss, hit and destroyed.
- **Square details**: no "Deployment" row. Thick fog: state "Fired" or "Not yet targeted", and the player's own contact.
- **Live heatmap**: listens to every square on the board (all are `blocked: false`).
- **Replay** (FR-535): works as today. In thick fog, fired squares fade in like misses, with no bursts or stamps.

## Score panel and fleet list (thick fog)

- Score, hits, rank and destroyed show "Hidden in the fog" in place of numbers. Contacts, allowance, shots fired, off-board and missing locator show as today.
- Fleet list: machines listed as today (or not, if the fleet is hidden), none marked destroyed, with a line "Which machines you hit is revealed when the fog clears."
- Moments (spec 014) and achievements: not shown until the fog clears.

## Upload result (thick fog)

"{gameId}: {n} shots fired into the fog. Results are revealed when the month is finalised." in place of points, hits and destroyed.

## Leaderboard (thick fog)

Columns: Callsign, Shots fired, Contacts used. No rank column. A caption: "Thick fog: scores and ranks are hidden until the results are final on {date}." Fog: unchanged.

## When the fog clears (every page load; not remembered between visits since 22 Dec 2026)

1. The board opens with fog on it. Fog lifts outwards and fades (about 1.5 s).
2. The normal replay plays.
3. A text line: "The fog has cleared. Here is what you hit." (fog) / "The fog has cleared. Here is what really happened." (thick fog)

Reduced motion: no lift and no replay; the board appears at once with the same line.

## Rules, help, "What counts", game options

- **Rules and "What counts"**: a row "Fog: Fog - the map and deployable squares are hidden until the results are final" or "Thick fog - the map, the deployable squares and all results are hidden until the results are final". After clearing: "This month was played in fog" / "in thick fog".
- **Help**: a "Fog" section explaining both strengths, why players should spread their contacts, and that results are never changed by fog.
- **Game options page** (`/options`): a "Fog" row (current: "None", "Fog" or "Thick fog"), entries in OPTION_FOR_RULE, the combinations from research R11 in "How the options combine", and the scenario idea.

## Accessibility

- Fog layers are decorative (`aria-hidden`), and never take focus or pointer events.
- Every fogged fact is stated in text (status line, legend, panel), so nothing depends on the fog's look.
- Contrast of symbols and text over both fog densities is tested (`contrast.test.ts`), and the axe scan runs on a fogged and a thick-fogged board.
- Reduced motion: still veil, no lift.
