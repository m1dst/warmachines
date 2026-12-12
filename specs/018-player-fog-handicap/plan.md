# Implementation Plan: Fog handicap for individual players

**Branch**: `018-player-fog-handicap` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/018-player-fog-handicap/spec.md`

## Summary

An organiser can put one player under spec 017's fog or thick fog while everyone else plays the month as its rules say. The handicap is a column on the player (`players.fog_handicap`), set with `player handicap <callsign> fog|thick|none` and lasting until removed. It is not a rule: it is outside the rules hash and changes no result.

The Worker applies it in two places only. The player's own `/me` routes use the **effective fog**, the stronger of the month's fog and their handicap, through 017's existing `fogPlayerState`, and the embedded game detail drops the mask and rules hash. So the web draws a handicapped board with 017's fog rendering and no new rendering path. The leaderboard withholds every thick-handicapped row for everyone (shots fired only, no score or rank), and ranks the other players among themselves so no gap gives a score away. Public game routes stay unchanged and cached: a plain fog handicap is honour-based, as the spec says. At finalisation the existing finalise statement also snapshots each player's handicap into `game_results`, for the final badge, the certificate note and the clearing reveal.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022, CSS with custom properties

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1 (Wrangler 4); workspace packages `@war-machines/shared`, `@war-machines/game-engine`. No new dependency and no new asset

**Storage**: D1 migration `0007_fog_handicap.sql`: `players.fog_handicap`, `players.fog_handicap_set_at`, `game_results.fog_handicap` (research R2). Browser: 017's `wm.fogCleared.<gameId>` key, reused

**Testing**: Vitest 4.1 projects (`shared`, `scripts`, `web` with jsdom, `worker` with the Workers pool); Playwright 1.65 with `@axe-core/playwright`

**Target Platform**: Latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile; Cloudflare Workers Free plan

**Project Type**: Web application in the monorepo (`apps/web`, `apps/worker`, `packages/*`, `scripts/`)

**Performance Goals**: no added D1 query on the leaderboard or finalisation (the handicap is read in joins and statements that already exist); at most one small added read on `/me/games/:id`, rebuild, export and `/auth/me` (the player's handicap), well inside 50 queries per invocation; filtering is a linear pass over the leaderboard rows

**Constraints**: Constitution V, so no thick-handicapped player's result appears in any response before finalisation (research R1, R10); months and installations with no handicap byte-identical to today (SC-1804); public game routes stay cacheable for everyone; WCAG 2.2 AA for the badge and leaderboard groups; 360 px width; normal dashes only

**Scale/Scope**: 1 migration (3 columns); 4 API types gain `handicap` and `Principal` gains `fogHandicap`; 7 routes touched (`/me/games/:id`, rebuild, export, `/auth/me`, leaderboard, public player board, certificate); 1 CLI subcommand plus `list`/`show`/`delete` changes; pages touched: board, welcome page, score panel, leaderboard, final standings, public player board, certificate, help, options

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | No new service. Leaderboard and finalisation add no statement; `/me` routes add at most one indexed primary-key read. No replay, no recompute when a handicap changes | PASS |
| II | Portable, Club-Owned | Set per installation by its organisers with the admin CLI; nothing club-specific in source; the migration is idempotent through the existing migration runner | PASS |
| III | Server-Authoritative, Deterministic | Results computed exactly as today and never read the handicap. Filtering happens after scoring, in the Worker, reusing 017's pure engine functions | PASS |
| IV | Immutable Completed Games | Rules, fleet and hash untouched; no version bump (research R11). A completed month's handicap is a snapshot written once by the finalise statement, so later handicap changes never alter it | PASS |
| V | Hidden Information Stays Hidden | Extends it per player: a thick-handicapped player's results are hidden from every viewer until finalisation (outside team and shared-hit months, by the clarified FR-1808). `handicap.test.ts` covers every route, four viewers, three hit modes, with a byte-identical check across two fleets (research R10) | PASS |
| VI | Security and Privacy | One organiser-set field per player; no personal data added. Changes audited with the organiser's note. Cleared on deletion | PASS |
| VII | Test-First | The Worker leak test, CLI tests and web rendering tests are written first for each story | PASS |
| VIII | Accessible, Responsive | Badge is text plus a decorative symbol; withheld rows are a labelled group; board reuses 017's accessible fog; contrast and axe checks extended | PASS |
| - | Engineering constraints | TypeScript strict; types in `packages/shared` with the api-v1 change log; numbered forward-only migration with documented rollback (research R2); ADR-0028 | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/018-player-fog-handicap/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R12
├── data-model.md        # Phase 1: columns, effective fog, API types
├── quickstart.md        # Phase 1: how to see and test a handicap
├── contracts/
│   ├── api-changes.md   # Delta to the api-v1 contract (after 017)
│   ├── admin-cli.md     # player handicap, list --handicapped, show, delete
│   └── ui-handicap.md   # Badge, status lines, leaderboard groups, certificate, help, options
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
migrations/
└── 0007_fog_handicap.sql                 # new: players.fog_handicap, fog_handicap_set_at; game_results.fog_handicap

packages/shared/src/
└── api.ts                                # FogHandicap; handicap on PlayerGameState, LeaderboardEntry,
                                          # PublicPlayerBoard, CertificateResponse

apps/worker/src/
├── services/fog.ts                       # strongerFog, handicapFog, effectiveFog; withheld leaderboard entry
├── services/games.ts                     # finalise UPDATE also copies fog_handicap; toDetail takes a fog override
├── routes/me.ts                          # /me/games/:id, rebuild, export use effectiveFog; `handicap` field
├── routes/auth.ts                        # wraps radio-kit's /auth/me to add principal.fogHandicap
├── routes/games.ts                       # leaderboardEntries reads the handicap, withholds and ranks;
│                                         # handicap on public player board and certificate
apps/worker/test/
└── handicap.test.ts                      # new: every route, four viewers, normal/team/shared, two fleets

scripts/
├── admin.ts                              # player handicap; list --handicapped; show; delete clears it
└── test/admin*.test.ts                   # CLI behaviour and audit entries

apps/web/src/
├── components/HandicapBadge.tsx          # new: symbol + text + info tip
├── components/Board.tsx                  # handicap status lines; reveal line
├── lib/rules.ts                          # boardFogLift also for a handicap
├── pages/Game.tsx                        # score panel line; leaderboard "In the fog" group and badges;
│                                         # badge on the public player board
├── pages/Welcome.tsx                     # battlefield fogged for a signed-in handicapped player
├── pages/Certificate.tsx                 # handicap line (view, PDF, PNG)
├── pages/Help.tsx                        # Fog handicap paragraph
├── pages/Options.tsx                     # "Player handicaps" section, combinations, scenario
├── styles.css                            # badge
├── contrast.test.ts                      # badge pairs
└── web.test.tsx                          # badge, groups, status lines

tests/e2e/
└── handicap.spec.ts                      # new: handicapped boards, leaderboard, clearing, axe

docs/
├── decisions/0028-fog-handicap.md        # new ADR
├── OPERATIONS.md                         # player handicap commands, what players see
├── ARCHITECTURE.md                       # effective fog
└── TRACEABILITY.md                       # FR-18xx to tests
specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md   # change log
README.md                                 # "Optional rules" list: handicaps
```

**Structure Decision**: use the existing monorepo layout and build on spec 017. The handicap decides only *which* 017 view a player gets, so the new Worker code is three small functions beside `fogPlayerState` in `services/fog.ts`, and the routes swap `fogMode` for `effectiveFog`. Leaderboard withholding sits in `leaderboardEntries`, which already serves both the leaderboard and `/me` ranks, so the two cannot disagree. No engine change.

## Delivery order

Each step can ship on its own; later steps build on earlier ones.

1. **Foundation**: migration 0007; shared types; `strongerFog`, `handicapFog`, `effectiveFog`; `player handicap`, `list --handicapped`, `show`, `delete`. Tests first, including the leak test skeleton.
2. **Story 1 (P1), playing blind**: `/me` routes use the effective fog and send `handicap`; `/auth/me` sends `fogHandicap`; web status lines, score panel line and the welcome page's board. Leak test: the player's own routes, both strengths, team and shared months.
3. **Story 2 (P1), leaderboard**: withheld rows, ranking without them, `/me` ranks; web "In the fog" group and badges. Leak test: every viewer, byte-identical across two fleets.
4. **Story 3 (P1), clearing**: finalise snapshot; final badges (standings and public player boards); `boardFogLift` for handicaps and the reveal line; certificate line; equality of final results with and without handicaps (SC-1803); e2e across finalisation.
5. **Story 4 (P2), explaining it**: Help, Options page section, README, OPERATIONS, ARCHITECTURE, ADR-0028, api-v1 change log, traceability.

## Complexity Tracking

None.
