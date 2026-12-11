---

description: "Task list for 002-fleet-generation-and-deployment-eligibility"
---

# Tasks: Fleet Generation and Deployment Eligibility

**Input**: Design documents from `/specs/002-fleet-generation-and-deployment-eligibility/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/fleet-api.md; feature 001 Phase 2 and US1 (T001–T018) complete.

**Tests**: REQUESTED. Test tasks precede implementation in every story and MUST fail first.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Add root npm scripts `geo:build` (`tsx scripts/geo-build.ts`) and `mask:generate` (`tsx scripts/mask-generate.ts`) and a Vitest project `scripts` (`scripts/test/**/*.test.ts`) in `package.json` and `vitest.workspace.ts`
- [ ] T002 [P] Add `.wm/cache/` and `data/private/` to `.gitignore` (verify present) and create `tests/fixtures/activity/synthetic-activity.csv` (pipe-delimited header `PartitionKey|QsoDate|Mode|BandTx|GridSquare|Callsign`, synthetic stations `SYN01`…`SYN12`, FT8 and non-FT8 rows)
- [ ] T003 [P] Create crafted mask fixtures `packages/game-engine/test/fixtures/masks/{full,impossible-count,impossible-length,tight-unique,corridor,notouch-tight}.json`

---

## Phase 2: Foundational

- [ ] T004 [P] Write failing PRNG tests (cyrb128 known vectors; xoshiro128** first 10 outputs for a fixed seed string; `nextInt(n)` range and rejection correctness; `shuffle` deterministic) in `packages/game-engine/test/prng.test.ts`
- [ ] T005 Implement `cyrb128`, `createPrng` (`nextUint32`, `nextInt`, `shuffle`) using `Math.imul`/`>>> 0` only in `packages/game-engine/src/prng.ts`
- [ ] T006 [P] Write failing seed tests (32 lower-case hex chars, 1,000 draws all distinct) in `packages/shared/test/seed.test.ts` and implement `generateSeed` in `packages/shared/src/seed.ts`

**Checkpoint**: PRNG deterministic; seed source available.

---

## Phase 3: User Story 1 - A legal, reproducible secret fleet for each game (Priority: P1) 🎯 MVP

**Independent Test**: `npm test -w packages/game-engine -- --run test/fleet.test.ts`.

### Tests for User Story 1 ⚠️

- [ ] T007 [P] [US1] Write failing candidate-enumeration tests (canonical order H then V, row-major anchors; length 1 only H; mask/occupancy/no-touch filters incl. corners) in `packages/game-engine/test/fleet.test.ts`
- [ ] T008 [P] [US1] Write failing placement tests: 10,000 seeds on default rules all pass `isLegalFleet` (SC-201); same inputs → identical layout; different seed → layout differs for ≥ 99% of 1,000 pairs; longest-first with stable ties; `tight-unique` finds the single layout; `corridor` and `notouch-tight` handled; no-touch layouts have no edge/corner contact (SC-203 feasible half) in `packages/game-engine/test/fleet.test.ts`
- [ ] T009 [P] [US1] Write failing impossibility tests: ≥ 20 crafted impossible configurations each throw `FleetPlacementError` with `deployableCells`, `totalLength`, `failedMachine` (deepest step) within 1 s; error message contains no seed and no cells (SC-203) in `packages/game-engine/test/fleet-impossible.test.ts`
- [ ] T010 [P] [US1] Write failing coverage test: across 10,000 seeds every deployable square that appears in any legal candidate is occupied at least once (SC-205), and median generation time < 50 ms (SC-204) in `packages/game-engine/test/fleet-coverage.test.ts`

### Implementation for User Story 1

- [ ] T011 [US1] Implement `enumerateCandidates` in `packages/game-engine/src/fleet.ts`
- [ ] T012 [US1] Implement `generateFleet` (seed string `seed|rulesHash|maskId`, longest-first stable order, PRNG shuffle, DFS backtracking with forward checking, prechecks), `FleetPlacementError`, `isLegalFleet`, `checkFleetFeasible` in `packages/game-engine/src/fleet.ts`
- [ ] T013 [US1] Export fleet API from `packages/game-engine/src/index.ts`
- [ ] T014 [P] [US1] Add fleet parity (1,000 seeds, hash of all layouts) to the Workers-runtime suite in `tests/integration/engine-parity.test.ts` (SC-202)

**Checkpoint**: Legal deterministic layouts.

---

## Phase 4: User Story 2 - A reviewed, versioned deployment mask (Priority: P2)

**Independent Test**: `npx vitest run --project scripts` then `npm run mask:generate -- … --check` exits 0.

### Tests for User Story 2 ⚠️

- [ ] T015 [P] [US2] Write failing geo tests (even-odd point-in-polygon with holes and MultiPolygon; `landFraction` on synthetic squares: half-land square = 0.5 → eligible, 62%/38% fixtures; lattice offsets (i+0.5)/20) in `scripts/test/geo.test.ts`
- [ ] T016 [P] [US2] Write failing activity tests (pipe-delimited parse, FT8-only filter, first-4-char grid mapping, distinct `PartitionKey` count per square, invalid grids skipped, missing file → `null` evidence) in `scripts/test/activity.test.ts`
- [ ] T017 [P] [US2] Write failing mask-generate tests: candidate rule; activity never changes decision; overrides applied with reasons in notes; empty reason / unknown cell → exit 1 naming entry; infeasible fleet → exit 2; `--check` exit 0 when equal and exit 3 listing changed squares; overwriting an existing mask whose flags differ without a higher `--version` → exit 1 (FR-207); output canonical and byte-stable in `scripts/test/mask-generate.test.ts`
- [ ] T018 [P] [US2] Write failing report tests: `.review.md` table has 100 rows with land %, activity, candidate, final, reason; borderline (0.4–0.6) and conflicts (`blocked_active` ≥ 3 stations, `eligible_inactive` = 0) highlighted; `.review.svg` contains grid labels, coastline paths and per-square pattern + text marker (SC-206) in `scripts/test/mask-report.test.ts`

### Implementation for User Story 2

- [ ] T019 [P] [US2] Implement GeoJSON reading, ring point-in-polygon and `landFraction(region, cell, 20)` in `scripts/lib/geo.ts`
- [ ] T020 [P] [US2] Implement activity evidence reader in `scripts/lib/activity.ts`
- [ ] T021 [P] [US2] Implement Markdown and SVG review report rendering (plate carrée, patterns + labels) in `scripts/lib/mask-report.ts`
- [ ] T022 [US2] Implement `scripts/geo-build.ts` (clip Natural Earth land to region bbox + margin, keep source version property, write GeoJSON)
- [ ] T023 [US2] Implement `scripts/mask-generate.ts` (args per contracts/fleet-api.md, candidate → overrides → `validateMask` → `checkFleetFeasible` → write mask + reports; `--check` diff; refuse changed flags without version bump; exit codes 0/1/2/3)
- [ ] T024 [US2] Create `config/regions/central-europe-v1.json` and a test asserting it deep-equals `DEFAULT_REGION` in `scripts/test/config.test.ts`
- [ ] T025 [US2] Generate and commit `config/geo/central-europe-v1.land.geojson` with `npm run geo:build`
- [ ] T026 [US2] Review candidates, write `config/masks/central-europe-v1.overrides.json` (reasons for every override), generate and commit `config/masks/central-europe-v1.json`, `.review.md`, `.review.svg` (version 1)
- [ ] T027 [US2] Add CI step `npm run mask:generate -- … --check` for every committed mask and a test that `config/masks/central-europe-v1.json` supports `config/rules/default.json` fleet (FR-221) in `scripts/test/config.test.ts` and `.github/workflows/ci.yml`

**Checkpoint**: Reviewed default mask committed; drift detected in CI.

---

## Phase 5: User Story 3 - Fleet fixed in advance and hidden until reveal (Priority: P3)

**Independent Test**: `npm test -w packages/game-engine -- --run test/fleet-commitment test/fleet-public` and `npm run test:integration -- fleet-secrecy`.

### Tests for User Story 3 ⚠️

- [ ] T028 [P] [US3] Write failing commitment tests (canonical layout independent of machine/cell order in input; known vector; verification true for genuine layout, false for any single-cell change, swapped machines or wrong seed) (SC-208) in `packages/game-engine/test/fleet-commitment.test.ts`
- [ ] T029 [P] [US3] Write failing public-view tests (`revealed:false` for scheduled/active/closed/completed-without-reveal/completed-not-yet-revealed; `revealed:true` with seed and machines only for completed + reveal + fleetRevealed) in `packages/game-engine/test/fleet-public.test.ts`
- [ ] T030 [P] [US3] Write failing secrecy integration test: for games in states scheduled, active, closed, completed-unrevealed with a known seed/layout, call every route in the router table as anonymous and as a player with partial hits; assert no seed, no unhit machine cell list, `cells_json`/`fleet_seed` keys absent from bodies and captured logs; `/games/:id/fleet` returns `404 FLEET_NOT_REVEALED`; two different players' hit cells are consistent with one stored layout (FR-216); scan `apps/web/dist/` and `config/` for the seed (SC-207) in `tests/integration/fleet-secrecy.test.ts` (depends on routes from features 005/006)

### Implementation for User Story 3

- [ ] T031 [US3] Implement `canonicalLayout`, `fleetCommitment`, `verifyFleetCommitment` in `packages/game-engine/src/fleet-commitment.ts`
- [ ] T032 [US3] Implement `publicFleetView` in `packages/game-engine/src/fleet-public.ts`
- [ ] T033 [US3] Document the commitment verification procedure for members (seed + canonical layout → SHA-256) in `docs/RULES.md`

**Checkpoint**: Commitment verifiable; secrecy suite green once 006 routes exist.

---

## Phase 6: User Story 4 - Fleet regeneration only before the game starts (Priority: P4)

**Independent Test**: `npm test -w packages/game-engine -- --run test/fleet-lifecycle`.

### Tests for User Story 4 ⚠️

- [ ] T034 [P] [US4] Write failing guard tests (`now < startsAt` and 0 QSOs → ok; `now = startsAt` → `STARTED`; QSOs > 0 → `HAS_QSOS`; both → `STARTED`) in `packages/game-engine/test/fleet-lifecycle.test.ts`

### Implementation for User Story 4

- [ ] T035 [US4] Implement `canRegenerateFleet` in `packages/game-engine/src/fleet-lifecycle.ts`
- [ ] T036 [US4] Add section "Regenerate a fleet" to `docs/OPERATIONS.md` stating (for `007-organiser-operations-and-data-recovery`) that `npm run admin -- game regenerate` MUST call `canRegenerateFleet`, `generateSeed`, `generateFleet`, `fleetCommitment` and replace seed, machines and commitment in one D1 batch

---

## Phase 7: Polish & Cross-Cutting Concerns

- [ ] T037 [P] Add "Related Spec Kit artifacts" links (this feature's spec.md, plan.md, research.md R1–R8) and the land-fraction/override/activity decisions to `docs/decisions/0007-eligibility-mask.md`
- [X] T038 [P] Add FR-201–FR-221 rows to `docs/TRACEABILITY.md`
- [ ] T039 Run quickstart.md validation in `specs/002-fleet-generation-and-deployment-eligibility/quickstart.md`

---

## Dependencies & Execution Order

- Feature 001 T001–T018 (types, region, mask, sha256, canonical JSON, rules) before Phase 2. `generateFleet` uses `rulesHash` (001 T049); until then tests may use a stub hash string — final T012 depends on 001 T049.
- Setup → Foundational (T004–T006) → US1 → US2 (T023 uses `checkFleetFeasible`) ; US3 needs US1; US4 independent after Foundational.
- T030 depends on Worker routes delivered by `005-game-board-and-member-experience` and `006-leaderboards-history-and-game-lifecycle`.
- Game creation/persistence that calls these functions: `006-…`; organiser regenerate command: `007-…`.

### Parallel Opportunities

T002/T003; T004/T006; T007–T010; T015–T018; T019–T021; T028–T030; T037/T038.

## Parallel Example: User Story 2

```bash
Task: "Write failing geo tests in scripts/test/geo.test.ts"
Task: "Write failing activity tests in scripts/test/activity.test.ts"
Task: "Write failing mask-generate tests in scripts/test/mask-generate.test.ts"
Task: "Write failing report tests in scripts/test/mask-report.test.ts"
```

## Implementation Strategy

### MVP First

Foundational + US1 with the hand-made `full` mask → deterministic legal fleets usable by the simulator (`009-simulation-and-balancing`).

### Incremental Delivery

US2 (reviewed default mask) → US3 (commitment + secrecy, completes with 006) → US4 (guard used by 007).

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-201 | T017, T023, T026 |
| FR-202 | T015, T017, T019, T023 |
| FR-203 | T016, T017, T020, T023 |
| FR-204 | T017, T023, T026 |
| FR-205 | T018, T021, T026 |
| FR-206 | T017, T023, T027 |
| FR-207 | T017, T023, T026, T027 |
| FR-208 | T017, T023 |
| FR-209 | T007, T008, T011, T012 |
| FR-210 | T007, T008, T011 |
| FR-211 | T007, T008, T011 |
| FR-212 | T004, T005, T008, T012, T014 |
| FR-213 | T008, T012 |
| FR-214 | T009, T012 |
| FR-215 | T006 |
| FR-216 | T012, T030 |
| FR-217 | T034, T035, T036 |
| FR-218 | T028, T031 |
| FR-219 | T009, T029, T030, T032 |
| FR-220 | T028, T029, T032, T033 |
| FR-221 | T027 |
| SC-201 | T008 |
| SC-202 | T014 |
| SC-203 | T008, T009 |
| SC-204/205 | T010 |
| SC-206 | T018 |
| SC-207 | T030 |
| SC-208 | T028 |
