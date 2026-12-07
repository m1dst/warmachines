# Research: End-of-game moments

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-07

Each section records a decision, why it was made, and what else was considered. Nothing in the Technical Context was left open.

## R1. Where the finalised-month moments play

**Decision**: The reveal, debrief, verification and next-battle moments play on the month's history page (`/history/:id`). For a signed-in player who played that month, the page shows their own board (from `GET /me/games/:id`, which already works for finalised months) with the unfound machines drawn over it as outlines. Other viewers see the revealed fleet board as today. On `/board`, a one-line notice ("December's results are final: see your debrief") links there while the latest finalised month's reveal is unseen in this browser.

**Rationale**: Once a month is finalised it drops out of `openGames`, so `/board` shows the new month. The history page already loads the game, the fleet and the standings, and runs the fleet check.

**Alternatives considered**: Keeping the finished month on `/board` until the reveal is seen (confusing while the new month is running); a separate debrief route (more navigation, and the standings and podium would be split from it).

## R2. Club statistics ("Month in numbers") and the club average

**Decision**: No replay of the month. Each time a player's result is recalculated (every upload, a path already within the CPU budget), the result row in `game_results` also stores a compact record of that player's shots in a new `shots_json` column: for each shot its cell, whether it hit and the contact time, plus the machines the player destroyed and when. No worked callsign is stored there. When a month is finalised (`maybeFinalise`, called by requests and the daily cron, and the admin `game finalise` command), the summary is built by adding up those rows and stored in a new `game_summaries` table (migration `0004_game_summaries.sql`) in the same batch. A new public endpoint, `GET /games/:id/summary`, reads that row; the leaderboard visibility setting applies to it. Months finalised before this feature have no shot records: their summary, built on first request from `game_results`, holds only `players` and `averageScore`.

**Rationale**:
- Constitution I: building from up to 250 stored rows is an aggregation, not a replay, so finalisation stays cheap. A replay of every player (up to 250 players with 250 contacts each) in one request is far heavier than an individual month's normal requests and could exceed the 10 ms CPU limit. A benchmark task measures the aggregation at 25, 50, 100 and 250 players and records it in the capacity estimate (`docs/FREE_TIER_BUDGET.md`, which ARCHITECTURE.md links to but which is missing).
- Retention: the daily cron deletes the stored contacts of finalised months older than the retention period (`apps/worker/src/scheduled.ts`). A summary built later from contacts would be wrong; one built at finalisation is not affected.
- Constitution IV: the summary is fixed at the moment the standings are frozen, from the same rows, so it never depends on when it is first requested or on later account deletions.
- Constitution VI: the shot records exist only to build the summary, so the finalise step clears them for the month straight after writing it. The stored summary holds player ids, turned into callsigns on each request, so a player who later deletes their account shows as "Deleted player" with no callsign kept. Account deletion and retention work as before (ADR-0013).
- Both copies of the result upsert (the Worker's and the admin tool's, used by `game load` and `game rebuild`) write the shot record, so no path leaves a month's stats incomplete.

**Alternatives considered**: Replaying the month on the first summary request (CPU risk above, wrong after retention, and dependent on timing); computing in the browser (would need every player's shots, revealing other players' contacts); computing only in the admin CLI (finalisation is usually automatic).

**Recording**: ADR-0023 "End-of-month summary" records this, including the CPU and retention arguments.

## R3. Keeping hidden information hidden in the statistics

**Decision**: When the fleet is revealed, statistics may name squares. When it is not revealed, the summary names no squares: the first hit gives only the callsign and time, the most-shot square is left out, and so is the longest-surviving machine. The count of squares nobody played is still given. No statistic ever names a worked station.

**Rationale**: Constitution V. In an unrevealed month, the square of the first hit is a machine square.

## R4. Best contact and the honour roll

**Decision**: `GET /me/games/:id` gains `bestContact` (the player's own contact that destroyed their first machine, otherwise their first hit: worked callsign, square, UTC time, machine name if one was destroyed). `PublicPlayerBoard` never carries it. In shared and team months, `DestroyedMachine` gains `destroyedBy` (the callsign credited with the destroying hit), and the response gains `fleetDestroyedAt`, set when every machine is destroyed.

**Rationale**: The player's own board already shows their worked callsigns (`shotBy`), so `bestContact` reveals nothing new to them (spec clarification 2: others never see it). The honour roll needs who destroyed each machine, which only the server knows from `completedBy`.

## R5. Saying the fleet is destroyed in a hidden-fleet month

**Decision**: Allowed, in individual and shared-board months alike.

**Rationale**: The `fleet_destroyed` achievement already tells an individual player this mid-month. On a shared board, everyone sees every machine destroyed as it falls, and "all destroyed" reveals no position, only that the hunt is over.

## R6. Recording which moments have been seen

**Decision**: A new browser-only store, `apps/web/src/lib/seen-moments.ts`, keyed `wm.seenMoments.v1.<callsign or "public">.<gameId>`, holding the ids of the moments seen (`fleetDestroyed`, `outOfAmmo`, `ceaseFire`, `reveal`, `podium`, `verify`, `badge`). Every read and write is wrapped so blocked storage only means moments replay. Nothing is sent to the server (spec clarification 1).

**Rationale**: Same pattern and failure behaviour as `seen-board.ts`. It is a separate key so an existing board's seen state is untouched.

## R7. Order of moments and the existing board replay

**Decision**: One small sequencer per page plays due moments in game order: board replay of new shots, then fleet destroyed, then out of ammunition, then (on the history page) reveal, debrief, verification and podium. One "Skip" ends the whole sequence and marks every moment in it seen. On a finalised month's first visit, the board's own what-is-new replay is not played (spec edge case).

## R8. Animation technique

**Decision**: CSS keyframes and SVG elements only, with no new runtime dependency (ADR-0009). Timing is passed with custom properties, as the board replay already does. Reduced motion is detected with `matchMedia('(prefers-reduced-motion: reduce)')`; the CSS also disables every new animation under that media query, so a missed check still cannot move anything. Every moment reaches its readable state within 8 seconds (FR-1405); the fleet reveal spaces machines so that 8 machines fit.

**Alternatives considered**: An animation library (bundle size, dependency policy); canvas (bad for accessibility, and duplicates the SVG board).

## R9. Ammunition counter

**Decision**: Worked out in the browser from `counters.consumedQsos` and `rules.qsoAllowance`. During a replay it counts up from the value last seen in this browser to the current value, across the replay's duration.

**Rationale** (the spec says "counts up during the replay" accordingly): Contacts that use allowance but fire no new shot (a square already shot) make an exact per-shot count impossible without sending each contact, which the board does not need.

## R10. "You can still upload" nudge

**Decision**: `GET /me/games/:id` gains `lastUploadAt`: the time of the player's latest completed import (any month). The nudge shows when the month is closed, the player has contacts in it, `lastUploadAt` is before `endsAt`, and allowance remains. With an upload deadline, the nudge is shown only while `endsAt + uploadWithinHours` is still ahead, and says so.

**Rationale**: A contact's `received_at` does not change on re-upload, so the latest import is the right signal for "has uploaded since the month ended".

## R11. Next battle

**Decision**: The history page fetches the following month with the existing `GET /games/:id`. If it is active it shows "under way, N days left"; if prepared but not started, "starts in N days"; if it cannot be loaded, the line is left out. Options are described with the existing rules-summary component and linked to the Game options page.

**Rationale**: Results are finalised after the grace period, so the following month is almost always already running. The spec was updated to match (Story 7, FR-1445).

## R12. Fleet check date

**Decision**: `GameDetail` gains `committedAt` (the game's `created_at`), the moment the commitment was published. The existing browser check is reused; only how its result is shown changes.

## R13. Cease-fire countdown

**Decision**: A browser timer that ticks every minute while the page is visible, computed from `submissionClosesAt`. No server requests. At zero it switches to "uploads have closed, results are waiting to be finalised".

## R14. Testing approach

**Decision**:
- Worker tests (`apps/worker/test`): shot records saved with each result; summary built at finalisation, stored and returned, and still correct after the month's contacts are deleted; no squares when the fleet is unrevealed; no worked callsigns anywhere in the summary or public boards; `bestContact` only on `/me`; `destroyedBy` and `fleetDestroyedAt` in shared and team months; leaderboard visibility applied.
- Web unit tests: `seen-moments`, the sequencer, debrief and podium builders, nudge rules, countdown formatting.
- Playwright (`tests/e2e/end-of-game.spec.ts`): each moment plays once and shows at rest afterwards; "Show again" and "Skip"; reduced motion emulated with no running animations; axe scans; 360 px width.
- Fixtures: seeded months for each case (fleet destroyed, out of ammunition, grace period, finalised revealed and unrevealed, team).
