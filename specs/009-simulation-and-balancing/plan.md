# Implementation Plan: Simulation and Balancing

**Branch**: `009-simulation-and-balancing` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/009-simulation-and-balancing/spec.md`

## Summary

A pure simulation module inside the engine package (`packages/game-engine/src/simulation/`) plus a
thin Node CLI `scripts/simulate.ts` (`npm run simulate`). Inputs (club CSV string, ADIF via
`packages/adif-parser`, or the seeded synthetic generator) are normalised with `packages/shared` and
grouped into player-months. For each allowance the engine's QSO selection produces a fleet-independent
*shot sequence* per player-month; for each configuration and month, N placements are generated with
the engine's deterministic `generateFleet()` and scored by a fast scorer whose equality with the engine's
`computePlayerResult()`/`rankPlayers()` is enforced by a parity test (SC-904). Results are accumulated
with integer counters and rendered to JSON/CSV/Markdown with fixed formatting so output bytes are
reproducible. Players are pseudonymised before any rendering. All file I/O, path guards and the
aggregate export live in the CLI.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict); Node ≥ 22; CLI run with `tsx`

**Primary Dependencies**: workspace `packages/game-engine` (Maidenhead, region/mask, PRNG xoshiro128**/cyrb128, `generateFleet`, `selectConsumed`, `computePlayerResult`, `rankPlayers`), `packages/adif-parser`, `packages/shared` (normalisation, `fingerprint`); Node built-ins in the CLI only (`node:fs`, `node:crypto` for SHA-256 input digests and run id, `node:util` parseArgs); the simulation module itself uses only engine primitives (cyrb128 hashing, xoshiro128** PRNG). No new dependencies (ADR-0009).

**Storage**: Files only — inputs in gitignored `data/private/` or committed `tests/fixtures/synthetic/`; outputs in gitignored `simulation-output/<runId>/`; optional pseudonym map in `data/private/simulation/`.

**Testing**: Vitest 4.1 — unit tests in `packages/game-engine/test/simulation/` (CSV parsing, synthetic generator determinism and statistics, seeds, shot sequences, fast-scorer parity vs engine, metrics/percentiles, pseudonymisation, rendering); CLI tests in `tests/unit/scripts/simulate/` (path guards, export guard, byte-identical double run, CSV≡ADIF equivalence); CI runs the reproducibility test on Linux comparing digests with a committed golden digest file (the Windows CI job was removed by ADR-0019; `npm run ci:local` covers Windows/macOS locally).

**Target Platform**: Organiser/developer workstation; CI runners.

**Project Type**: Library module + CLI.

**Performance Goals**: FR-927/SC-903 — default grid (32 configurations incl. 2 regions) × 1000 placements × 300 player-months ≤ 10 min single-threaded.

**Constraints**: Engine purity (Constitution III): simulation module has no `fs`, clock or ambient randomness; determinism: no `Math.random`, no `Date.now`, stable iteration order (sorted keys), integer accumulators, fixed decimal formatting (`toFixed(4)`), LF line endings, no absolute paths in outputs. Privacy (C-10): no callsigns in outputs.

**Scale/Scope**: up to ~1 M input rows, ≤ 500 players, ≤ 36 months, ≤ 100,000 placements.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | Runs entirely in local Node; no Cloudflare usage | PASS |
| II. Portable | No IDs or club data committed; outputs/inputs in gitignored folders; path guards (FR-904, FR-919) | PASS |
| III. Deterministic, server-authoritative engine | Simulation reuses engine rules; module pure (no fs/clock/random); seeded PRNG; parity test against engine (SC-904); byte-identical outputs (FR-920) | PASS |
| IV. Versioned rules | Simulator never changes defaults; recommendation adopted via new rules version + ADR-0006 (FR-926) | PASS |
| V. Hidden information | Simulated fleets are synthetic and unrelated to live games; the simulator never reads D1 or live fleet seeds | PASS |
| VI. Privacy minimisation | Pseudonymisation, no callsigns in outputs, export guard with small-count suppression, map only in `data/private/` (FR-918, FR-922) | PASS |
| VII. Test-first | Parity, determinism and statistics tests precede implementation in tasks.md | PASS |
| VIII. Accessibility | Markdown/CSV outputs; coverage maps rendered as text tables with values (not colour-only) | PASS |
| Eng. constraints | TypeScript strict; no new runtime deps | PASS |

Post-design re-check: PASS.

## Project Structure

### Documentation (this feature)

```text
specs/009-simulation-and-balancing/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── simulate-cli.md
│   └── output-schemas.md
├── checklists/
│   ├── requirements.md
│   └── simulation.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/game-engine/src/simulation/
├── index.ts                 # public API: runSimulation(), generateSynthetic(), parseClubCsv(), presets
├── types.ts                 # SimRecord, PlayerMonth, Configuration, RunParams, RunResult
├── csv-input.ts             # parseClubCsv(text) → {records, rejects}
├── player-months.ts         # normalise + group + fingerprint dedupe (uses packages/shared)
├── presets.ts               # fleet presets, region ids, default grid
├── grid.ts                  # cartesian product, feasibility check per (fleet, mask)
├── seeds.ts                 # deriveSeed(master, configKey, month, index)
├── shot-sequence.ts         # per allowance: engine selection → ordered distinct shots (+ QSO index, time)
├── fast-score.ts            # occupancy lookup scoring + qsosToFinalScore/lastScoringAt
├── accumulate.ts            # integer counters, histograms, deterministic percentiles (nearest-rank)
├── availability.ts          # legal placements per length, occupancy probability
├── coverage.ts              # per-cell coverage, on/out-of-board, missing locator fractions
├── activity.ts              # activity evidence per region
├── pseudonymise.ts          # P01… ordering (volume desc, keyed-hash tie-break)
├── synthetic.ts             # seeded generator (stations, months, QSOs)
├── synthetic-weights.ts     # coarse populous-land weights per 4-char square (synthetic table)
└── render.ts                # JSON (sorted keys), CSV, Markdown, aggregate report text
packages/game-engine/test/simulation/   # *.test.ts
scripts/
├── simulate.ts              # CLI (parseArgs, guards, I/O, digests, runId, export, progress)
└── lib/simulate-io.ts       # file/dir reading, ADIF adapter (packages/adif-parser), git-ignore + repo path guards, synthetic writers (CSV/ADIF/demo SQL)
config/regions/central-europe-east-v1.json
config/masks/central-europe-east-v1.json   # via npm run mask:generate (002)
tests/
├── fixtures/synthetic/
│   ├── fixtures.json        # seed + parameters per fixture (regeneration recipe)
│   ├── club-export-small.csv
│   ├── club-export-small.adi
│   ├── demo.sql             # used by npm run dev -- --seed-demo (008)
│   └── golden-digests.json  # expected output digests for the reproducibility test
└── unit/scripts/simulate/   # CLI tests
docs/SIMULATION_REPORT.md
```

**Structure Decision**: Pure computation lives in the engine package so the simulator cannot drift
from game rules; anything touching the file system, digests or privacy guards is in `scripts/`.
`npm run mask:generate` (script owned by 002) already has `--activity <csv>`; its reader
`scripts/lib/activity.ts` is extended to also accept `activity-evidence-<regionId>.json`.

## Complexity Tracking

No constitution violations. Note: the fast scorer duplicates scoring logic for speed; the
duplication is contained by the mandatory parity test (T015) and documented in research R3.
