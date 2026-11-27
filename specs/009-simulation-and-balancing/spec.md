# Feature Specification: Simulation and Balancing

**Feature Branch**: `009-simulation-and-balancing`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "A reproducible simulator that replays historical (club CSV export, ADIF) or synthetic FT8 activity over thousands of seeded fleet placements, across QSO allowances (100/150/200/250), fleet presets (14-cell 2/2/3/3/4, 17-cell 2/3/3/4/5, 10-cell 2/2/2/2/2, … and custom), regions (default and an east-shifted alternative) and masks, reporting win/fleet-clear probability, expected hits and destroyed machines, distinct shots vs allowance, per-cell locator coverage, on-board fraction and land-cell availability per machine length; pseudonymised, reproducible, private by default; produces activity evidence for the eligibility mask and an aggregate report that informs the default configuration." (Master spec §5 provisional fleet, §6 allowance, §13 historical replay and balancing.)

## Clarifications

### Session 2026-11-27

- Q: Where may real club data be stored and what may be committed? → A: Real club data lives only in the gitignored `data/private/`; committed fixtures are synthetic; simulation outputs pseudonymise players and are written to the gitignored `simulation-output/` unless an aggregate report is explicitly exported (C-10).
- Q: Which rules does the simulator apply — a simplified model or the real game? → A: The real game rules from the shared engine (eligibility, earliest-N allowance in UTC order, one shot per distinct on-board square, hit/destroy scoring, ranking); any fast path must be proven equal to the engine.
- Q: Does a simulation result change the live default configuration automatically? → A: No. Findings are reported; a default change is a human decision recorded as a new rules version (ADR-0006) and only affects games created afterwards.
- Q: What does the club CSV export contain? → A: Pipe-delimited rows with columns `PartitionKey` (player callsign), `QsoDate` (ISO-8601 UTC), `Mode`, `BandTx`, `GridSquare` (worked station's locator) and `Callsign` (worked station).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Evaluate configurations against club history (Priority: P1) 🎯

The organiser places the club's competition export in the private data folder and runs the simulator with the default configuration grid. They receive a comparison of every combination of allowance, fleet, region and mask: how often players clear the fleet, how often anyone clears it in a month, expected hits, destroyed machines and scores, how many distinct shots players really get per allowance, and how well the board is covered.

**Why this priority**: The master spec forbids baking in 14 cells / 250 QSOs without fresh reproducible evidence; this is that evidence.

**Independent Test**: Run the simulator on a committed synthetic club-format CSV fixture (the hand-authored `hand-small.csv`, or the generated `club-export-small.csv` once User Story 3 exists) with 200 placements; verify all output files exist, every configuration in the grid has metrics, and no callsign appears in any output.

**Acceptance Scenarios**:

1. **Given** a club CSV export in `data/private/`, **When** the organiser runs the simulator with defaults, **Then** outputs for 4 allowances × 4 fleet presets × 2 regions × the default mask per region are written to a new run folder under `simulation-output/`.
2. **Given** malformed rows (bad date, unknown band, invalid callsign), **When** the run reads the file, **Then** they are skipped, counted by reason with line numbers (no values), and the run continues.
3. **Given** a configuration whose fleet cannot be placed on its mask, **When** the grid runs, **Then** that configuration is reported as infeasible and the others complete.
4. **Given** the results, **When** the organiser opens the summary, **Then** a single comparison table lists, per configuration, fleet-clear probability, probability that at least one player clears the fleet in a month, expected hits, expected destroyed machines, mean distinct shots and on-board fraction.
5. **Given** a real-data input file located inside the repository but outside the private data folder, **When** the simulator starts, **Then** it refuses to read it.

---

### User Story 2 - Reproducible and private by construction (Priority: P1)

Anyone re-running the same command on the same inputs and seed obtains byte-identical outputs on any platform. Players appear only as P01, P02, …; no player or worked callsign appears in any output; outputs stay in the gitignored output folder.

**Why this priority**: Reproducibility is required for balancing decisions to be trusted (Constitution III spirit) and privacy is mandated by C-10.

**Independent Test**: Run the same synthetic simulation twice (and on two operating systems in CI); file digests are identical; a scan of all outputs finds none of the input callsigns.

**Acceptance Scenarios**:

1. **Given** identical inputs, parameters and seed, **When** the simulation runs twice, **Then** every output file is byte-identical.
2. **Given** a different seed, **When** it runs, **Then** placement-dependent metrics differ while input-only metrics (coverage, distinct shots) are unchanged.
3. **Given** any run, **When** outputs are scanned, **Then** no player or worked callsign from the inputs appears; players are labelled P01…Pnn.
4. **Given** the pseudonym-map option, **When** the run completes, **Then** the mapping is written only inside the private data folder.
5. **Given** the run manifest, **When** inspected, **Then** it lists engine and rules versions, all parameters, the seed and content digests of inputs (no file paths beyond base names).

---

### User Story 3 - Work without real data using a synthetic generator (Priority: P2)

A developer or a club without historical logs generates realistic synthetic activity from a seed: stations living mostly in populous land squares, working other squares with a probability that decays with distance, a realistic share of non-FT8 modes and missing locators.

**Why this priority**: Enables CI tests, committed fixtures, local demo data and balancing before a club has history.

**Independent Test**: Generate synthetic data twice with the same seed (identical bytes); verify the share of FT8 and missing-locator records match the parameters within ±2 percentage points and mean contact distance decreases when the decay scale is reduced.

**Acceptance Scenarios**:

1. **Given** a seed and parameters, **When** synthetic data is generated, **Then** it is identical on every run and platform.
2. **Given** generated data, **When** written as a club-format CSV, ADIF file or local demo dataset, **Then** each loads through the same input paths as real data.
3. **Given** the committed synthetic fixtures, **When** regenerated with their recorded seeds, **Then** they are byte-identical to the committed files.
4. **Given** generated worked callsigns, **When** inspected, **Then** they use a format that cannot belong to a real station.

---

### User Story 4 - Use ADIF logs as input (Priority: P2)

The organiser points the simulator at one or more ADIF files or directories (e.g. members' logs supplied with permission) instead of, or in addition to, the CSV export.

**Why this priority**: Not every club has a CSV export; ADIF is universal.

**Independent Test**: Simulate the committed synthetic ADIF fixture and the equivalent synthetic CSV; per-configuration metrics are identical.

**Acceptance Scenarios**:

1. **Given** a directory of `.adi`/`.adif` files, **When** used as input, **Then** all files are read recursively, parsed with the product's ADIF rules, and the station identity is taken from the log (or from an explicit fallback option when the log omits it).
2. **Given** the same QSOs in CSV and ADIF form, **When** simulated with the same seed, **Then** results are identical.

---

### User Story 5 - Publish the finding that informs the default configuration (Priority: P2)

The organiser exports an aggregate-only report and the project records, in `docs/SIMULATION_REPORT.md`, the comparison and the recommended default allowance, fleet, region and mask with rationale, caveats and exact reproduction instructions — without any callsign.

**Why this priority**: The master spec requires the default to be chosen from fresh reproducible tests; the decision must be documented.

**Independent Test**: Export the aggregate report from a synthetic run; it contains configuration-level figures only, suppresses per-cell player counts below 3, and the export is refused if any input callsign would appear.

**Acceptance Scenarios**:

1. **Given** a completed run, **When** the organiser explicitly exports the aggregate report to a path, **Then** only configuration-level aggregates, coverage maps and availability figures are written, with small per-cell player counts shown as "<3".
2. **Given** an export whose text would contain any input callsign, **When** export is attempted, **Then** it is refused with a message and nothing is written.
3. **Given** `docs/SIMULATION_REPORT.md`, **When** reviewed, **Then** it states the data sources (synthetic and/or authorised real data in aggregate), the grid, placements per configuration (≥ 1000), the comparison table, the recommendation with rationale and caveats, and the command, seed and input digests needed to reproduce it.

---

### User Story 6 - Activity evidence for the eligibility mask (Priority: P3)

The simulator writes per-cell activity evidence (how many distinct worked stations were located in each square and how many distinct club players worked it) which the mask generation command consumes as review evidence.

**Why this priority**: Improves mask review; the mask's land rule remains primary.

**Independent Test**: Run on synthetic data; the activity evidence file has one entry per board cell per region, with counts and no callsigns, and mask generation accepts it.

**Acceptance Scenarios**:

1. **Given** a run, **When** it completes, **Then** an activity evidence file per region lists, for each cell, the number of distinct club stations that worked into it, distinct worked stations located in it and contact count.
2. **Given** the evidence, **When** mask generation consumes it, **Then** it is shown in review metadata and never makes a sea-majority cell eligible on its own.

### Edge Cases

- Empty input or no FT8 QSOs in range: run completes with zero-activity metrics and a warning.
- Player-month with fewer eligible QSOs than the allowance: all are consumed; reported in "fraction reaching allowance".
- Same-second duplicate contacts and repeated squares: handled exactly as the game does (fingerprint collapse; duplicate square = no shot).
- Contacts outside the month range filter: ignored and counted.
- Locator of 6/8 characters: first four used after full validation; invalid → missing locator.
- Mixed-case modes (`ft8`, `MFSK`+`FT8` in ADIF): normalised as in the game; FT4 never counts.
- Players active in only some months: win probability computed over the months they played.
- Ties in ranking: shared rank; win share split equally among tied leaders.
- Region with fewer than 10×10 cells or custom mask file: validated; invalid → exit before reading data.
- Very large inputs (≥ 1 million rows): processed in a streaming fashion with progress; memory stays bounded by per-player-month summaries.
- Output folder not gitignored (custom path): refused.

## Requirements *(mandatory)*

### Functional Requirements

**Inputs**

- **FR-901**: The simulator MUST read the club CSV export: pipe-delimited, header row, columns located by header name (`PartitionKey` = player callsign, `QsoDate` = ISO-8601 UTC — timestamps without an explicit UTC designator or offset are rejected, `Mode`, `BandTx`, `GridSquare` = worked station locator, possibly empty, `Callsign` = worked station); extra columns ignored; malformed rows skipped and counted by reason with line numbers but without field values.
- **FR-902**: The simulator MUST read ADIF files and directories (recursively, `.adi`/`.adif`) using the product's ADIF parsing rules; station identity MUST follow the game's precedence (station callsign, operator) with an explicit fallback option for logs lacking both.
- **FR-903**: The simulator MUST accept the synthetic generator (FR-923) as an input source.
- **FR-904**: The simulator MUST refuse to read non-synthetic input files located inside the repository unless they are inside `data/private/`; committed synthetic fixtures under `tests/fixtures/synthetic/` are allowed.
- **FR-905**: Normalisation, eligibility (FT8 rules, band validity, worked-callsign validity, UTC calendar months), earliest-N allowance with stable ordering, shot rules, scoring and ranking MUST be those of the shared game engine; the CSV `PartitionKey` is the trusted station identity.

**Parameters**

- **FR-906**: Allowances MUST be configurable as a list of integers 1–1000 (default 100, 150, 200, 250).
- **FR-907**: Fleets MUST be selectable from presets — `classic-14` (2/2/3/3/4, default), `research-17` (2/3/3/4/5), `compact-10` (2/2/2/2/2), `light-12` (2/2/2/3/3) — and custom length lists (1–10 machines, lengths 1–10).
- **FR-908**: Regions MUST include `central-europe-v1` (2°E–22°E, 43°N–53°N, default) and the east-shifted `central-europe-east-v1` (6°E–26°E, 43°N–53°N), plus custom region definitions validated by the game's region rules.
- **FR-909**: Masks MUST be selectable per region from committed masks, a mask file, or an all-eligible comparison mask; when a region has no committed mask, the run MUST use the all-eligible mask and flag the fallback in the run manifest and summary.
- **FR-910**: The number of placements per configuration (default 1000, maximum 100,000), the master seed (default `wm-sim-v1`), an optional month range and the optional no-touch placement rule MUST be configurable.
- **FR-911**: The configuration grid MUST be the cartesian product of allowances × fleets × regions × masks; infeasible fleet/mask combinations MUST be reported and skipped without failing the run.
- **FR-912**: Each placement MUST obey the game's placement rules and be shared by all players in the simulated month; placement seeds MUST be derived deterministically from the master seed, fleet, region, mask, no-touch flag, month and placement index — the same placements are used for every allowance so allowances are compared on identical fleets.

**Metrics and outputs**

- **FR-913**: Per configuration the outputs MUST include: fleet-clear probability per player-month; probability that at least one player clears the fleet in a month; win probability per pseudonymised player (split equally among tied leaders); expected and nearest-rank percentile (p10/p50/p90) hits, machines destroyed and score.
- **FR-914**: The outputs MUST include the distribution of distinct shots versus allowance (mean, p10/p50/p90 of distinct shots and consumed QSOs per player-month; distinct shots ÷ allowance; fraction of player-months reaching the allowance).
- **FR-915**: The outputs MUST include, per allowance and region, per-cell locator coverage (fraction of player-months shooting each cell, distinct players per cell) and the on-board, out-of-board and missing-locator fractions of consumed QSOs.
- **FR-916**: The outputs MUST include, per region × mask × machine length, the number of eligible cells, the number of legal placements, and per-cell occupancy probability across sampled placements.
- **FR-917**: Each run MUST write machine-readable JSON (all metrics), CSV tables (configurations, players, cells, availability, rejects) and a Markdown summary with a single configuration comparison table.
- **FR-918**: Players MUST be pseudonymised as `P01`…`Pnn` (ordered by descending eligible QSO volume, ties broken by a keyed hash); no player or worked callsign may appear in any output; a pseudonym map MAY be written only on request and only inside `data/private/`.
- **FR-919**: Outputs MUST be written to a run folder under the gitignored `simulation-output/` named by a deterministic run identifier derived from inputs and parameters; custom output folders inside the repository MUST be gitignored or the run is refused.
- **FR-920**: Identical inputs, parameters and seed MUST produce byte-identical output files on every platform; outputs MUST NOT contain wall-clock times or absolute paths.
- **FR-921**: A run manifest MUST record engine version, rules version, all parameters, the seed, input base names with content digests, and row counts read, accepted and rejected.
- **FR-922**: An explicit export option MUST write an aggregate-only Markdown report to a chosen path: configuration-level figures, coverage and availability only; per-cell distinct-player counts below 3 shown as "<3"; refused (nothing written) if any input callsign appears in the text.

**Synthetic generator and fixtures**

- **FR-923**: The synthetic generator MUST be seeded and deterministic, with parameters for station count (default 25), months (default 12) and start month, mean QSOs per station-month (default 300), FT8 share (default 0.9), missing-locator share (default 0.1) and distance-decay scale (default 1500 km); home squares MUST be weighted toward populous land squares in and around the region; worked squares MUST be weighted by square weight × distance decay from the station's home square; worked callsigns MUST use a format that cannot be a real allocated callsign.
- **FR-924**: The generator MUST write club-format CSV, ADIF, and a local demo dataset loadable by the development environment; committed fixtures in `tests/fixtures/synthetic/` MUST record their seed and parameters and regenerate byte-identically.

**Evidence and reporting**

- **FR-925**: Each run MUST write per-region activity evidence (per cell: number of distinct club stations with an FT8 contact into the cell — the same activity measure mask generation uses — plus distinct worked stations located in the cell and contact count) without callsigns, in a file that `npm run mask:generate` accepts as its activity input; mask generation MUST treat it as review evidence only.
- **FR-926**: `docs/SIMULATION_REPORT.md` MUST present aggregate findings (synthetic and, where authorised, real data), the configuration grid, ≥ 1000 placements per configuration, the comparison table, the recommended default allowance/fleet/region/mask with rationale and caveats, and reproduction instructions (command, seed, input digests); it MUST contain no callsigns; adopting a new default MUST be done through a new rules version and ADR, never by the simulator.
- **FR-927**: The simulator MUST show progress and complete the default grid (4 allowances × 4 fleets × 2 regions × 1 mask, 1000 placements) over 25 players × 12 months within 10 minutes on a typical laptop.
- **FR-928**: Invalid parameters or missing inputs MUST be reported with a clear message and exit status 2 before any data is processed.

### Key Entities

- **QSO record (simulation input)**: player (station), UTC time, mode, band, worked callsign, worked locator (optional), source line.
- **Player-month**: one player's eligible activity in one UTC month; the unit over which allowance and shots apply.
- **Configuration**: allowance × fleet × region × mask (+ no-touch flag).
- **Placement**: one seeded fleet layout for one configuration and month.
- **Run**: inputs, parameters, seed, run identifier and all outputs.
- **Activity evidence**: per-cell aggregate activity counts for a region.
- **Aggregate report**: exportable, configuration-level summary without per-player rows.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-901**: 100% of repeated runs with identical inputs and seed produce byte-identical outputs, including across two operating systems.
- **SC-902**: 0 input callsigns appear in any output file or exported report across the test suite.
- **SC-903**: The default grid over 25 players × 12 months with 1000 placements completes in ≤ 10 minutes.
- **SC-904**: For sampled player-months and placements, simulated score, hits, destroyed machines, distinct shots and rank equal the shared engine's results in 100% of cases.
- **SC-905**: An organiser obtains a comparison of all 16 default-grid configurations per region from a single command.
- **SC-906**: `docs/SIMULATION_REPORT.md` contains a recommendation backed by ≥ 1000 placements per configuration and instructions that reproduce its figures exactly.
- **SC-907**: Regenerating each committed synthetic fixture from its recorded seed yields identical bytes.

## Assumptions

- The engine (001), fleet placement and masks (002), ADIF parsing (003) and normalisation (`packages/shared`) exist and are reused unchanged.
- The `central-europe-east-v1` region file and its land mask are created via the mask generation command of 002-fleet-generation-and-deployment-eligibility; until then the east region runs with the all-eligible mask and is flagged as such.
- Populous-square weights for synthetic home locations are a coarse, hand-maintained synthetic table (no personal data), documented as an approximation.
- "Typical laptop" = 4 cores, 8 GB RAM, Node ≥ 22; single-threaded execution keeps results deterministic.
- Real-data figures enter the committed report only in aggregate and only with the club's permission.
