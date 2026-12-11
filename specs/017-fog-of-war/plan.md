# Implementation Plan: Fog and thick fog

**Branch**: `017-fog-of-war` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/017-fog-of-war/spec.md`

## Summary

A new optional rule, `fog: 'fog' | 'thick'`, frozen with the month. While the month is not finalised, the Worker sends fogged views. In **fog**, the eligibility mask and the rules hash are withheld and every board square is sent as not blocked, so the board, square details and the live heatmap cannot give the mask away. **Thick fog** also sends every hit-dependent value as nothing: squares are only "fired", hit-dependent counters are `null`, and the leaderboard lists callsigns and shots fired with no scores or ranks. Scoring is untouched: results are computed and stored as today, and only what leaves the server changes.

In the browser, a fogged board never loads its map. Drifting CSS mist (denser for thick fog) covers the squares under the cell symbols, with readable labels and a text status line. When the month is finalised, the fog lifts once per browser before the board's existing replay. Secrecy comes from not sending the data. The fog's look only shows that it is missing.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022, CSS with custom properties

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1 (Wrangler 4); workspace packages `@war-machines/shared`, `@war-machines/game-engine`. No new dependency and no new asset

**Storage**: none new. `fog` lives in the existing `rules_json` snapshot; thick fog's "shots fired" is the existing `game_results.on_board_contacts` (research R6). No migration. Browser: one `localStorage` key per month for the clearing animation

**Testing**: Vitest 4.1 projects (`game-engine`, `shared`, `web` with jsdom, `worker` with the Workers pool); Playwright 1.65 with `@axe-core/playwright`

**Target Platform**: Latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile; Cloudflare Workers Free plan

**Project Type**: Web application in the monorepo (`apps/web`, `apps/worker`, `packages/*`, `scripts/`)

**Performance Goals**: no added D1 query on any route; fogging is a linear pass over at most 676 cells and the player's outcomes, well under 1 ms CPU; fog animation uses `transform` and `opacity` only (compositor, no layout or paint per frame), smooth on a mid-range phone

**Constraints**: Constitution V, so nothing fogged appears in any response, bundle request or log (research R1, R9); CSP unchanged (`style-src 'self'`, so the fog is in `styles.css` with no inline styles); WCAG 2.2 AA over both fog densities; reduced motion; 360 px width; months without fog byte-identical to today (SC-1704)

**Scale/Scope**: 1 rules field; 7 routes filtered (`/games/current`, `/games/:id`, `/games/:id/rules`, `/me/games/:id`, `/games/:id/leaderboard`, `/me/games/:id/rebuild`, `/me/export`); 1 new cell state; pages touched: board, score panel, upload result, leaderboard, rules, help, options

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | No new service, no new query, no migration. Fogging is a small in-memory pass on data the routes already load. Shots fired come from a stored column, not a replay | PASS |
| II | Portable, Club-Owned | A rules option set by the existing `game prepare` flags or `game.defaultRules`; nothing club-specific in source | PASS |
| III | Server-Authoritative, Deterministic | Results computed exactly as today. Fogging happens after scoring and is pure (`packages/game-engine/src/fog.ts`); the engine still has no clock: the Worker decides when the fog is in force | PASS |
| IV | Immutable Completed Games | `fog` is frozen in the snapshot and covered by the rules hash. `RULES_VERSION` 1.6.0 records the new field; `ENGINE_VERSION` unchanged because no result changes. ADR-0027 records it | PASS |
| V | Hidden Information Stays Hidden | Extends it: the mask, the map and (thick) every hit become hidden information while fogged. The map chunk is never requested by a fogged board. `fog.test.ts` asserts every route for three viewers, and byte-identical thick-fog output for two different fleets (research R9) | PASS |
| VI | Security and Privacy | No new data stored. The data export holds back only derived results of thick-fog months while fogged, never the player's own contacts; the note says so | PASS |
| VII | Test-First | Engine property tests, the Worker leak test and web rendering tests are written first for each story | PASS |
| VIII | Accessible, Responsive | Every fogged fact is stated in text; the new "fired" state has its own symbol and name; fog layers are `aria-hidden` and take no pointer events; contrast tested over both densities; reduced motion gives a still veil; axe on fogged boards. The map is a bundled vector, and fog just does not load it | PASS |
| - | Engineering constraints | TypeScript strict; types in `packages/shared` with the api-v1 change log; no dependency; ADR-0027 | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/017-fog-of-war/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R11
├── data-model.md        # Phase 1: rules field, fog state, API types, engine functions
├── quickstart.md        # Phase 1: how to see and test fog
├── contracts/
│   ├── api-changes.md   # Delta to the 006 api-v1 contract
│   └── ui-fog.md        # Board, panel, leaderboard, clearing, help and options
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
packages/shared/src/
└── api.ts                                # GameRules.fog, PublicGameRules, GameDetail.fog, CellState 'fired',
                                          # nullable counters and leaderboard fields, shotsFired, fogged

packages/game-engine/src/
├── rules.ts                              # validate `fog`
├── version.ts                            # RULES_VERSION 1.6.0
├── fog.ts (+ fog.test.ts)                # new, pure: unmaskBoard, thickFogBoard, thickFogCounters
└── index.ts                              # exports

apps/worker/src/
├── services/games.ts                     # fogMode; publicRules nulls the mask; toDetail: rulesHash null, `fog`
├── services/fog.ts                       # new: fogged PlayerGameState and leaderboard entries
├── routes/me.ts                          # /me/games/:id, rebuild, export through services/fog.ts
└── routes/games.ts                       # leaderboard: shotsFired, fogged, thick-fog entries
apps/worker/test/
└── fog.test.ts                           # new: every route, three viewers, both strengths, two fleets

scripts/
└── admin.ts                              # --fog [thick] on prepare and replace; inspect and summary lines

apps/web/src/
├── components/Board.tsx                  # mask null; no map or map toggle while fogged; fog layers; 'fired';
│                                         # no Deployment row; legend; status line; clearing lift
├── components/Rules.tsx                  # Fog row
├── lib/moments.ts                        # no moments while thick fog is in force
├── lib/seen-board.ts                     # 'fired' in the replay; fogCleared key
├── features/upload/importer.ts, UploadFlow.tsx   # thick-fog upload line
├── pages/Game.tsx                        # score panel and fleet list in thick fog; leaderboard columns
├── pages/Help.tsx                        # Fog section
├── pages/Options.tsx                     # row, OPTION_FOR_RULE, combinations, scenario
├── styles.css                            # fog tokens, layers, fog-drift, fog-lift, reduced motion, 'fired' symbol
├── contrast.test.ts                      # fog token pairs
└── web.test.tsx                          # fogged and thick-fogged rendering

tests/e2e/
└── fog.spec.ts                           # new: both strengths, no geo request, clearing, reduced motion, axe

docs/
├── decisions/0027-fog.md                 # new ADR
├── OPERATIONS.md                         # --fog, defaultRules, what players see
├── ARCHITECTURE.md                       # rules table, fogged views
└── TRACEABILITY.md                       # FR-17xx to tests
specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md   # change log
README.md                                 # "Optional rules" list
```

**Structure Decision**: use the existing monorepo layout, and follow hidden fleet (ADR-0021): the "is it secret now?" test sits beside `fleetSecret` in `services/games.ts`. Board fogging is pure and sits beside `playerBoard` in the engine, so it can be property-tested against the fleet. Per-route filtering is one Worker service, so the routes stay thin and the leak test has one thing to cover.

## Delivery order

Each step can ship on its own; later steps build on earlier ones.

1. **Foundation**: `fog` in rules and validation, `RULES_VERSION`, shared types, `fogMode`, public rules with `mask: null` and the withheld hash, `--fog` on the CLI. Tests first, including the leak test's fog half.
2. **Story 1 (P1), fog**: `blocked` cleared on fogged boards; web: no map or toggle, fog layers, status line, no Deployment row or blocked legend; heatmap check.
3. **Story 2 (P1), thick fog**: engine `thickFogBoard` and `thickFogCounters` with property tests; Worker filtering of `/me/games`, leaderboard, rebuild and export; the leak test's thick half; web: "fired" cells, score panel, fleet list, moments, upload line, leaderboard columns.
4. **Story 3 (P1), clearing**: lift animation, once per browser, replay hand-off, reduced motion; e2e across finalisation.
5. **Story 4 (P2), explaining it**: Rules row, Help section, Options page (row, combinations, scenario), README, OPERATIONS, ARCHITECTURE, ADR-0027, api-v1 change log, traceability.

## Complexity Tracking

None.
