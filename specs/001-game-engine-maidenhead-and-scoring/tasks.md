---

description: "Task list for 001-game-engine-maidenhead-and-scoring"
---

# Tasks: Game Engine — Maidenhead Mapping, QSO Eligibility and Scoring

**Input**: Design documents from `/specs/001-game-engine-maidenhead-and-scoring/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/engine-api.md

**Tests**: REQUESTED (Constitution VII). Every story's test tasks come first and MUST fail before the implementation tasks of that story start.

**Organization**: Tasks are grouped by user story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: US1–US5 from spec.md

## Path Conventions

Workspace packages: `packages/shared/src`, `packages/shared/test`, `packages/game-engine/src`, `packages/game-engine/test`.

---

## Phase 1: Setup (Shared Infrastructure)

- [ ] T001 Create `packages/shared/package.json` (`"name": "@wm/shared"`, `"type": "module"`, `"main": "src/index.ts"`, scripts `test`/`typecheck`) and `packages/shared/tsconfig.json` extending the root strict config
- [ ] T002 [P] Create `packages/game-engine/package.json` (`"name": "@wm/game-engine"`, depends on `@wm/shared`, no other runtime deps) and `packages/game-engine/tsconfig.json`
- [ ] T003 [P] Add Vitest 4.1 configs `packages/shared/vitest.config.ts` and `packages/game-engine/vitest.config.ts` (node environment, `test/**/*.test.ts`)
- [ ] T004 [P] Create test-only seeded shuffle/batch-split helper (mulberry32) in `packages/game-engine/test/helpers/shuffle.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [ ] T005 [P] Write failing canonical JSON tests (sorted keys at all depths, arrays preserved, no whitespace, rejects non-finite numbers) in `packages/shared/test/canonical-json.test.ts`
- [ ] T006 [P] Write failing SHA-256 tests (NIST vectors, UTF-8 multibyte input, 1 MB input, cross-check with `node:crypto`) in `packages/shared/test/sha256.test.ts`
- [ ] T007 [P] Write failing purity test that scans `packages/game-engine/src/**` and `packages/shared/src/**` (except `seed.ts` added by feature 002) for `Date`, `Math.random`, `fetch`, `crypto`, `process`, `globalThis` and imports other than relative/`@wm/shared` in `packages/game-engine/test/purity.test.ts`
- [ ] T008 Define shared types (`RawQso`, `NormalisedQso`, `StationSource`, `SupportedBand`, `CellLabel`, `RejectionReason`, `PlayerIdentity`, `Fleet`, `PlacedMachine`) exactly as in contracts/engine-api.md in `packages/shared/src/types.ts`
- [ ] T009 [P] Implement `canonicalJson` in `packages/shared/src/canonical-json.ts`
- [ ] T010 [P] Implement pure synchronous `sha256Hex` in `packages/shared/src/sha256.ts`
- [ ] T011 Implement `EngineError`, `ValidationIssue`, `Validation` in `packages/game-engine/src/errors.ts` and `ENGINE_VERSION = "1.0.0"`, `SUPPORTED_ENGINE_MAJOR = [1]` in `packages/game-engine/src/version.ts`
- [ ] T012 Create barrel exports in `packages/shared/src/index.ts` and `packages/game-engine/src/index.ts`

**Checkpoint**: Foundation ready — T005–T007 pass.

---

## Phase 3: User Story 1 - Contacted locator lands on the exact board square (Priority: P1) 🎯 MVP

**Goal**: Region validation, labels, locator validation and locator↔square mapping.

**Independent Test**: `npm test -w packages/game-engine -- --run test/region test/maidenhead test/mask`.

### Tests for User Story 1 ⚠️

- [ ] T013 [P] [US1] Write failing region tests: each FR-101 rule incl. `west = -182` rejected, `west = 3` rejected, cols/rows 0 and 27 rejected, east > 180 and south < −90 rejected, all issues reported together; `DEFAULT_REGION` equals central-europe-v1 (west 2, north 53, 10×10); `cellLabel`/`parseCellLabel`/`cellBounds`/`allCells` in `packages/game-engine/test/region.test.ts`
- [ ] T014 [P] [US1] Write failing Maidenhead tests: all 100 default squares round-trip via `cellToLocator`/`locatorToCell`; references JO20→B3, JO31→C2, JO40→D3, JN58→E5, JN69→F4; 6/8-char and lower-case variants; invalid `JO3`, `JO31A`, `JO31ABC`, `JS31`, `JO31AZ`, `JO 31`, empty; off-board `JN05`, `KN15`, `JO23`, `JN22`; on-board edge squares `JN15`→A8 (west edge), `KN05`→J8 (east edge), `JO22`→B1 (north edge), `JN23`→B10 (south edge); field transitions `JN99`/`KN09`, `JN19`/`JO10`, `JN59`/`JO50`; a southern/western-hemisphere region (e.g. west −80, north −20) — ≥ 40 boundary cases total (SC-102) in `packages/game-engine/test/maidenhead.test.ts`
- [ ] T015 [P] [US1] Write failing mask tests: `cells.length === rows·cols`, only `0`/`1`, `regionId` must match, `isDeployable` row-major from NW, in `packages/game-engine/test/mask.test.ts`

### Implementation for User Story 1

- [ ] T016 [US1] Implement `validateRegion`, `DEFAULT_REGION`, `cellLabel`, `parseCellLabel`, `cellBounds`, `allCells` in `packages/game-engine/src/region.ts`
- [ ] T017 [US1] Implement `isValidLocator`, `normaliseLocator`, `locatorToCell`, `cellToLocator` (integer arithmetic per FR-105) in `packages/game-engine/src/maidenhead.ts`
- [ ] T018 [US1] Implement `EligibilityMask`, `validateMask`, `isDeployable` in `packages/game-engine/src/mask.ts`

**Checkpoint**: US1 passes independently (SC-101, SC-102).

---

## Phase 4: User Story 2 - Only the earliest eligible FT8 contacts count (Priority: P2)

**Goal**: Normalisation, station identity, eligibility, fingerprint collapse and earliest-N selection.

**Independent Test**: `npm test -w packages/shared && npm test -w packages/game-engine -- --run test/eligibility test/selection`.

### Tests for User Story 2 ⚠️

- [ ] T019 [P] [US2] Write failing callsign tests (trim/upper; validity 3–20 chars `[A-Z0-9/]`, no empty segments; base of `EA8/G4ABC/P`, `G4ABC/M`, `DL/G4ABC`, `K1ABC/QRP`, `G4ABC/1`, tie → last; `???` invalid) in `packages/shared/test/callsign.test.ts`
- [ ] T020 [P] [US2] Write failing time tests (`20261105`+`1234` → `2026-11-05T12:34:00Z`; HHMMSS; `20260230`, `20261301`, `2460`, `1261`, `123` rejected; `20280229` accepted) in `packages/shared/test/time.test.ts`
- [ ] T021 [P] [US2] Write failing mode tests (FT8, ft8, MFSK+FT8 → FT8; MFSK alone, FT4, MFSK+FT4, SSB, JT65 → null) in `packages/shared/test/mode.test.ts`
- [ ] T022 [P] [US2] Write failing band tests (valid BAND wins even if FREQ disagrees; missing/unknown BAND derives from FREQ at each supported band's lower/upper edge; out-of-band FREQ and missing both → null; supported list exactly as FR-112) in `packages/shared/test/band.test.ts`
- [ ] T023 [P] [US2] Write failing station tests (STATION_CALLSIGN > OPERATOR > assumed; assumed flagged and always matches; approved aliases match, base comparison; invalid present station = mismatch) in `packages/shared/test/station.test.ts`
- [ ] T024 [P] [US2] Write failing fingerprint tests (format `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE`; `preferLocator` valid > null, then lexicographic min; `mergeDuplicate` keeps source precedence station_callsign > operator > assumed, then lexicographically smallest station callsign) in `packages/shared/test/fingerprint.test.ts`
- [ ] T025 [P] [US2] Write failing `normaliseQso` tests (rejection precedence NOT_FT8 → INVALID_CALL → INVALID_DATETIME → INVALID_BAND → STATION_MISMATCH; invalid/missing locator → `locator: null` but still ok; an extra `myGridsquare`/`MY_GRIDSQUARE` property is ignored and only `gridsquare` is used — FR-108; a worked callsign equal to the player's own callsign is valid) in `packages/shared/test/qso.test.ts`
- [ ] T026 [P] [US2] Write failing eligibility tests (window `[startsAt, endsAt)`: first second included, `endsAt` excluded, Dec 31 23:59:59 vs Jan 1 00:00:00; `OUTSIDE_GAME_WINDOW` last in precedence; locator irrelevant) in `packages/game-engine/test/eligibility.test.ts`
- [ ] T027 [P] [US2] Write failing selection tests (total order `(qsoAt, workedCall, band, fingerprint)`; collapse with locator preference; allowance N; earlier late contact displaces Nth; missing/off-board consume; result identical under 200 shuffles) in `packages/game-engine/test/selection.test.ts`

### Implementation for User Story 2

- [ ] T028 [P] [US2] Implement `normaliseCallsign`, `isValidCallsign`, `baseCallsign` in `packages/shared/src/callsign.ts`
- [ ] T029 [P] [US2] Implement `parseQsoDateTime` in `packages/shared/src/time.ts`
- [ ] T030 [P] [US2] Implement `normaliseMode` in `packages/shared/src/mode.ts`
- [ ] T031 [P] [US2] Implement `SUPPORTED_BANDS`, `bandFromFreq` (ADIF 3.1 band edges), `normaliseBand` in `packages/shared/src/band.ts`
- [ ] T032 [US2] Implement `resolveStation`, `stationMatches` in `packages/shared/src/station.ts` (depends on T028)
- [ ] T033 [US2] Implement `qsoFingerprint`, `preferLocator`, `mergeDuplicate` in `packages/shared/src/fingerprint.ts`
- [ ] T034 [US2] Implement `normaliseQso` in `packages/shared/src/qso.ts` (depends on T028–T033 and `normaliseLocator` from T017)
- [ ] T035 [US2] Implement `evaluateEligibility` in `packages/game-engine/src/eligibility.ts`
- [ ] T036 [US2] Implement `compareQsos`, `dedupeQsos`, `selectConsumed` in `packages/game-engine/src/selection.ts`

**Checkpoint**: US1 + US2 pass.

---

## Phase 5: User Story 3 - Shots, hits and destroyed machines are scored once (Priority: P3)

**Goal**: Classification, scoring, counters, achievements, per-player result.

**Independent Test**: `npm test -w packages/game-engine -- --run test/scoring test/achievements`.

### Tests for User Story 3 ⚠️

- [ ] T037 [P] [US3] Write failing scoring tests with a hand-built fleet: hit = `hitPoints`; same square other band → `duplicate_square`, 0 points; completing a machine adds `destroyBonus` once; mask-blocked on-board square → miss (C-3); missing/off-board consume but no shot; counters incl. `onBoardValid = uniqueShots + duplicateSquare`; `qsosToFinalScore`/`lastScoringAt` null at score 0; `cells` sorted by cell index; contacts of another game window have no effect; `remaining = allowance − consumed` in `packages/game-engine/test/scoring.test.ts`
- [ ] T038 [P] [US3] Write failing achievement tests (first/three/fleet destroyed awarded once with the contact time; fleet of 2 machines awards `fleet_destroyed` without `three_destroyed`) in `packages/game-engine/test/achievements.test.ts`

### Implementation for User Story 3

- [ ] T039 [US3] Implement `scorePlayer` in `packages/game-engine/src/scoring.ts`
- [ ] T040 [US3] Implement `deriveAchievements` in `packages/game-engine/src/achievements.ts`
- [ ] T041 [US3] Implement `computePlayerResult` (dedupe → select → score → achievements → `PlayerResult` with `engineVersion`) in `packages/game-engine/src/replay.ts`

**Checkpoint**: US1–US3 pass.

---

## Phase 6: User Story 4 - Monthly ranking with deterministic tie-breakers (Priority: P4)

**Independent Test**: `npm test -w packages/game-engine -- --run test/ranking`.

### Tests for User Story 4 ⚠️

- [ ] T042 [P] [US4] Write failing ranking tests: each tie-breaker in order; ranks 1,1,1,4; zero-score players tie regardless of contacts; `eligibleTotal = 0` excluded; shared-rank display order by callsign; 250-player crafted set (SC-106) in `packages/game-engine/test/ranking.test.ts`

### Implementation for User Story 4

- [ ] T043 [US4] Implement `rankPlayers` in `packages/game-engine/src/ranking.ts`

---

## Phase 7: User Story 5 - Results are reproducible forever (Priority: P5)

**Independent Test**: `npm test -w packages/game-engine -- --run test/rules test/replay test/determinism test/golden`.

### Tests for User Story 5 ⚠️

- [ ] T044 [P] [US5] Write failing rules tests: every FR-127 range (`qsoAllowance` 1–1000, 1–10 machines, unique `type` `^[a-z][a-z0-9_-]{0,31}$`, length 1–max(cols,rows), `hitPoints`/`destroyBonus` 0–1000, `submissionGraceDays` 0–14, booleans, semver strings), invalid region and mismatched mask; all issues collected; `rulesHash` invariant to key order and changes on any value; `DEFAULT_RULES` equals `config/rules/default.json` in `packages/game-engine/test/rules.test.ts`
- [ ] T045 [P] [US5] Write failing replay tests: `UNSUPPORTED_ENGINE_VERSION` for major 2; `serialiseResults` sorted by `playerId`; type-level assertion (`expectTypeOf`) that `PlayerInput`/`replayGame` inputs contain no score/hit/rank/position fields (FR-132) in `packages/game-engine/test/replay.test.ts`
- [ ] T046 [P] [US5] Write failing determinism tests: 1,000 seeded permutations + random batch splits of `test/fixtures/month-synthetic.json` give identical `serialiseResults` (SC-103); feeding the set 1×, 2×, 10× gives identical results (SC-108) in `packages/game-engine/test/determinism.test.ts`
- [ ] T047 [P] [US5] Create synthetic fixture generator `packages/game-engine/test/fixtures/generate.ts` and committed fixture `packages/game-engine/test/fixtures/month-synthetic.json` (≥ 30 players, ≥ 5,000 contacts, synthetic callsigns, includes duplicates, ties, off-board, missing locators)
- [ ] T048 [P] [US5] Write golden runner `packages/game-engine/test/golden.test.ts` and golden inputs `packages/game-engine/test/golden/{basic,ties,late-import,fleet-destroyed}.json` (expected blocks empty until T052)

### Implementation for User Story 5

- [ ] T049 [US5] Implement `validateRules`, `rulesHash`, `DEFAULT_RULES` in `packages/game-engine/src/rules.ts`
- [ ] T050 [P] [US5] Create `config/rules/default.json` (rulesVersion 1.0.0, allowance 250, fleet 2/2/3/3/4, scoring 1/5, noTouch false, grace 3, reveal true)
- [ ] T051 [US5] Implement `replayGame` (version check, per-player `computePlayerResult`, `rankPlayers`) and `serialiseResults` in `packages/game-engine/src/replay.ts`
- [ ] T052 [US5] Record golden `expected` blocks after manual review of each and commit `packages/game-engine/test/golden/*.json`

**Checkpoint**: All stories pass.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [ ] T053 [P] Add benchmark test asserting median < 5 ms for one player with 5,000 contacts and < 2 ms ranking 250 players (SC-104) in `packages/game-engine/test/perf.test.ts`
- [ ] T054 [P] Add property tests (random contact sets: no shot from missing/off-board; consumed = min(N, eligible); score = hits·hitPoints + destroyed·destroyBonus) (SC-107) in `packages/game-engine/test/properties.test.ts`
- [ ] T055 [P] Document mapping, eligibility, allowance, scoring and ranking rules for members in `docs/RULES.md`
- [ ] T056 [P] Add FR-101–FR-132 rows to `docs/TRACEABILITY.md`
- [ ] T057 [P] Run the golden games and a 100-iteration determinism sample inside the Workers runtime and compare hashes with the Node run (platform parity, FR-126) in `tests/integration/engine-parity.test.ts`
- [ ] T058 Run quickstart.md validation and record results in `specs/001-game-engine-maidenhead-and-scoring/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- Setup (T001–T004) → Foundational (T005–T012) → user stories.
- US1 (T013–T018) has no story dependency.
- US2 depends on US1 only for `normaliseLocator` (T017 before T034).
- US3 depends on US2 (consumed contacts) and US1 (squares).
- US4 depends on US3's `PlayerResult` type (tests can use literal results).
- US5 depends on US1–US4.
- Polish after US5.
- Feature `002-fleet-generation-and-deployment-eligibility` depends on T008–T018; features 003, 006, 009 consume this package.

### Within Each User Story

Tests written and failing → implementation → story checkpoint green.

### Parallel Opportunities

T002–T004; T005–T007; T009/T010; T013–T015; T019–T027; T028–T031; T037/T038; T044–T048; T053–T057.

## Parallel Example: User Story 2

```bash
Task: "Write failing callsign tests in packages/shared/test/callsign.test.ts"
Task: "Write failing time tests in packages/shared/test/time.test.ts"
Task: "Write failing mode tests in packages/shared/test/mode.test.ts"
Task: "Write failing band tests in packages/shared/test/band.test.ts"
# then
Task: "Implement callsign.ts" ; Task: "Implement time.ts" ; Task: "Implement mode.ts" ; Task: "Implement band.ts"
```

## Implementation Strategy

### MVP First

Setup + Foundational + US1 → validated board mapping (demonstrable with the quickstart one-liner).

### Incremental Delivery

US2 (allowance) → US3 (scoring; first playable engine) → US4 (ranking) → US5 (frozen rules, golden games). Feature 002 can start after US1.

## Notes

- Never use data from `data/private/` in committed fixtures (C-10).
- Changing any golden `expected` requires an engine major bump and an ADR.

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-101 | T013, T016 |
| FR-102 | T013, T016 |
| FR-103 | T013, T016 |
| FR-104 | T014, T017 |
| FR-105 | T014, T017 |
| FR-106 | T014, T017 |
| FR-107 | T013, T014, T016, T017 |
| FR-108 | T025, T034 |
| FR-109 | T019, T028 |
| FR-110 | T020, T029 |
| FR-111 | T021, T030 |
| FR-112 | T022, T031 |
| FR-113 | T023, T032 |
| FR-114 | T025, T026, T034, T035 |
| FR-115 | T024, T027, T033, T036 |
| FR-116 | T027, T036 |
| FR-117 | T027, T036 |
| FR-118 | T037, T039 |
| FR-119 | T037, T039 |
| FR-120 | T037, T039 |
| FR-121 | T037, T039, T041 |
| FR-122 | T038, T040 |
| FR-123 | T037, T041 |
| FR-124 | T042, T043 |
| FR-125 | T042, T043 |
| FR-126 | T046, T051, T057 |
| FR-127 | T015, T018, T044, T049 |
| FR-128 | T005, T006, T009, T010, T044, T049 |
| FR-129 | T045, T051 |
| FR-130 | T048, T052 |
| FR-131 | T007 |
| FR-132 | T045 |
| SC-101/102 | T014 |
| SC-103/108 | T046 |
| SC-104 | T053 |
| SC-105 | T048, T052 |
| SC-106 | T042 |
| SC-107 | T054 |
