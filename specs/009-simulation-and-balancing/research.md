# Research: Simulation and Balancing

Related ADRs: [0005-deterministic-game-replay](../../docs/decisions/0005-deterministic-game-replay.md),
[0006-game-rule-versioning](../../docs/decisions/0006-game-rule-versioning.md),
[0007-eligibility-mask](../../docs/decisions/0007-eligibility-mask.md),
[0003-browser-side-adif-parsing](../../docs/decisions/0003-browser-side-adif-parsing.md) (parser reused),
[0009-minimal-dependencies](../../docs/decisions/0009-minimal-dependencies.md).

## R1 — Where the simulator lives

- **Decision**: Pure module `packages/game-engine/src/simulation/`; CLI in `scripts/simulate.ts`.
- **Rationale**: Same code path as live scoring (Constitution III); purity keeps it testable and deterministic; heavy work stays local (Constitution I).
- **Alternatives**: Separate `packages/simulator` (risk of drift, extra package); Python notebook (second implementation of rules).

## R2 — Shot sequences are fleet-independent

- **Decision**: For each (allowance, player-month) compute once, via engine `selectConsumed()` + locator→cell mapping for the region, the ordered list of consumed QSOs with outcome class (`shot` cell index / `duplicate_square` / `out_of_board` / `missing_locator`) and timestamps. Region changes the mapping, so sequences are keyed by (allowance, region).
- **Rationale**: Placement loop then costs O(shots) per player-month; 300 player-months × ~150 shots × 1000 placements × 32 configurations ≈ 1.4 × 10⁹ lookups — within the 10-minute budget in V8 with typed arrays.

## R3 — Fast scorer with engine parity

- **Decision**: `fast-score.ts` uses a `Uint8Array(cells)` occupancy map (machine ordinal + 1) and per-machine remaining-cell counters; computes score, hits, destroyed, `qsosToFinalScore`, `lastScoringAt`; ranking uses engine `rankPlayers()` on these compact results (ranking is cheap). Parity test (T014) runs 500 random (player-month, placement) samples per fleet preset through both the fast scorer and engine `computePlayerResult()` and requires deep equality of all fields and of ranks.
- **Alternatives**: Calling `computePlayerResult()` directly in the loop (≈ 10–30× slower due to allocation; acceptable fallback via `--exact` flag for audits).

## R4 — Seeds and placements

- **Decision**: `deriveSeed(master, configKey, month, i) = cyrb128(master | configKey | month | i)`, where `configKey = fleetId|regionId|maskId|noTouch` (allowance excluded so all allowances share the same placements → paired comparison, lower variance). Placement via engine `generateFleet(placementRules, seed)` (002). Because `generateFleet` is deterministic in `(seed, rulesHash(rules), mask.id)` and `rulesHash` covers `qsoAllowance`, the simulator builds one **placement rules snapshot per (fleet, region, mask, noTouch)** with `qsoAllowance` fixed to the grid's largest allowance; scoring then uses per-allowance rules. This keeps placements identical across allowances.
- **Rationale**: Paired design makes allowance comparisons precise; deterministic and platform-independent (engine PRNG is 32-bit integer arithmetic).

## R5 — Metrics accumulation and determinism

- **Decision**: Integer counters and histograms (hits 0..cells, destroyed 0..machines, score 0..max, shots 0..allowance); probabilities = counts ÷ trials computed at render time; percentiles by nearest-rank over histograms; floats formatted with `toFixed(4)`; JSON rendered with recursively sorted keys; CSV with fixed column order and `\n`. No timestamps or absolute paths. Win share accumulated as rational numerator over LCM-free scheme: per month, each of k tied leaders receives `1/k` added as a float in a fixed order → reproducible because order and operations are fixed (IEEE-754 is deterministic for identical operation sequences).
- **Alternatives**: Streaming float means (order-sensitive but deterministic anyway; histograms needed for percentiles).

## R6 — Pseudonymisation

- **Decision**: Order players by eligible QSO count descending; ties by the engine's `cyrb128(runSalt | callsign)` value ascending, where `runSalt` = master seed (no platform crypto inside the pure engine module; SHA-256 is used only by the CLI for input digests and run id). Label `P` + zero-padded index (width ≥ 2). Pseudonymisation happens before results leave `runSimulation()` (the result object holds no callsigns); the optional map is produced by the CLI from a separate in-memory index and written to `data/private/simulation/<runId>-pseudonyms.csv`.
- **Rationale**: Labels are meaningful (P01 = most active) without exposing alphabetical order; mapping never in outputs.

## R7 — Run identifier

- **Decision**: `runId = first 12 hex of SHA-256(canonical JSON {params, inputDigests, engineVersion})`; re-running overwrites the same folder with identical bytes.

## R8 — Privacy guard for exports

- **Decision**: Export renders configuration-level tables, per-cell coverage (fractions) and availability; per-cell distinct-player counts < 3 rendered as `<3`; before writing, the CLI scans the text for every input callsign (player and worked, case-insensitive, whole-token) and refuses on any match. Inputs inside the repository must be under `data/private/` or `tests/fixtures/synthetic/` (`path.relative` + `git check-ignore`).

## R9 — Synthetic generator

- **Decision**: Grid of candidate squares = region expanded by 10° longitude / 5° latitude each side (so off-board contacts occur), plus a 5 % "DX" component uniformly over all fields. Square weight w = `synthetic-weights` value (coarse populous-land table; default 0.05 for land squares not listed, 0.005 for sea). Home squares sampled ∝ w within region ± margin. QSOs per station-month ~ negative-binomial-like via PRNG (mean `qsosPerMonth`, dispersion 0.6). Target square ∝ w × exp(−d/scale), d = great-circle km between square centres. Worked callsign per target: `Q<digit><3 letters>` from a per-square pool of 40 synthetic stations (Q-prefixes are never allocated to amateur stations), giving natural repeats. Times uniform within the month (seconds resolution); 10 % of a station's QSOs clustered as same-square repeats. Mode FT8 with `ft8Share`, else FT4/SSB/CW. Locator omitted with `missingLocatorShare`, 6-char for 30 % of the rest.
- **Rationale**: Captures the two phenomena that matter (geographic clustering → far fewer distinct shots than QSOs; off-board/missing locator consumption) with few parameters.
- **Validation**: Statistical tests (T016) check shares ±2 pp on 25 × 12 × 300 records and monotone mean distance vs scale.

## R10 — Inputs

- **Decision**: CSV parsed by a small pipe-delimited parser (no quoting expected in the export; a field containing `|` is impossible for the listed columns; lines with wrong field count → reject `FIELD_COUNT`). `QsoDate` accepted as ISO-8601 with `Z` or offset (converted to UTC); without zone → reject `NO_TIMEZONE`. ADIF via `packages/adif-parser` streaming API, with station precedence per ARCHITECTURE §3.4 and `--adif-player` fallback (else reject `NO_STATION`).

## R11 — East-shifted region

- **Decision**: `central-europe-east-v1`: `west: 6, north: 53, cols: 10, rows: 10` (6°E–26°E, 43°N–53°N), satisfying `(west+180) % 2 === 0`. Mask generated by `npm run mask:generate -- --region central-europe-east-v1` (002); until present the simulator uses `all-eligible` and flags `maskFallback: true` in the manifest.
- **Rationale**: Prior exploratory finding (master spec §13) that an east-shifted board had better locator coverage; the 2-column shift is the smallest that tests it.

## R12 — Default-configuration decision process

- **Decision**: The report presents the full comparison; the recommendation states the criterion used by the club (e.g. "probability that at least one player clears the fleet in a month" and median player's expected destroyed machines) and is reviewed by the organisers. Adoption: new `config/rules/default.json` with bumped `rulesVersion`, ADR superseding/amending ADR-0006, affects only future games.
