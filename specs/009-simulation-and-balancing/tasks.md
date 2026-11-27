---

description: "Task list for 009-simulation-and-balancing"
---

# Tasks: Simulation and Balancing

**Input**: Design documents from `/specs/009-simulation-and-balancing/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: REQUESTED. Test tasks precede implementation and must fail first (Constitution VII).

**Organization**: Grouped by user story (US1–US6 from spec.md).

## Format: `[ID] [P?] [Story] Description`

## Cross-feature prerequisites

- 001-game-engine-maidenhead-and-scoring: `selectConsumed`, `computePlayerResult`, `rankPlayers`, Maidenhead/region mapping, PRNG.
- 002-fleet-generation-and-deployment-eligibility: `generateFleet`, mask loading, `scripts/mask-generate.ts` (`npm run mask:generate`), `config/masks/central-europe-v1.json`.
- 003-adif-parsing-and-chronological-imports: `packages/adif-parser`; `packages/shared` normalisation and `fingerprint`.
- 004-player-identity-credentials-and-sessions: `apps/worker/src/auth/accessKey.ts`/`verifier.ts` and the D1 schema (for `demo.sql`).
- 008-cloudflare-bootstrap-and-github-cicd: `.github/workflows/ci.yml` `scripts-windows` job (cross-OS reproducibility).

---

## Phase 1: Setup

- [ ] T001 Add `"simulate": "tsx scripts/simulate.ts"` to package.json and export the simulation module from packages/game-engine/src/index.ts (`export * as simulation from './simulation/index'`)
- [ ] T002 [P] Define `SimRecord`, `PlayerMonth`, `RunParams`, `SyntheticParams`, `Configuration`, `RunResult` per data-model §1–§3 in packages/game-engine/src/simulation/types.ts
- [ ] T003 [P] Create region file config/regions/central-europe-east-v1.json (`west: 6, north: 53, cols: 10, rows: 10`)
- [ ] T004 [P] Hand-author a tiny synthetic CSV fixture (2 players `Q0AAA`/`Q0AAB`, 1 month, ~30 rows incl. FT4, missing/invalid/6-char locators, off-board, duplicate fingerprint, malformed rows) with expected results documented in tests/fixtures/synthetic/hand-small.csv and tests/fixtures/synthetic/hand-small.expected.json

---

## Phase 2: Foundational (Blocking Prerequisites)

### Tests (write first)

- [ ] T005 [P] Unit tests for `parseClubCsv` (header lookup, extra columns, `FIELD_COUNT`, `BAD_DATE`, `NO_TIMEZONE`, `BAD_BAND`, `BAD_STATION`, `BAD_WORKED`, `INVALID_LOCATOR` counted not rejected, rejects carry no values, `CSV_MISSING_COLUMN`) in packages/game-engine/test/simulation/csv-input.test.ts
- [ ] T006 [P] Unit tests for player-month building (UTC month boundaries, FT8/MFSK+FT8 eligible, FT4 not, fingerprint dedupe counted, stable sort key `(qso_at, worked, band, fingerprint)`) in packages/game-engine/test/simulation/player-months.test.ts
- [ ] T007 [P] Unit tests for `deriveSeed` and placement-rules construction (known vectors; seed and `generateFleet` layout identical for all allowances because placement rules fix `qsoAllowance` to the grid maximum; differs by fleet/region/mask/noTouch/month/index) in packages/game-engine/test/simulation/seeds.test.ts
- [ ] T008 [P] Unit tests for accumulators (integer histograms, nearest-rank p10/p50/p90, rate rounding to 4 decimals, sorted-key JSON serialiser, CSV LF) in packages/game-engine/test/simulation/accumulate.test.ts
- [ ] T009 [P] Unit tests for pseudonymisation (volume-descending order, `cyrb128(seed|callsign)` tie-break, labels `P01`…, width grows past 99, result contains no callsigns) in packages/game-engine/test/simulation/pseudonymise.test.ts

### Implementation

- [ ] T010 [P] Implement `parseClubCsv` in packages/game-engine/src/simulation/csv-input.ts
- [ ] T011 [P] Implement player-month building with `packages/shared` normalisation in packages/game-engine/src/simulation/player-months.ts
- [ ] T012 [P] Implement `deriveSeed` (cyrb128 of `master|fleetId|regionId|maskId|noTouch|month|index`) in packages/game-engine/src/simulation/seeds.ts
- [ ] T013 [P] Implement accumulators and deterministic serialisers in packages/game-engine/src/simulation/accumulate.ts
- [ ] T014 [P] Implement pseudonymisation in packages/game-engine/src/simulation/pseudonymise.ts

**Checkpoint**: inputs normalise to player-months deterministically.

---

## Phase 3: User Story 1 - Evaluate configurations against club history (Priority: P1) 🎯 MVP

**Independent Test**: quickstart Scenario A (with `hand-small.csv` until US3 fixtures exist).

### Tests for User Story 1 ⚠️

- [ ] T015 [P] [US1] Parity test: 500 random (player-month, placement) samples per fleet preset — fast scorer vs engine `computePlayerResult` deep-equal (score, hits, destroyed, uniqueShots, consumed, counters, qsosToFinalScore, lastScoringAt) and identical `rankPlayers` ranks (SC-904) in packages/game-engine/test/simulation/fast-score.parity.test.ts
- [ ] T016 [P] [US1] Unit tests for shot sequences (consumption order, `duplicate_square`, `out_of_board`, `missing_locator`, region-dependent mapping, allowance truncation) in packages/game-engine/test/simulation/shot-sequence.test.ts
- [ ] T017 [P] [US1] Unit tests for presets and grid (4 presets with exact lengths, custom fleets, 32-configuration default grid, infeasible combination reported with `FLEET_PLACEMENT_IMPOSSIBLE`) in packages/game-engine/test/simulation/grid.test.ts
- [ ] T018 [P] [US1] Unit tests for availability (legal placement counts per length on a hand-checkable 3×3 mask; per-cell occupancy) and coverage (per allowance × region coverage, on/out-of-board/missing fractions) in packages/game-engine/test/simulation/availability-coverage.test.ts
- [ ] T019 [P] [US1] Metrics test on tests/fixtures/synthetic/hand-small.csv with fixed placements: fleetClearRate, anyClearRate, hits/destroyed/score histograms, shots per allowance, reachAllowanceRate, winShare with ties match hand-small.expected.json in packages/game-engine/test/simulation/run-small.test.ts
- [ ] T020 [P] [US1] CLI tests: invalid parameters → exit 2 before reading; input in repo outside `data/private/`/`tests/fixtures/synthetic/` → `INPUT_PATH_REFUSED`; non-ignored `--out-dir` → `OUTPUT_PATH_REFUSED`; all files of output-schemas §1–§9 present; rejects.csv has only `source,line,code` in tests/unit/scripts/simulate/cli.test.ts

### Implementation for User Story 1

- [ ] T021 [P] [US1] Implement presets (`classic-14` 2/2/3/3/4, `research-17` 2/3/3/4/5, `compact-10` 2/2/2/2/2, `light-12` 2/2/2/3/3) and grid/feasibility in packages/game-engine/src/simulation/presets.ts and packages/game-engine/src/simulation/grid.ts
- [ ] T022 [P] [US1] Implement shot sequences via engine selection in packages/game-engine/src/simulation/shot-sequence.ts
- [ ] T023 [P] [US1] Implement fast scorer (Uint8Array occupancy, remaining counters) and `exact` fallback to engine in packages/game-engine/src/simulation/fast-score.ts
- [ ] T024 [P] [US1] Implement availability in packages/game-engine/src/simulation/availability.ts
- [ ] T025 [P] [US1] Implement coverage in packages/game-engine/src/simulation/coverage.ts
- [ ] T026 [US1] Implement `runSimulation(records, params)` orchestration (player-months → sequences per allowance×region → placements per config/month via `generateFleet` → scoring → ranking → accumulation; mask fallback flag; progress callback) in packages/game-engine/src/simulation/index.ts (depends T021–T025)
- [ ] T027 [US1] Implement JSON/CSV/summary rendering per contracts/output-schemas.md §1–§9 in packages/game-engine/src/simulation/render.ts
- [ ] T028 [US1] Implement file reading and path guards (`path.relative` to repo root, allowed prefixes, `git check-ignore` for out-dir) in scripts/lib/simulate-io.ts
- [ ] T029 [US1] Implement CLI (parseArgs per contracts/simulate-cli.md, validation before I/O, CSV inputs, run, write outputs, stderr progress, `--json`) in scripts/simulate.ts

**Checkpoint**: organiser can compare configurations from a CSV export.

---

## Phase 4: User Story 2 - Reproducible and private by construction (Priority: P1)

**Independent Test**: double run digests identical; privacy scan clean.

### Tests for User Story 2 ⚠️

- [ ] T030 [P] [US2] Reproducibility test: two runs (in-process and subprocess) produce byte-identical files; digests equal tests/fixtures/synthetic/golden-digests.json; different seed changes placement metrics only in tests/unit/scripts/simulate/reproducibility.test.ts
- [ ] T031 [P] [US2] Privacy test: scan every output for all input callsigns (player and worked) → none; `run.json` has base names and digests only (no absolute paths, no timestamps); `--write-pseudonym-map` writes only to `data/private/simulation/` in tests/unit/scripts/simulate/privacy.test.ts

### Implementation for User Story 2

- [ ] T032 [US2] Implement input SHA-256 digests, deterministic `runId` (research R7) and `run.json` manifest in scripts/simulate.ts
- [ ] T033 [US2] Implement pseudonym-map writer restricted to `data/private/simulation/` in scripts/lib/simulate-io.ts
- [ ] T034 [US2] Generate and commit tests/fixtures/synthetic/golden-digests.json from the reproducibility fixture run (document regeneration command in tests/fixtures/synthetic/fixtures.json)
- [ ] T035 [US2] Add the simulate reproducibility test to the `scripts-windows` job in .github/workflows/ci.yml (coordinate with 008 T053)

---

## Phase 5: User Story 3 - Synthetic generator (Priority: P2)

**Independent Test**: quickstart Scenario C.

### Tests for User Story 3 ⚠️

- [ ] T036 [P] [US3] Unit tests: same seed ⇒ identical records; FT8 share and missing-locator share within ±2 pp on 25×12×300; mean contact distance strictly smaller for `decayKm` 500 than 3000; off-board contacts present; all worked callsigns match `^Q[0-9][A-Z]{3}$` in packages/game-engine/test/simulation/synthetic.test.ts
- [ ] T037 [P] [US3] Fixture regeneration test: each entry in tests/fixtures/synthetic/fixtures.json regenerates byte-identically (SC-907) in tests/unit/scripts/simulate/fixtures.test.ts

### Implementation for User Story 3

- [ ] T038 [P] [US3] Create coarse synthetic populous-land weight table in packages/game-engine/src/simulation/synthetic-weights.ts
- [ ] T039 [US3] Implement generator (research R9) in packages/game-engine/src/simulation/synthetic.ts
- [ ] T040 [US3] Implement writers for club CSV, ADIF and demo SQL (players `Q0AAA`…, verifiers via 004 `apps/worker/src/auth/verifier.ts`, QSO fingerprints via `packages/shared`) in scripts/lib/simulate-io.ts
- [ ] T041 [US3] Add `--synthetic*` and `--write-synthetic` options (path rule: `tests/fixtures/synthetic/`, `data/private/` or outside repo) in scripts/simulate.ts
- [ ] T042 [US3] Generate and commit tests/fixtures/synthetic/club-export-small.csv, tests/fixtures/synthetic/club-export-small.adi, tests/fixtures/synthetic/demo.sql and tests/fixtures/synthetic/fixtures.json (seeds and parameters per data-model §5)

---

## Phase 6: User Story 4 - ADIF input (Priority: P2)

**Independent Test**: quickstart Scenario B.

### Tests for User Story 4 ⚠️

- [ ] T043 [P] [US4] Tests: recursive directory read of `.adi`/`.adif`; station precedence `STATION_CALLSIGN` → `OPERATOR` → `--adif-player` → `NO_STATION`; CSV and ADIF fixtures give identical `results.json` metrics in tests/unit/scripts/simulate/adif-input.test.ts

### Implementation for User Story 4

- [ ] T044 [US4] Implement ADIF adapter using `packages/adif-parser` streaming API in scripts/lib/simulate-io.ts
- [ ] T045 [US4] Add `--input-adif` and `--adif-player` options in scripts/simulate.ts

---

## Phase 7: User Story 5 - Aggregate report and default-configuration finding (Priority: P2)

**Independent Test**: export from a synthetic run; guard tests pass; report reviewed.

### Tests for User Story 5 ⚠️

- [ ] T046 [P] [US5] Export tests: aggregate sections only (no `winShare`, no per-player rows), per-cell distinct-player counts < 3 rendered `<3`, injected callsign in a custom region name causes `EXPORT_CONTAINS_CALLSIGN` (exit 3) with nothing written in tests/unit/scripts/simulate/export.test.ts

### Implementation for User Story 5

- [ ] T047 [US5] Implement aggregate report rendering (output-schemas §10) in packages/game-engine/src/simulation/render.ts
- [ ] T048 [US5] Implement `--export-report` with whole-token, case-insensitive callsign scan before writing in scripts/simulate.ts
- [ ] T049 [US5] Run the default grid with ≥ 1000 placements on synthetic data (and, with club permission, on `data/private/` data) and write docs/SIMULATION_REPORT.md (sources, grid, comparison table, coverage/availability, recommendation with criterion, rationale, caveats, reproduction command, seed and input digests; no callsigns)
- [ ] T050 [US5] If the recommendation differs from the current default, open a change adding a new rules version in config/rules/default.json and an ADR amending docs/decisions/0006-game-rule-versioning.md (affects future games only); otherwise record "no change" with rationale in docs/SIMULATION_REPORT.md

---

## Phase 8: User Story 6 - Activity evidence for the eligibility mask (Priority: P3)

**Independent Test**: quickstart Scenario E.

### Tests for User Story 6 ⚠️

- [ ] T051 [P] [US6] Unit tests: one entry per cell per region, `activityStations` equals 002's CSV-derived count for the same synthetic CSV, `distinctWorkedStations`/`contacts` correct on hand-small fixture, no callsigns, `formatVersion: 1` in packages/game-engine/test/simulation/activity.test.ts
- [ ] T052 [P] [US6] Test that 002's activity reader accepts the `.json` evidence, yields the same `activityStations` as the equivalent CSV, records it in review notes and leaves eligibility of a sea-majority cell unchanged in scripts/test/activity-json.test.ts

### Implementation for User Story 6

- [ ] T053 [US6] Implement activity evidence in packages/game-engine/src/simulation/activity.ts and write `activity-evidence-<regionId>.json` from scripts/simulate.ts
- [ ] T054 [US6] Extend 002's activity reader to accept `activity-evidence-<regionId>.json` (by extension, region id check) in scripts/lib/activity.ts (coordinate with 002 T020)
- [ ] T055 [US6] Build config/geo/central-europe-east-v1.land.geojson with `npm run geo:build` and generate config/masks/central-europe-east-v1.json with `npm run mask:generate -- --region config/regions/central-europe-east-v1.json … --activity <synthetic run evidence>` (002 CLI), then review overrides

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T056 [P] Opt-in performance test (`WM_PERF=1`): default grid, 25 players × 12 months synthetic, 1000 placements ≤ 10 min (SC-903) in tests/unit/scripts/simulate/perf.test.ts
- [ ] T057 [P] Add FR-901…FR-928 / SC-901…SC-907 rows to docs/TRACEABILITY.md
- [ ] T058 Run specs/009-simulation-and-balancing/quickstart.md Scenarios A–C and E; confirm `git status` shows no new tracked files

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → US1 → (US2, US3, US4, US6 in parallel) → US5 (needs US2 manifest/digests and US3 synthetic data for the report) → Polish.
- T026 depends on T021–T025; T029 depends on T026–T028.
- scripts/simulate.ts is edited by T029, T032, T041, T045, T048, T053 → sequential; scripts/lib/simulate-io.ts by T028, T033, T040, T044 → sequential; render.ts by T027, T047 → sequential.
- T054/T055 depend on 002's `scripts/mask-generate.ts`, `scripts/lib/activity.ts` and `npm run geo:build`.

### Parallel Opportunities

- T002–T004; T005–T009; T010–T014; T015–T020; T021–T025.

## Parallel Example: User Story 1

```bash
Task: "Parity test in packages/game-engine/test/simulation/fast-score.parity.test.ts"
Task: "Shot-sequence tests in packages/game-engine/test/simulation/shot-sequence.test.ts"
Task: "Grid tests in packages/game-engine/test/simulation/grid.test.ts"
Task: "Implement packages/game-engine/src/simulation/fast-score.ts"   # after tests fail
Task: "Implement packages/game-engine/src/simulation/availability.ts"
```

## Implementation Strategy

### MVP First

Phase 1 → Phase 2 → US1 (CSV, parity-checked metrics) → US2 (reproducibility + privacy) — together the minimum trustworthy simulator.

### Incremental Delivery

US1+US2 → US3 (synthetic fixtures; enables `demo.sql` for 008 dev) → US4 → US6 → US5 report and default decision → Polish.

## Requirement coverage

| Requirement | Tasks |
|---|---|
| FR-901 | T004, T005, T010, T028 |
| FR-902 | T043, T044, T045 |
| FR-903 | T039, T041 |
| FR-904 | T020, T028, T041 |
| FR-905 | T006, T011, T015, T016, T022 |
| FR-906 | T017, T020, T029 |
| FR-907 | T017, T021 |
| FR-908 | T003, T017, T021 |
| FR-909 | T017, T026, T055 |
| FR-910 | T020, T029 |
| FR-911 | T017, T021 |
| FR-912 | T007, T012, T026 |
| FR-913 | T008, T013, T019, T026 |
| FR-914 | T019, T026 |
| FR-915 | T018, T025 |
| FR-916 | T018, T024 |
| FR-917 | T020, T027 |
| FR-918 | T009, T014, T031, T033 |
| FR-919 | T020, T028, T032 |
| FR-920 | T008, T030, T034, T035 |
| FR-921 | T031, T032 |
| FR-922 | T046, T047, T048 |
| FR-923 | T036, T038, T039 |
| FR-924 | T037, T040, T042 |
| FR-925 | T051, T052, T053, T054 |
| FR-926 | T049, T050 |
| FR-927 | T026, T029, T056 |
| FR-928 | T020, T029 |
| SC-901 | T030, T035 |
| SC-902 | T031, T046 |
| SC-903 | T056 |
| SC-904 | T015 |
| SC-905 | T017, T020 |
| SC-906 | T049 |
| SC-907 | T037 |

## Notes

- Real data never enters fixtures or committed files (C-10); only aggregate figures enter docs/SIMULATION_REPORT.md.
- Commit after each task or logical group.
