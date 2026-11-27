# Implementation Plan: Leaderboards, History and Game Lifecycle

**Branch**: `006-leaderboards-history-and-game-lifecycle` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/006-leaderboards-history-and-game-lifecycle/spec.md`

## Summary

Monthly games keyed `YYYY-MM` are created idempotently with `INSERT OR IGNORE` plus seed-conditioned machine inserts in one D1 batch, triggered by the daily cron, first access, or organiser prepare. State is derived from time and `finalised_at`. After `ends_at + submissionGraceDays`, finalisation (cron or lazy on access) ranks the `game_results` projection with the engine's `rankResults()`, writes `final_rank` via a single JSON parameter, stamps `finalised_at`, and reveals the fleet when the rules allow, after which the game is immutable. Public read routes (config, current game, history, game, rules, leaderboard, fleet, health, version) and the complete v1 API contract with 19 stable error codes and caching rules are delivered here ([contracts/api-v1.md](contracts/api-v1.md)).

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022 modules

**Primary Dependencies**: Cloudflare Workers runtime + Cron Triggers, Wrangler 4; workspace `packages/game-engine` (`validateRules`, `placeFleet`, `canonicalLayout`, `fleetCommitment`, `rankResults`, replay — from 001/002), `packages/shared` (types, errors); 004's `apps/worker/src/http/*` pipeline, `auth/principal.ts`, `auth/rateLimit.ts`, `auth/settings.ts`. No new runtime npm dependencies (ADR-0009)

**Storage**: Cloudflare D1 — `games`, `machines`, `game_results`, `players`, `settings`, `audit_log` per [004 data-model.md](../004-player-identity-credentials-and-sessions/data-model.md)

**Testing**: Vitest 4.1 unit (co-located `*.test.ts`); `@cloudflare/vitest-pool-workers` integration incl. scheduled handler and D1 (`tests/integration/games/`, `tests/integration/contract/`); Playwright smoke for leaderboard/history pages is in 005

**Target Platform**: Cloudflare Workers Free (fetch + scheduled handlers)

**Project Type**: Web service (Worker JSON API) in the monorepo

**Performance Goals**: `/games/current` hot path 1 D1 read (isolate cache 60 s); leaderboard of 250 rows ≤ 3 ms CPU and 1–2 D1 reads; creation ≤ 3 round trips; finalisation ≤ 2 round trips; viewer sees 250-row leaderboard ≤ 2 s (SC-606)

**Constraints**: 10 ms CPU/invocation (fetch and cron); ≤ 50 D1 queries/invocation; ≤ 100 bound parameters (JSON parameter for rank writes); no KV/DO/Queues; Cache API unavailable on `workers.dev` ⇒ browser `Cache-Control` only

**Scale/Scope**: one game per month; 25–250 players; leaderboard reads ≤ 20,000/day within 5 M rows-read budget

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | Single Worker + D1; one daily cron; lazy triggers; finalisation without replay; JSON-parameter bulk update; browser caching to curb polling | PASS |
| II | Portable, Club-Owned | Cron schedule in committed template; no IDs; rules/region/mask come from per-installation settings seeded by setup (008) | PASS |
| III | Server-Authoritative, Deterministic | Ranks computed server-side by the pure engine; rebuild uses the same engine; stable tie-break keys documented (FR-612) | PASS |
| IV | Immutable Completed Games | Snapshot at creation; regeneration only before start with no QSOs; finalised rows never modified (guards in imports/rebuild); later settings never applied to existing games (SC-608 test) | PASS |
| V | Hidden Information | Seed/cells selected only in reveal path after finalisation; `/me/games/:id` limited to caller's destroyed machines; crawler test asserts no leak (SC-605) | PASS |
| VI | Security & Privacy | Members visibility enforced server-side; `private, no-store` for personalised data; no secrets in errors; parameterised SQL | PASS |
| VII | Test-First | Failing unit/integration/contract tests precede each story; contract tests for every route and error code | PASS |
| VIII | Accessible, Responsive | UI in 005; API provides labels (cell labels, "deleted" flag) needed for accessible rendering | PASS (N/A) |
| — | Engineering constraints | `/api/v1`, typed contracts in `packages/shared/src/api.ts`, stable error codes, structured logs | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/006-leaderboards-history-and-game-lifecycle/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── api-v1.md          # complete public/player API contract
├── checklists/
│   ├── requirements.md
│   └── api.md
├── tasks.md
└── analysis.md
```

### Source Code (repository root)

```text
packages/shared/src/
├── api.ts                          # games/leaderboard/history/fleet/me-games/imports DTO sections
└── errors.ts                       # 19 codes (created in 004 T008; verified here)

apps/worker/src/
├── scheduled.ts                    # cron: ensure current (+next on last day), finalise due, 004 retention purge
├── lifecycle/
│   ├── calendar.ts                 # gameIdFor, bounds, isLastDayOfMonth
│   ├── state.ts                    # effectiveState(game, now), isOpenForImports
│   ├── snapshot.ts                 # build + validate rules snapshot from settings, rules hash
│   ├── createGame.ts               # ensureGame (race-safe batch) + in-isolate cache
│   ├── finalise.ts                 # finaliseIfDue (ranks JSON + guarded updates)
│   ├── leaderboard.ts              # inclusion, ranking, deleted display, visibility
│   ├── history.ts                  # history items, winners
│   ├── reveal.ts                   # fleet reveal DTO (only place selecting seed/cells for output)
│   ├── playerState.ts              # /me/games/:id, /me/qsos annotation, rebuild
│   └── repo.ts                     # SQL with explicit column lists
└── routes/
    ├── games.ts                    # /config /health /version /games/* 
    └── me.ts                       # (004) + /me/games/:id, /me/games/:id/rebuild, /me/qsos

tests/integration/
├── games/                          # lifecycle, creation race, finalisation, leaderboard, history, reveal, hidden-info
└── contract/                       # route-by-route contract + error-code + cache-header tests
```

**Structure Decision**: Lifecycle logic in `apps/worker/src/lifecycle/*`, thin route adapters in `routes/games.ts` (and `/me/games` additions in `routes/me.ts`, shared with 004), cron entry in `scheduled.ts` — as specified in ARCHITECTURE.md §2/§4/§8. Engine functions are imported, never re-implemented.

## Complexity Tracking

No constitution violations.
