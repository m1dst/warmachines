# Implementation Plan: End-of-game moments

**Branch**: `014-end-of-game-moments` | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/014-end-of-game-moments/spec.md`

## Summary

Seven short, themed moments for the ways a month ends for a player: whole fleet destroyed, out of ammunition, cease fire (grace period), and on finalisation the fleet reveal, debrief, verification, podium, month in numbers and next battle, plus an honour roll for shared-board months. Almost everything is built in the browser from data the API already sends. The server adds a few fields to existing responses (`bestContact`, `lastUploadAt`, `fleetDestroyedAt`, `destroyedBy`, `committedAt`) and one new public endpoint, `GET /games/:id/summary`. Each result recalculation also saves a compact shot record on the player's result row, and finalisation adds those rows up into a new `game_summaries` table, with no replay of the month. Animations use CSS keyframes and SVG with no new dependency. They play once per browser, can be skipped, and stand still under reduced motion.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022, CSS with custom properties

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1 (Wrangler 4); workspace packages `@war-machines/shared`, `@war-machines/game-engine`; `@sdarc/radio-kit`. No new runtime dependency (ADR-0009)

**Storage**: D1, with a new `game_summaries` table and a new `game_results.shots_json` column (migration `0004_game_summaries.sql`); browser `localStorage` key `wm.seenMoments.v1.*`

**Testing**: Vitest 4.1 (`worker` project with the Workers pool; `web` project with jsdom); Playwright 1.65 with `@axe-core/playwright` for e2e, reduced motion and accessibility

**Target Platform**: Latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile; Cloudflare Workers Free plan

**Project Type**: Web application in the monorepo (`apps/web`, `apps/worker`, `packages/shared`)

**Performance Goals**: Each moment's message readable within 8 s (FR-1405); no layout shift on the board page while moments play; summary requests served from D1 by reading the stored row plus one callsign lookup; building the summary at finalisation for 250 players well inside the CPU limit (measured, research R2)

**Constraints**: 10 ms CPU per request on the Free plan (no request replays a whole month: the summary is an aggregation of stored result rows at finalisation, research R2); summaries must survive QSO retention; CSP-compatible (no inline scripts); no hidden fleet data or worked callsigns in any public response (Constitution V and VI); WCAG 2.2 AA; 360 px width

**Scale/Scope**: 25 to 250 players per installation, up to 250 counting contacts each; one summary row per month; 9 moment ids; 3 pages touched (`/board`, `/history/:id`, `/options`) plus the player board page

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | One Worker, no new services. No month replay: shot records are saved on the already-budgeted recalculation path and added up once at finalisation; a benchmark task measures that at 25/50/100/250 players and updates the capacity estimate. Every other moment uses data already fetched. Countdown is a browser timer, with no polling | PASS |
| II | Portable, Club-Owned | Additive migration, applied by the existing idempotent setup and deploy; no new settings, IDs or URLs | PASS |
| III | Server-Authoritative, Deterministic | Scores, ranks, destruction times and statistics all come from the server; the browser only arranges them. The summary is a replay with the existing engine | PASS |
| IV | Immutable Completed Games | The summary is built in the same batch that freezes the standings, from the same rows, and written once (`INSERT OR IGNORE`); no result is changed. No rules or engine version bump, because scoring is untouched | PASS |
| V | Hidden Information Stays Hidden | Summary for an unrevealed fleet names no square; `fleetDestroyedAt` reveals nothing the achievement and shared board do not already show (R5); tests assert both | PASS |
| VI | Security and Privacy | Shot records are kept only while a month is open and cleared when it is finalised; the stored summary holds player ids, not callsigns, so deletions leave nothing behind; `bestContact` only on the player's own `/me` response; never on public boards or the summary; the summary follows the leaderboard visibility setting; read-only routes, so no new CSRF surface | PASS |
| VII | Test-First | Worker, unit and e2e tests listed in R14 are written first for each story | PASS |
| VIII | Accessible, Responsive | Text equivalents with a live region; reduced motion enforced in code and CSS; keyboard-operable Skip and Show again; axe scans; 360 px layouts | PASS |
| - | Engineering constraints | TypeScript strict; API types in `packages/shared` kept in sync with the api-v1 contract; ADR-0023 records the summary decision | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/014-end-of-game-moments/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R14
├── data-model.md        # Phase 1: game_summaries, new fields, seen moments
├── quickstart.md        # Phase 1: how to see and test each moment
├── contracts/
│   ├── api-changes.md   # Delta to the 006 api-v1 contract
│   └── ui-moments.md    # Where each moment appears and what it says
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
migrations/
└── 0004_game_summaries.sql            # new table, game_results.shots_json

scripts/
└── admin.ts                           # result upsert copy saves shots_json; game finalise writes the summary and clears shot records

packages/game-engine/src/
└── summary.ts (+ .test.ts)            # new, pure: shot record of a result; summariseMonth(rows, fleet, rules, revealed)

packages/shared/src/
└── api.ts                             # MonthSummary, BestContact; new fields on GameDetail,
                                       # PlayerGameState, DestroyedMachine

apps/worker/src/
├── routes/games.ts                    # GET /games/:id/summary; committedAt via toDetail
├── routes/me.ts                       # bestContact, lastUploadAt, fleetDestroyedAt, destroyedBy
├── services/games.ts                  # committedAt in toDetail; maybeFinalise writes the summary
├── services/results.ts                # upsert also saves shots_json
└── services/summary.ts                # new: read game_results, call summariseMonth, store and load
apps/worker/test/
└── end-of-game.test.ts                # new

apps/web/src/
├── lib/seen-moments.ts (+ .test.ts)   # new: browser-only seen store
├── lib/moments.ts (+ .test.ts)        # new: due-moment rules, sequencer, debrief/podium/nudge builders
├── components/Moments.tsx             # new: Stamp, RadarSweep, DispatchCard, AmmoCounter,
│                                      # CeaseFire, HonourRoll, Podium, MonthInNumbers, Verify, NextBattle
├── components/Board.tsx               # outline overlay for the reveal; dimming; stamp slot
├── pages/Game.tsx                     # wire moments into MyBoard, HistoryGame, PlayerBoardPage
├── pages/Options.tsx                  # "When the month ends" section
└── styles.css                         # moment styles and keyframes, reduced-motion overrides

tests/e2e/
└── end-of-game.spec.ts                # new, with seeded months per scenario

docs/
├── decisions/0023-end-of-month-summary.md   # new ADR
├── FREE_TIER_BUDGET.md                      # recreated: limits, capacity estimate, summary benchmark
└── OPERATIONS.md                            # note: summary built at finalisation, survives retention
specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md   # change log + section 8
```

**Structure Decision**: Use the existing monorepo layout. Server changes stay in the game and player routes with one new service. Web logic that can be unit tested (what is due, the ordering, the builders) lives in `lib/`, separate from the presentational components, following `seen-board.ts`.

## Delivery order

The stories can ship one at a time in this order. Each builds on the shared moment framework from the first step.

1. Framework: `seen-moments`, sequencer, Skip / Show again, reduced motion, live region, stamp component.
2. Story 1 (P1): reveal outlines and debrief, including `bestContact` and the summary endpoint (needed for the club average).
3. Story 2 (P1): fleet destroyed and badge stamp (`fleetDestroyedAt`).
4. Story 3 (P2): honour roll (`destroyedBy`).
5. Story 4 (P2): podium and month in numbers.
6. Story 5 (P2): ammunition counter.
7. Story 6 (P3): cease fire and nudge (`lastUploadAt`).
8. Story 7 (P3): verification moment (`committedAt`) and next battle; Options page section.

## Complexity Tracking

None.
