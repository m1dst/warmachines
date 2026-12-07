# Quickstart: End-of-game moments

How to see each moment working and run its checks. What each moment shows is in [contracts/ui-moments.md](contracts/ui-moments.md); the API is in [contracts/api-changes.md](contracts/api-changes.md).

## Prerequisites

- `npm ci` and the radio-kit sibling folder, as in the README.
- `npm run dev` (local Worker and D1 on :8787, web on :5173).
- A browser profile you can clear, or a private window (moments play once per browser).

## Automated checks

```bash
npm run test:integration   # summary endpoint, hidden-information and privacy rules, new /me fields
npm run test:unit          # seen moments, sequencer, debrief, podium, nudge, countdown
npm run test:e2e -- tests/e2e/end-of-game.spec.ts   # every moment, reduced motion, axe, 360 px
npm run bench:summary      # finalise step at 25/50/100/250 players; must stay well inside 10 ms CPU (name set in T029)
npm run ci:local           # everything CI runs
```

## Manual walk-through

The end-to-end fixtures seed one local month per case. To make your own, use `npm run admin -- game prepare` with the options below, upload ADIF from `tests/fixtures/synthetic`, and use `game finalise <YYYY-MM> --allow-early` to finalise.

| Scenario | Set-up | Expect |
|---|---|---|
| Fleet destroyed | Individual month; upload a log that hits every machine square | Replay, sweep, dimmed squares, "ALL TARGETS DESTROYED" stamp, line with "N of 250 contacts", badge stamped. Reload: stamp at rest, no replay |
| Out of ammunition | Upload more counting contacts than the allowance | Counter counts up, spent state, "locked in at N points" line |
| Cease fire | A month in its grace period; a player whose last upload was before the month ended | Countdown, exact close time, nudge with the upload date. Upload again: no nudge |
| Team honour roll | `game prepare <month> --hit-mode team`; three players hit different machines and the fleet falls | Each player sees the shared moment and the honour roll with all three |
| Reveal and debrief | Finalise a month with a revealed fleet; open `/history/<month>` signed in | Unfound machines outlined one by one with captions; debrief values match the standings |
| Not revealed | Finalise a month with `revealFleetOnCompletion` off | No outlines; the not-revealed line; month in numbers without any square |
| Podium | Finalised month with four or more players, including a tie | Steps in rank order, shared step for the tie, "VICTORY" on every player ranked first |
| Another player's board | Select a callsign in the final standings | Debrief without best contact; nothing plays |
| Reduced motion | Turn on "reduce motion" in the operating system (or emulate it in dev tools) and repeat any scenario | Final states at once, nothing moves, no "Show again" |
| Phone width | 360 px wide | No sideways scrolling; podium stacked |

## Privacy spot checks

- `curl localhost:8787/api/v1/games/<unrevealed month>/summary` holds no locator square and no worked callsign.
- `curl localhost:8787/api/v1/games/<month>/players/<callsign>` has no `bestContact`.

## Upgrading an installation

After deploying this release, run `npm run admin -- --env remote game rebuild <YYYY-MM>` for each month that is not yet finalised (the current month, and the previous one if it is in its grace period). Results saved before the release then get shot records, so those months' stats are complete. Months finalised before the release show only the player count and club average.
