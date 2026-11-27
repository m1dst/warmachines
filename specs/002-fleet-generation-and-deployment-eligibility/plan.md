# Implementation Plan: Fleet Generation and Deployment Eligibility

**Branch**: `002-fleet-generation-and-deployment-eligibility` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-fleet-generation-and-deployment-eligibility/spec.md`

## Summary

Two parts. (1) **Offline mask tooling** (Node, `tsx`): `scripts/geo-build.ts` clips Natural Earth
1:10m land polygons to a region into committed GeoJSON; `scripts/mask-generate.ts` samples each
square on a 20×20 lattice, applies the ≥ 0.5 land rule, attaches activity evidence from a
(private or synthetic) CSV, applies reasoned overrides, verifies the default fleet fits, and writes
`config/masks/<id>.json` plus a Markdown + SVG review report; `--check` detects drift.
(2) **Pure engine placement** (`packages/game-engine`): xoshiro128** PRNG seeded by cyrb128 of
`seed|rulesHash|maskId`; longest-first, PRNG-shuffled canonical candidates with exhaustive
backtracking and forward checking; `FLEET_PLACEMENT_IMPOSSIBLE` diagnostics; fleet commitment
`sha256Hex(seed + canonicalJson(layout))`; regeneration guard; public view/reveal and
verification helpers. Seeds come from `crypto.getRandomValues` in `packages/shared/src/seed.ts`
(outside the pure engine). Matches `docs/ARCHITECTURE.md` §3.2, §3.6, §4 and ADR-0007, ADR-0005.

## Technical Context

**Language/Version**: TypeScript 5.9 strict, ESM; Node 22 for scripts (`tsx`)

**Primary Dependencies**: none at runtime. Scripts: no GIS library — point-in-polygon (even-odd, holes) implemented in `scripts/lib/geo.ts` (ADR-0009). Natural Earth data (public domain) committed as clipped GeoJSON.

**Storage**: Committed config files (`config/regions/*.json`, `config/masks/*.json`, `*.overrides.json`, `*.review.md`, `*.review.svg`, `config/geo/*.land.geojson`). D1 columns `games.fleet_seed`, `games.fleet_commitment`, `games.fleet_revealed`, table `machines` (ARCHITECTURE §5) are written by `006-leaderboards-history-and-game-lifecycle` using this feature's functions.

**Testing**: Vitest 4.1 (`npm test -w packages/game-engine`; `npx vitest run --project scripts` for tooling); Workers-runtime parity via `@cloudflare/vitest-pool-workers` (`npm run test:integration`); secrecy integration suite in `tests/integration/`.

**Target Platform**: Engine: browsers, Cloudflare Workers (Wrangler 4), Node 22. Tooling: organiser/maintainer workstation and CI.

**Project Type**: Library + CLI scripts.

**Performance Goals**: default fleet placement < 50 ms median (SC-204); crafted impossible cases < 1 s (SC-203); mask generation for 10×10 with 400 samples/square < 10 s.

**Constraints**: Engine purity (no clock/random/platform APIs); seed never logged; game creation in Worker must fit 10 ms CPU (placement ≪ 10 ms typical).

**Scale/Scope**: regions up to 26×26; fleets up to 10 machines; one layout per monthly game.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | Mask generation is offline; placement is cheap enough for the Worker's lifecycle handler | PASS |
| II. Portable Deployments | Masks/regions are committed generic defaults; no account data; seeds generated per installation at runtime | PASS |
| III. Deterministic Results | PRNG + canonical candidate order + seed input; parity test across runtimes (SC-202) | PASS |
| IV. Immutable Games | Mask/rules snapshotted per game; `canRegenerateFleet` guard (FR-217); mask versions immutable once referenced (FR-207) | PASS |
| V. Hidden Information | Seed/cells only in D1 secret columns; `publicFleetView` redaction; secrecy integration tests (FR-219, SC-207) | PASS |
| VI. Security & Privacy | Seeds from CSPRNG (FR-215); activity evidence from `data/private/` only, report has aggregate counts (C-10) | PASS |
| VII. Test-First | tasks.md: failing tests precede each implementation | PASS |
| VIII. Accessible Experience | Review report SVG uses patterns + text labels, not colour alone | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/002-fleet-generation-and-deployment-eligibility/
├── plan.md  research.md  data-model.md  quickstart.md  tasks.md  analysis.md
├── contracts/fleet-api.md
└── checklists/{requirements.md, fleet.md}
```

### Source Code (repository root)

```text
packages/shared/src/seed.ts               # generateSeed(): 128-bit hex via crypto.getRandomValues (not engine)
packages/game-engine/src/
├── prng.ts                               # cyrb128, xoshiro128ss, createPrng(seedString) {nextUint32,nextInt,shuffle}
├── fleet.ts                              # enumerateCandidates, generateFleet, FleetPlacementError
├── fleet-commitment.ts                   # canonicalLayout, fleetCommitment, verifyFleetCommitment
├── fleet-lifecycle.ts                    # canRegenerateFleet
└── fleet-public.ts                       # publicFleetView, assertNoFleetLeak (test helper export)
packages/game-engine/test/
├── prng.test.ts fleet.test.ts fleet-commitment.test.ts fleet-lifecycle.test.ts fleet-public.test.ts
└── fixtures/masks/                       # crafted impossible / tight / corridor masks
scripts/
├── geo-build.ts                          # npm run geo:build
├── mask-generate.ts                      # npm run mask:generate [-- --check]
├── lib/geo.ts                            # GeoJSON reading, ring point-in-polygon, landFraction(cell, 20)
├── lib/activity.ts                       # pipe-delimited CSV → distinct stations per square (FT8 only)
├── lib/mask-report.ts                    # review .md table + .svg map
└── test/{geo,activity,mask-generate,mask-report}.test.ts
config/
├── regions/central-europe-v1.json
├── geo/central-europe-v1.land.geojson    # clipped Natural Earth 1:10m land (public domain)
└── masks/
    ├── central-europe-v1.json            # EligibilityMask v1
    ├── central-europe-v1.overrides.json
    ├── central-europe-v1.review.md
    └── central-europe-v1.review.svg
tests/fixtures/activity/synthetic-activity.csv
tests/integration/
├── engine-parity.test.ts                 # (shared with feature 001) adds fleet parity for 1,000 seeds
└── fleet-secrecy.test.ts                 # all public/player endpoints & assets pre-reveal
```

**Structure Decision**: Placement/commitment are engine modules (shared by Worker, admin tooling
and simulator); mask generation is maintainer tooling under `scripts/` because it needs file I/O
and is never run in the Worker. Region/mask types and validation come from feature 001
(`region.ts`, `mask.ts`).

## Complexity Tracking

None.
