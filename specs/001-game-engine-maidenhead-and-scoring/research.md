# Research: Game Engine — Maidenhead Mapping, QSO Eligibility and Scoring

Related ADRs: [0005 deterministic game replay](../../docs/decisions/0005-deterministic-game-replay.md),
[0006 game rule versioning](../../docs/decisions/0006-game-rule-versioning.md),
[0009 minimal dependencies](../../docs/decisions/0009-minimal-dependencies.md),
[0003 browser-side ADIF parsing](../../docs/decisions/0003-browser-side-adif-parsing.md) (shared normalisers run in the browser too).

## R1 — Square identity and edge inclusivity

- **Decision**: A 4-character locator denotes the square whose lower-left corner is computed per FR-105. A square is on-board iff its column/row indices are integers in `[0, cols)` / `[0, rows)`. The region's west/north edges are inclusive corners; east/south edges are exclusive.
- **Rationale**: Squares are discrete; comparing corners avoids floating-point boundary ambiguity (2°E/22°E, 43°N/53°N). Integer arithmetic only (region validation guarantees alignment).
- **Alternatives**: Point-in-rectangle on the square centre (equivalent but needs floats); using 6-char precision (irrelevant to play).

## R2 — Region validation including lower longitude bound

- **Decision**: Add `west ≥ −180` to the ARCHITECTURE §3.1 rule set (`(west+180) % 2 === 0` alone admits `west = −182`).
- **Rationale**: Prevents regions starting outside the Maidenhead grid. Reported as an ARCHITECTURE gap.

## R3 — Base callsign algorithm

- **Decision**: Split on `/`; drop designator segments (`P, M, MM, AM, QRP, QRPP, A, B`, single digit); pick the longest remaining segment, ties → last; if none remain the callsign is invalid.
- **Rationale**: Handles `EA8/G4ABC/P`, `G4ABC/M`, `DL/G4ABC`, `K1ABC/QRP` deterministically without a prefix database (dependency-free, ADR-0009).
- **Alternatives**: Country-prefix database (cty.dat) — heavy, licensing and update burden; exact string match — rejects legitimate portable operation.

## R4 — Band resolution

- **Decision**: Valid `BAND` wins; else derive from `FREQ` (MHz) using the ADIF 3.1 band-edge table for the supported list (FR-112); else `INVALID_BAND`. A `BAND`/`FREQ` disagreement keeps `BAND` (no rejection).
- **Rationale**: ADIF declares `BAND` the categorical field; loggers occasionally store inaccurate `FREQ`. Not rejecting avoids punishing logger quirks under the honour system.

## R5 — Fingerprint collision and locator preference

- **Decision**: Identity `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE`. On collision keep one record; locator = valid-over-missing, then alphabetically first upper-cased value; station details = source precedence `station_callsign` > `operator` > `assumed`, then alphabetically first full station callsign (`mergeDuplicate`). The D1 upsert in feature 003 applies the same rule (`CASE` expression).
- **Rationale**: "first stored wins" would make results depend on upload order, violating Constitution III.
- **Alternatives**: Treat collisions as distinct contacts (risks double counting); reject both (punitive).

## R6 — Total order

- **Decision**: `(qsoAt, workedCall, band, fingerprint)` ascending using ordinal (code-unit) string comparison; `qsoAt` is ISO `YYYY-MM-DDTHH:MM:SSZ` so string order = time order.
- **Rationale**: Matches ARCHITECTURE §3.5; `fingerprint` is unique per player, so the order is total. Locale-aware comparison is avoided (platform-dependent).

## R7 — Canonical serialisation and hashing

- **Decision**: `canonicalJson` = JSON with object keys sorted by code unit at every level, arrays in given order, no whitespace, integers only (engine never produces floats). `rulesHash = sha256Hex(canonicalJson(rules))`. SHA-256 is a ~80-line pure implementation tested against Web Crypto/Node vectors.
- **Rationale**: Byte-identical results across browser/Worker/Node; synchronous API keeps the engine free of async platform crypto.
- **Alternatives**: `crypto.subtle.digest` (async, platform API in the engine); third-party hash library (dependency).

## R8 — Engine and rules versioning

- **Decision**: `ENGINE_VERSION` semver constant. Patch/minor = no result change on any golden game; major = semantic change requiring a new ADR (ADR-0006). The engine supports exactly the majors in `SUPPORTED_ENGINE_MAJOR`; older majors are retained as frozen code paths if ever introduced. Completed games keep stored final standings; replay is verification.
- **Rationale**: Prevents silent reinterpretation of historic games.

## R9 — Ranking of zero-score players and display order

- **Decision**: `qsosToFinalScore` and `lastScoringAt` are `null` when score = 0 and compare equal; within a shared rank sort by callsign ascending for stable display; exclude `eligibleTotal = 0`.
- **Rationale**: Implements C-7 and keeps output deterministic.

## R10 — Property testing without a dependency

- **Decision**: Test helper `mulberry32` shuffle + batch splitter in `test/helpers/shuffle.ts`; 1,000 iterations in CI.
- **Alternatives**: fast-check (extra dev dependency; acceptable but unnecessary).

## Open items

None. Provisional numeric defaults are explored by `009-simulation-and-balancing`.
