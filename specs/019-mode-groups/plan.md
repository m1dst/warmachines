# Implementation Plan: Mode groups

**Branch**: `019-mode-groups` | **Date**: 2026-12-14 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/019-mode-groups/spec.md`

## Summary

Organisers can make a month count the Phone or Digital group (and CW, which stays a mode), alone, together or with named modes. A group is expanded into its member modes **when the rules are written**, using radio-kit's grouping: `rules.modes` keeps its meaning (the exact modes that count) and holds the expanded list, and a new `rules.modeChoice` keeps what the organiser chose, for wording. Because every check already goes through `isModeAllowed(rules.modes)` (engine, Worker upload, browser preview, `game load`, live spots), none of them changes, the engine is untouched, and membership is frozen in each month's rules snapshot and hash (FR-1905). The visible work is the admin syntax, validation, and the wording on every page that describes modes. It needs one small kit release, v0.10.0, to export each group's members.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1 (Wrangler 4); `@sdarc/radio-kit` v0.10.0 (new export `modeGroupMembers`, research R2); workspace packages `@war-machines/shared`, `@war-machines/game-engine`. No new dependency

**Storage**: no migration. `games.rules_json` and the `game.defaultRules` setting gain the optional `modeChoice`; `modes` lists may hold up to 200 entries (research R5)

**Testing**: Vitest 4.1 projects (`shared`, `scripts`, `web` with jsdom, `worker` with the Workers pool); Playwright 1.65 with `@axe-core/playwright`

**Target Platform**: Latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile; Cloudflare Workers Free plan

**Project Type**: Web application in the monorepo (`apps/web`, `apps/worker`, `packages/*`, `scripts/`)

**Performance Goals**: no added D1 query anywhere. The Worker's upload check is still `Array.includes` over at most 200 short strings per contact, well inside 10 ms CPU for a 500-record batch. Rules JSON grows by about 1 KB for a Digital month

**Constraints**: months without groups byte-identical (FR-1904, SC-1903); membership frozen per month (FR-1905); preview and server must agree (FR-1906); normal dashes only

**Scale/Scope**: 1 new shared module (`mode-groups.ts`); `validateRules`; `RULES_VERSION` 1.7.0; admin: `parseModesArg`, `amendCountingRules`, `buildGameCreationSql`, `settings set game.defaultRules`; Worker `buildGameCreation`; 9 web places that describe modes (contract ui-wording); docs and ADR-0029

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | No new service, statement or query. Upload checks stay a short list lookup | PASS |
| II | Portable, Club-Owned | Set per installation with the existing admin options; nothing club-specific in source | PASS |
| III | Server-Authoritative, Deterministic | The engine does not change and never calls the kit's grouping; results depend only on the snapshot's `modes`. Expansion is sorted, so one choice gives one hash | PASS |
| IV | Immutable Completed Games, Versioned Rules | Members frozen in each month's snapshot and hash; changing modes mid-month stays the audited ADR-0014 path; `RULES_VERSION` 1.7.0 and ADR-0029 for the new field | PASS |
| V | Hidden Information Stays Hidden | Nothing about the fleet involved | PASS |
| VI | Security and Privacy | No personal data. Inputs bounded: `modeChoice` up to 32 entries, `modes` up to 200, both validated | PASS |
| VII | Test-First | Expansion, validation and wording tests first; a preview/server agreement test over every kit mode; a replay test with a changed grouping (SC-1904) | PASS |
| VIII | Accessible, Responsive | Text only; the rules note is plain text in the existing panel | PASS |
| - | Engineering constraints | Shared types and api-v1 change log; kit change through a kit release (no copied lists, so `check:no-duplicates` stays clean) | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/019-mode-groups/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R11
├── data-model.md        # Phase 1: modeChoice, validation, audit, life of a month
├── quickstart.md        # Phase 1: how to see and test groups
├── contracts/
│   ├── admin-cli.md     # --modes / set-modes / defaultRules syntax, refusals, output
│   ├── api-changes.md   # Delta to the api-v1 contract (after 018)
│   └── ui-wording.md    # Wording on every page, options page
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
radio-kit (separate repo, release v0.10.0)
└── src/ham/mode-group.ts                 # export modeGroupMembers(group)

package.json, package-lock.json           # pin @sdarc/radio-kit v0.10.0

packages/shared/src/
├── mode-groups.ts                        # new: parseModeChoice, expandModeChoice, modesLabel, groupCoverage
├── qso.ts                                # describeModes reads modeChoice
└── api.ts                                # GameRules.modeChoice; RulesChange docs

packages/game-engine/src/
├── rules.ts                              # validateRules: modes cap 200, modeChoice checks
└── version.ts                            # RULES_VERSION 1.7.0

apps/worker/src/services/games.ts         # buildGameCreation re-expands the template's modeChoice
apps/worker/test/                         # imports: preview/server agreement; creation from a group template

scripts/admin.ts                          # parseModesArg -> parseModeChoice; prepare/replace/set-modes/settings
                                          # expand; audit from/to choice + fromModes/toModes; widening line
scripts/test/                             # CLI behaviour, refusals, audit

apps/web/src/
├── components/Rules.tsx                  # modesText via modesLabel; group note; history phrase
├── components/Board.tsx                  # (describeModes, no code change expected)
├── features/upload/UploadFlow.tsx        # modesText
├── pages/Welcome.tsx                     # group wording
├── pages/Help.tsx                        # (describeModes)
├── pages/Options.tsx                     # choices, combinations, example months, current
├── lib/certificate/layout.ts             # modesLabel for group months
├── lib/moments.ts                        # modesLabel for group months
└── web.test.tsx                          # wording per page

docs/
├── decisions/0029-mode-groups.md         # new ADR
├── OPERATIONS.md                         # admin syntax
├── ARCHITECTURE.md                       # rules snapshot: modeChoice
└── TRACEABILITY.md                       # FR-19xx to tests
specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md   # change log
README.md                                 # "Optional rules": mode groups
```

**Structure Decision**: use the existing monorepo layout. All group logic lives in one shared module that the Worker, the admin tool and the web import, so creation, amendment and wording cannot disagree. Checking whether a contact counts is not touched.

## Delivery order

Each step can ship on its own; later steps build on earlier ones.

0. **Kit (owner step)**: radio-kit PR adding `modeGroupMembers`, released as v0.10.0; War Machines pins it (`npm install --allow-git=all`, as in PR #22). Fallback if refused: research R2.
1. **Foundation**: `mode-groups.ts` and its tests; `validateRules` and `RULES_VERSION`; `describeModes` reading `modeChoice`; old snapshots still validate and read the same.
2. **Story 1 (P1), phone month counts**: `game prepare --modes`, Worker and admin month creation from a group template; agreement test (preview, Worker, scoring) over every kit mode.
3. **Story 2 (P1), combining**: named modes with groups, covered-mode dropping, refusals.
4. **Story 3 (P1), wording**: every page in contract ui-wording; certificate and battle report; the history phrase.
5. **Story 4 (P2), organisers**: `game set-modes` and `settings set` with groups; audit fields; widening line.
6. **Docs**: Options page, Help, README, OPERATIONS, ARCHITECTURE, ADR-0029, api-v1 change log, traceability.

## Complexity Tracking

None.
