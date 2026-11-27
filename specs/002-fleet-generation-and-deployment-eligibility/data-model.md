# Data Model: Fleet Generation and Deployment Eligibility

Consistent with `docs/ARCHITECTURE.md` §3.2, §3.6, §5. Region and mask types/validation are defined in
[`001-game-engine-maidenhead-and-scoring/data-model.md`](../001-game-engine-maidenhead-and-scoring/data-model.md).

## Region config file — `config/regions/<id>.json`

`RegionDefinition` JSON: `{ "id": "central-europe-v1", "name": "Central Europe", "west": 2, "north": 53, "cols": 10, "rows": 10 }`.

## EligibilityMask file — `config/masks/<id>.json`

| Field | Type | Rules |
|---|---|---|
| id | string | e.g. `central-europe-v1`; new id per incompatible revision |
| regionId | string | must equal region id |
| version | integer ≥ 1 | immutable once any game references it (FR-207) |
| cells | string | `rows·cols` chars of `1`/`0`, row-major from NW |
| method | string | e.g. `natural-earth-10m-land@5.1.1; lattice 20x20; threshold 0.5; overrides 3` |
| generatedAt | ISO-8601 string | from `--generated-at` |
| notes | Record<CellLabel, string> | every square: `land 62.3%; activity 7; candidate eligible; final eligible` or `…; override blocked: <reason>` |

## MaskOverrides — `config/masks/<id>.overrides.json`

`{ maskId: string, overrides: Record<CellLabel, { eligible: boolean, reason: string /* trimmed length ≥ 1, ≤ 300 */ }> }`.

## MaskReviewEvidence (in-memory; rendered to `<id>.review.md` / `.review.svg`)

`{ cell, landFraction: number /* 0..1, 4 dp */, activityStations: number | null, candidate: boolean, final: boolean, overridden: boolean, reason: string | null, borderline: boolean /* 0.4 ≤ land ≤ 0.6 */, conflict: 'blocked_active' | 'eligible_inactive' | null }`.

## Activity CSV (input only; never committed when real)

Pipe-delimited with header; used columns `PartitionKey` (station id), `QsoDate` (ISO), `Mode`, `BandTx`, `GridSquare`, `Callsign`. Synthetic fixture: `tests/fixtures/activity/synthetic-activity.csv`.

## FleetSeed

32 lower-case hex chars (128 bits), CSPRNG. Stored only in `games.fleet_seed` (secret column).

## FleetLayout (`Fleet` from `@wm/shared`)

`{ machines: PlacedMachine[] }`, `PlacedMachine { ordinal: integer /* index in rules.fleet */, type, name, length, cells: CellLabel[] /* sorted row-major */ }`.
Invariants: `cells.length === length`; cells collinear and contiguous; all deployable; disjoint; no-touch if enabled.
Persisted as `machines(game_id, ordinal, type, name, length, cells_json)` — `cells_json` secret until reveal.

## FleetCommitment

64 lower-case hex chars = `sha256Hex(seed + canonicalLayout(fleet))` → `games.fleet_commitment` (public).

## FleetPlacementError

`{ code: 'FLEET_PLACEMENT_IMPOSSIBLE', deployableCells: number, totalLength: number, failedMachine: { type, length } }` — never includes seed or partial layout.

## RegenerationDecision

`{ ok: true } | { ok: false, code: 'FLEET_LOCKED', reason: 'STARTED' | 'HAS_QSOS' }`.

## PublicFleetView

`{ revealed: false, commitment } | { revealed: true, commitment, seed, machines: PlacedMachine[] }` — revealed only when game state is `completed` and `rules.revealFleetOnCompletion` and `games.fleet_revealed = 1`.

## State transitions (fleet)

`generated (scheduled game)` → [regenerate allowed while `now < starts_at` and 0 QSOs] → `locked` (start passed or QSO attributed) → `revealed` (completed + reveal enabled) | `sealed` (completed, reveal disabled).
