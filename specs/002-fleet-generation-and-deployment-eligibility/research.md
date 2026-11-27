# Research: Fleet Generation and Deployment Eligibility

Related ADRs: [0007 eligibility mask](../../docs/decisions/0007-eligibility-mask.md),
[0005 deterministic game replay](../../docs/decisions/0005-deterministic-game-replay.md),
[0006 game rule versioning](../../docs/decisions/0006-game-rule-versioning.md),
[0009 minimal dependencies](../../docs/decisions/0009-minimal-dependencies.md),
[0010 SVG geographic rendering](../../docs/decisions/0010-svg-geographic-rendering.md) (review SVG uses the same plate carrée projection),
[0012 game lifecycle and grace period](../../docs/decisions/0012-game-lifecycle-and-grace-period.md).

## R1 — Land data source

- **Decision**: Natural Earth 1:10m `ne_10m_land` (public domain), clipped by `geo-build.ts` to the region bbox + 1° margin and committed as `config/geo/<regionId>.land.geojson` with source version in properties.
- **Rationale**: Public domain, no API key, accurate enough for 2°×1° squares; committing the clip makes mask generation offline and reproducible.
- **Alternatives**: OSM land polygons (ODbL attribution/share-alike, much larger); 1:50m (coarser coastlines around the Adriatic/North Sea); online tile/raster services (violate Constitution VIII/II).

## R2 — Land fraction method

- **Decision**: 20 × 20 lattice of cell-centred sample points per square (offsets (i+0.5)/20), even-odd point-in-polygon including holes; fraction = land samples / 400; eligible iff ≥ 0.5 (inclusive).
- **Rationale**: Deterministic, dependency-free, 0.25% resolution; degree-space sampling error within a 1° latitude band is < 1.5% (cos φ variation).
- **Alternatives**: Exact polygon clipping area (needs a geometry library); equal-area projection (unnecessary at this size).

## R3 — Activity evidence

- **Decision**: `scripts/lib/activity.ts` reads the pipe-delimited club export (columns include `PartitionKey` = player, `QsoDate` ISO, `Mode`, `BandTx`, `GridSquare`, `Callsign`), keeps `Mode` FT8 (same rule as C-6 where submode present), maps `GridSquare` first 4 chars to squares, counts distinct `PartitionKey` per square. Input path is explicit (`--activity`); real data only from `data/private/` (C-10); committed tests use `tests/fixtures/activity/synthetic-activity.csv`. The review report lists counts only.
- **Rationale**: "One operator once worked it" must not make a square valid (spec §4); distinct stations is a robust coverage signal; evidence is advisory only (FR-203).
- **Conflict thresholds**: blocked with ≥ 3 distinct stations, or deployable with 0 stations → highlighted for review.

## R4 — Overrides file

- **Decision**: `config/masks/<id>.overrides.json` = `{ "maskId": "...", "overrides": { "<CellLabel>": { "eligible": boolean, "reason": string } } }`; reason must be non-empty after trim; unknown labels fail.
- **Rationale**: Reasons recorded alongside decisions satisfy spec §4 "metadata explaining eligible/blocked decisions".

## R5 — Reproducibility and versioning

- **Decision**: Mask JSON written with canonical key order and stable formatting; `generatedAt` comes from `--generated-at` (default: keep existing value in check mode). `--check` regenerates in memory and diffs `cells` and `notes`. A mask `version` bumps (and a new id suffix, e.g. `central-europe-v2`) whenever flags change after any game used it; games snapshot the mask in `rules_json`, so files can evolve safely.
- **Alternatives**: Storing masks only in D1 settings (not reviewable in PRs).

## R6 — PRNG

- **Decision**: cyrb128 string hash → 4 × uint32 state → xoshiro128**; `nextInt(n)` via rejection sampling on uint32 (unbiased); `shuffle` = Fisher–Yates from the end. Seed string = `${seed}|${rulesHash}|${mask.id}` (ARCHITECTURE §3.6).
- **Rationale**: Tiny, fast, well-known, identical on all JS engines using 32-bit integer ops (`Math.imul`, `>>> 0`).
- **Alternatives**: `crypto.getRandomValues` (not reproducible); Mersenne Twister (larger state, no benefit).

## R7 — Placement search

- **Decision**: Order machines by length desc, stable by fleet index (ordinal = fleet index). For a machine, candidates are enumerated canonically: orientation H then V (length 1: H only), anchor row-major from NW; filtered by board, mask, occupancy and (if no-touch) 8-neighbour clearance. Shuffle candidates with the PRNG, try each in order, recurse (DFS). Forward check: after a placement, if any remaining machine has zero candidates, skip. Prechecks: total length ≤ deployable count; each machine has ≥ 1 candidate on the empty board. Track the deepest unsatisfiable step for diagnostics.
- **Rationale**: Exhaustive DFS guarantees "found iff exists" (FR-213); shuffling gives each first-level candidate equal probability; forward checking keeps crafted impossible cases fast (SC-203).
- **Alternatives**: Rejection sampling of whole layouts (cannot prove impossibility); fixed attempt budget (violates iff).
- **Note**: the layout distribution is not exactly uniform over all legal layouts (later machines are conditioned on earlier choices); uniformity is not a requirement — coverage is (SC-205).

## R8 — Commitment

- **Decision**: `canonicalLayout = canonicalJson({ machines: [{ ordinal, type, name, length, cells }] })`, machines sorted by ordinal, `cells` sorted by row-major index; seed is 32 lower-case hex chars; `fleetCommitment = sha256Hex(seed + canonicalLayout)`.
- **Rationale**: Unambiguous byte string; the 128-bit secret seed prevents brute-forcing the small layout space from the commitment.
- **Alternatives**: Hash of layout only (brute-forceable: layout space is small).

## R9 — Seed generation location

- **Decision**: `packages/shared/src/seed.ts` uses `globalThis.crypto.getRandomValues(new Uint8Array(16))` (available in Workers, Node 22, browsers). Excluded from the engine purity scan; the engine only receives seeds.

## R10 — Secrecy verification

- **Decision**: `tests/integration/fleet-secrecy.test.ts` creates games in each pre-reveal state with a known seed/layout, calls every public and player route (list from the route table in `apps/worker/src/http/router.ts`), and asserts responses and captured logs contain neither the seed nor any unhit machine cell list; also scans `apps/web/dist/` and `config/` for the seed and for the keys `fleet_seed`/`cells_json`.
- **Rationale**: Constitution V requires automated assertions; route-table-driven so new endpoints are covered automatically.

## Open items

None.
