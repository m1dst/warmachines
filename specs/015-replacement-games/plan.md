# Implementation Plan: Replacement games

**Branch**: `015-replacement-games` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/015-replacement-games/spec.md`

## Summary

Let an organiser end the running game at the present moment and start a replacement that runs to the end of the month, in one atomic `game replace` admin command. The replacement inherits the old game's rules (changed only by the options given), draws a new fleet and gets its own id (`2026-12b`). Games are found by their stored windows instead of by month id, which is what the engine already scores against, so no engine change is needed. A D1 migration widens the `games.id` CHECK and adds `replaces_game_id`. First use: replace December 2026 with armour 2 on `central-europe-v1`, individual hit mode.

## Technical Context

**Language/Version**: TypeScript (strict), Node >= 22.12 for tooling

**Primary Dependencies**: existing only (Cloudflare Workers runtime, D1, React web app, `@sdarc/radio-kit`); no new dependency

**Storage**: Cloudflare D1; migration `0005_replacement_games.sql` (rebuild of `games` and the tables referencing it, research R2)

**Testing**: Vitest projects `shared`, `game-engine`, `web`, `scripts`, `worker` (Workers runtime + D1); Playwright e2e with axe

**Target Platform**: Cloudflare Worker + D1 (Free plan); browser SPA; local Node admin CLI

**Project Type**: web application (monorepo: `apps/worker`, `apps/web`, `packages/shared`, `packages/game-engine`, `scripts`)

**Performance Goals**: current-game and open-game lookups add at most 1 query per request (games table at most 120 rows)

**Constraints**: Free-plan limits in `docs/FREE_TIER_BUDGET.md` (10 ms CPU, 50 queries per invocation); replacement work runs in the admin CLI, not the Worker

**Scale/Scope**: about 25 to 250 players; at most 9 games per month

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Assessment |
|---|---|
| I. Free-Tier First | Pass. No new product. Replacement computed in the CLI. Lookups are single small queries. Migration copies `games` and the four tables referencing it once (a few thousand rows), far inside the daily write limit. |
| II. Portable deployments | Pass. No club-specific values. Migration is idempotent through Wrangler's migration table; nothing destroyed without typed confirmation (`game replace` requires it). |
| III. Deterministic results | Pass. Engine unchanged; each game scored from its stored window, rules and fleet. FR-1509 verified by `game verify --all` on a restored backup. |
| IV. Immutable games | Pass, with note. The replaced game's rules, mask, fleet and engine version do not change; only its window is shortened and it is finalised, an audited lifecycle action on a game that is not completed. Recorded in ADR-0025. The replacement gets its own immutable snapshot. |
| V. Hidden information | Pass. New fleet seed and machines follow existing rules; tests assert the replacement's unhit cells never appear in player or public responses. |
| VI. Security and privacy | Pass. Organiser-only CLI; id validation bounded by a strict pattern; parameterised SQL. |
| VII. Test-first, verified | Pass. Failing tests first for id helpers, window lookup, attribution, migration and the command; e2e for the player view. |
| VIII. Accessible | Pass. Notes about replacement and early end are text, not colour. |
| Workflow | ADR-0025; `docs/OPERATIONS.md`, `/options` page and `docs/TRACEABILITY.md` updated; migration has a rollback note. |

Post-design re-check: unchanged, no violations. Complexity Tracking not needed.

## Project Structure

### Documentation (this feature)

```text
specs/015-replacement-games/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-game-replace.md
│   └── api-changes.md
├── checklists/requirements.md
└── tasks.md             (next: /speckit-tasks)
```

### Source Code (repository root)

```text
migrations/
└── 0005_replacement_games.sql          # games + referencing tables rebuild, replaces_game_id (R2)

packages/shared/src/
├── (month/id helpers)                  # isGameId, parseGameId, replacementId, gameDisplayName (R1)
└── (api types)                         # GameSummary + PublicConfig additions

apps/worker/src/
├── services/games.ts                   # currentGame, openGamesAt, gameForQso, gameName, toSummary fields (R4)
├── routes/games.ts                     # /games/current, /config, id validation
├── routes/me.ts                        # default game, id validation
├── routes/imports.ts                   # attribution by window (R4)
└── scheduled.ts                        # uses currentGame; finalise query unchanged

apps/web/src/
├── features/upload/importer.ts         # bucket by window, "before this game started" count (R5)
├── pages/Game.tsx                      # previousGameId, replacement and early-end notes
├── pages/(history, leaderboard)        # names and notes
└── pages/Options.tsx                   # replacement games entry

scripts/
├── admin.ts                            # game replace; other game commands accept both id forms
└── lib/                                # shared rules-from-flags parsing reused by prepare and replace

docs/
├── decisions/0025-replacement-games.md
├── OPERATIONS.md                       # new section 4.9d and command table row
└── TRACEABILITY.md                     # FR-1501..FR-1514

tests/ and per-package test folders     # unit, worker integration (migration, attribution), scripts (replace), e2e
```

**Structure Decision**: Existing monorepo layout; no new package. Rules-from-flags parsing in `scripts/admin.ts` `prepare` is extracted to a helper so `replace` validates identically (FR-1501).

## Complexity Tracking

Not needed: no constitution violations.
