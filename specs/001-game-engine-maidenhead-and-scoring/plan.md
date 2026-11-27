# Implementation Plan: Game Engine — Maidenhead Mapping, QSO Eligibility and Scoring

**Branch**: `001-game-engine-maidenhead-and-scoring` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-game-engine-maidenhead-and-scoring/spec.md`

## Summary

A pure, synchronous TypeScript engine (`packages/game-engine`) plus shared normalisers
(`packages/shared`) that: validate regions and Maidenhead locators and map them to board squares;
normalise raw ADIF-derived contacts (callsign/base callsign, UTC time, FT8 mode, band, station
identity, fingerprint); select the earliest `qsoAllowance` eligible FT8 contacts in a stable total
order; score shots/hits/destructions with counters and achievements; rank players; validate and
fingerprint rule snapshots; and replay games byte-identically. The same code runs in the browser
(preview), the Worker (authoritative recompute) and Node tooling (rebuild, simulation), per
`docs/ARCHITECTURE.md` §3 and ADR-0005.

## Technical Context

**Language/Version**: TypeScript 5.9, `strict: true`, `noUncheckedIndexedAccess: true`, ES2022 target, ESM

**Primary Dependencies**: none at runtime (ADR-0009). SHA-256 implemented in `packages/shared/src/sha256.ts` (synchronous, pure) and cross-checked against Web Crypto in tests.

**Storage**: N/A (pure library). Its outputs map 1:1 onto the `game_results` projection (ARCHITECTURE §5) written by `003-adif-parsing-and-chronological-imports` and `006-leaderboards-history-and-game-lifecycle`.

**Testing**: Vitest 4.1 (`npm test -w packages/game-engine`, `npm test -w packages/shared`); golden fixtures; seeded permutation property tests (test-local PRNG, no extra dependency); a purity test that fails on forbidden imports/globals.

**Target Platform**: Any ES2022 runtime: browsers (React 19 + Vite 8 app), Cloudflare Workers (Wrangler 4, `@cloudflare/vitest-pool-workers` used by integration suites in other features), Node 22 (`tsx` scripts).

**Project Type**: Library (workspace packages exporting TS source, `"main": "src/index.ts"`, no build step).

**Performance Goals**: ≤ 5 ms median to compute one player's result from 5,000 contacts (SC-104), measured by `perf.test.ts` on the GitHub-hosted `ubuntu-latest` runner as the reference "typical laptop"; ranking 250 players ≤ 2 ms.

**Constraints**: No clock, network, randomness or platform APIs (FR-131, Constitution III); deterministic canonical JSON output; Worker budget 10 ms CPU/invocation.

**Scale/Scope**: ≤ 250 players × ≤ 5,000 stored contacts per player per month; 10×10 default board, regions up to 26×26.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | Engine is light enough for per-batch recompute within 10 ms CPU (SC-104); heavy replays run locally | PASS |
| II. Portable Deployments | No config, IDs or secrets in engine; defaults live in `config/` and rules snapshots | PASS |
| III. Server-Authoritative, Deterministic | Pure functions; injected inputs only (FR-131/132); stable total order (FR-116); byte-identical canonical output (FR-126); purity test | PASS |
| IV. Immutable Games, Versioned Rules | `validateRules`, `rulesHash`, `ENGINE_VERSION`, unsupported-version error, golden fixtures (FR-127–130); ADR-0006 | PASS |
| V. Hidden Information | Engine never serialises fleet into player results except hit squares and destroyed machines (FR-121); no logging | PASS |
| VI. Security & Privacy | Only minimal contact fields modelled; no personal data beyond callsigns | PASS |
| VII. Test-First Engine | tasks.md orders failing tests before every implementation task; all-100-cell and boundary suites | PASS |
| VIII. Accessible Experience | N/A to library; provides square labels/bounds used by accessible board (`005-game-board-and-member-experience`) | N/A |

No violations; Complexity Tracking empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-game-engine-maidenhead-and-scoring/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── engine-api.md
├── checklists/
│   ├── requirements.md
│   └── engine.md
├── tasks.md
└── analysis.md
```

### Source Code (repository root)

```text
packages/shared/
├── package.json                 # "name": "@wm/shared", "main": "src/index.ts"
├── src/
│   ├── index.ts
│   ├── types.ts                 # RawQso, NormalisedQso, StationSource, Fleet, Machine*
│   ├── callsign.ts              # normaliseCallsign, isValidCallsign, baseCallsign
│   ├── time.ts                  # parseQsoDateTime (YYYYMMDD + HHMM[SS] → ISO UTC)
│   ├── mode.ts                  # normaliseMode (FT8 rule C-6)
│   ├── band.ts                  # SUPPORTED_BANDS, normaliseBand, bandFromFreq
│   ├── station.ts               # resolveStation, stationMatches
│   ├── fingerprint.ts           # qsoFingerprint, preferLocator, mergeDuplicate
│   ├── qso.ts                   # normaliseQso → { ok, qso } | { ok:false, reason }
│   ├── canonical-json.ts        # canonicalJson (sorted keys)
│   └── sha256.ts                # sha256Hex (pure, sync)
└── test/                        # *.test.ts mirrors src/

packages/game-engine/
├── package.json                 # "name": "@wm/game-engine", "main": "src/index.ts"
├── src/
│   ├── index.ts
│   ├── errors.ts                # EngineError, ValidationIssue, Validation
│   ├── version.ts               # ENGINE_VERSION = "1.0.0", SUPPORTED_ENGINE_MAJOR = [1]
│   ├── region.ts                # validateRegion, DEFAULT_REGION, cellLabel, parseCellLabel, cellBounds
│   ├── maidenhead.ts            # isValidLocator, locatorToCell, cellToLocator
│   ├── mask.ts                  # EligibilityMask, validateMask, isDeployable
│   ├── eligibility.ts           # evaluateEligibility(qso, game, identity)
│   ├── selection.ts             # dedupe, compareQsos, selectConsumed
│   ├── scoring.ts               # scorePlayer (classification, hits, destroys, counters)
│   ├── achievements.ts          # deriveAchievements
│   ├── ranking.ts               # rankPlayers
│   ├── rules.ts                 # validateRules, rulesHash, DEFAULT_RULES
│   └── replay.ts                # computePlayerResult, replayGame, serialiseResults
└── test/
    ├── maidenhead.test.ts  region.test.ts  mask.test.ts
    ├── eligibility.test.ts selection.test.ts scoring.test.ts achievements.test.ts
    ├── ranking.test.ts rules.test.ts replay.test.ts determinism.test.ts purity.test.ts perf.test.ts
    ├── helpers/shuffle.ts       # test-only seeded shuffle (mulberry32)
    ├── fixtures/                # synthetic contact sets (no real callsigns of members)
    └── golden/                  # *.json golden games {rules, fleet, qsos, players, expected}
config/rules/default.json        # DEFAULT_RULES preset mirrored from rules.ts (checked by test)
```

**Structure Decision**: Two workspace libraries. `packages/shared` holds normalisation used by
the browser parser (`003-…`), the Worker and the engine; `packages/game-engine` holds game
semantics. Fleet placement/PRNG files (`prng.ts`, `fleet*.ts`) are added by
`002-fleet-generation-and-deployment-eligibility`. `mask.ts` (type + validation) lives here because
`validateRules` needs it; mask generation is in feature 002.

## Phase 0 / Phase 1 outputs

- [research.md](research.md) — decisions R1–R10.
- [data-model.md](data-model.md) — types and mapping to `game_results`.
- [contracts/engine-api.md](contracts/engine-api.md) — public TypeScript surface.
- [quickstart.md](quickstart.md) — how to run and verify.

## Complexity Tracking

None.
