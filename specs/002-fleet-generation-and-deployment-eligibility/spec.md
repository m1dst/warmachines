# Feature Specification: Fleet Generation and Deployment Eligibility

**Feature Branch**: `002-fleet-generation-and-deployment-eligibility`

**Created**: 2026-11-27

**Status**: Draft (clarified, planned)

**Input**: User description: "Versioned eligibility mask (generated from land fraction ≥ 0.5, historical FT8 activity as review evidence only, manual overrides with reasons, visual review report), deterministic seeded placement (straight, contiguous, in-mask, no overlap, optional no-touch), fails clearly if impossible, regeneration only before start, fleet commitment hash, fleet never exposed before reveal." Source: `WAR_MACHINES_SPEC.md` §4 (Deployment eligibility), §5 (Placement), §13.

## Clarifications

### Session 2026-11-27

- Q: Can players shoot on-board squares that are blocked for deployment? → A: Yes; they are always misses. The mask constrains placement only. (C-3)
- Q: Where may real historical club logs be used for activity evidence? → A: Only from the gitignored private data folder on an organiser's machine; committed fixtures are synthetic; any committed report contains only aggregate counts per square and no callsigns. (C-10)
- Q: Until when can a game's fleet be regenerated? → A: Only before the game starts and before any contact is attributed to it; afterwards the fleet, rules and mask snapshot are immutable. Imports for a month are accepted until month end + grace days, after which the game is finalised and may reveal its fleet. (C-1)
- Q: How is the land share of a square decided? → A: By uniformly sampling the square on a fixed 20 × 20 point lattice against public-domain land polygons; eligible iff at least 50% of samples are land.
- Q: What does "no-touch" mean? → A: No two machines may share an edge or a corner (8-neighbourhood). Disabled by default.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A legal, reproducible secret fleet for each game (Priority: P1)

When a monthly game is prepared, the system places the configured machines on deployable squares using a secret seed. The same seed, rules and mask always produce the same layout; impossible configurations fail with an explanation instead of producing an illegal board.

**Why this priority**: Without a legal fleet there is no game; reproducibility is required for audits and replay.

**Independent Test**: Generate layouts for thousands of seeds against the default and crafted masks; check legality, determinism and failure reporting.

**Acceptance Scenarios**:

1. **Given** the default rules and mask, **When** a fleet is generated for any seed, **Then** every machine occupies a straight horizontal or vertical run of exactly its length, entirely on deployable squares, with no two machines sharing a square.
2. **Given** the same seed, rules and mask, **When** generation runs twice (or on different platforms), **Then** the layouts are identical.
3. **Given** no-touch enabled, **When** a fleet is generated, **Then** no two machines share an edge or a corner.
4. **Given** a mask with fewer deployable squares than the fleet needs, or no straight run long enough for the longest machine, **When** generation runs, **Then** it fails with "placement impossible", naming the machine at the deepest step that could not be placed, the fleet's total length and the deployable-square count.
5. **Given** a tight but feasible mask (exactly one legal layout), **When** generation runs, **Then** that layout is found.

---

### User Story 2 - A reviewed, versioned deployment mask (Priority: P2)

A maintainer generates a candidate mask for a region from land coverage, sees historical FT8 activity as supporting evidence, applies manual overrides with written reasons, and reviews a visual report before committing a new mask version.

**Why this priority**: Defines where machines may hide; needed before the first real game but a default mask can be hand-reviewed once.

**Independent Test**: Run the generator on the default region with committed land data and a synthetic activity file; compare output and report against expectations; verify check mode detects drift.

**Acceptance Scenarios**:

1. **Given** a square that is 62% land, **When** the candidate mask is generated, **Then** it is deployable; a square that is 38% land is blocked.
2. **Given** a sea-majority square with heavy historical activity, **When** generated, **Then** it stays blocked and the report flags it as an evidence conflict for review.
3. **Given** an override that blocks a land square with reason "military range, keep clear of border", **When** generated, **Then** the square is blocked and the reason appears in the mask notes and report.
4. **Given** an override with an empty reason, **When** generated, **Then** generation fails naming the square.
5. **Given** the committed mask, **When** the generator runs in check mode with the same inputs, **Then** it reports no differences; after editing one flag by hand, check mode reports that square.
6. **Given** a generated mask, **When** the maintainer opens the review report, **Then** each of the 100 squares shows its land share, activity count, decision and reason on a map with coastlines and the board grid.
7. **Given** a mask that cannot host the configured fleet, **When** generated, **Then** generation fails clearly.

---

### User Story 3 - Players can trust that the hidden fleet was fixed in advance and stays hidden (Priority: P3)

At game creation a public commitment to the fleet is shown. Until the permitted reveal, no player can learn machine positions from any page, file or response. After a completed game is revealed, anyone can verify the layout against the commitment.

**Why this priority**: Fairness and trust; depends on US1.

**Independent Test**: Create a game, query every public/player-facing response and shipped file for secrets before reveal; complete and reveal; verify the commitment and that tampering is detected.

**Acceptance Scenarios**:

1. **Given** a newly created game, **When** its public information is viewed, **Then** a fleet commitment value is shown and no positions or seed.
2. **Given** an active game in which a player has hit two squares of a machine, **When** that player views their state, **Then** only their own hit and miss squares are shown, never the unhit squares.
3. **Given** a completed game with reveal enabled, **When** the fleet is requested, **Then** the layout and seed are returned and recomputing the commitment matches the published value.
4. **Given** a revealed layout with one square altered, **When** verified, **Then** verification fails.
5. **Given** a completed game with reveal disabled, **When** the fleet is requested, **Then** it is refused as not available.

---

### User Story 4 - Fleet regeneration only before the game starts (Priority: P4)

An organiser can regenerate a game's fleet (e.g. after changing the mask or rules) only while the game has not started and no contacts are attributed to it.

**Why this priority**: Operational safety; rarely used.

**Independent Test**: Evaluate the regeneration guard for before-start/after-start and with/without attributed contacts.

**Acceptance Scenarios**:

1. **Given** a scheduled game with no contacts, **When** regeneration is requested before its start, **Then** a new seed and layout replace the old ones and a new commitment is published.
2. **Given** a game whose start time has passed, **When** regeneration is requested, **Then** it is refused as locked.
3. **Given** a scheduled game with at least one attributed contact, **When** regeneration is requested, **Then** it is refused as locked.

### Edge Cases

- Machines of equal length are placed in their configured order (stable).
- A machine of length 1 has a single orientation (no duplicate candidates).
- A region larger or smaller than 10×10 (1–26 per side) works the same way.
- A fully deployable mask and a mask with a single long corridor are both handled.
- Squares with exactly 50.0% land samples are deployable (threshold inclusive).
- An override for a square label outside the region fails generation.
- Activity evidence file missing: report states "activity: not provided"; mask still generated.
- Two concurrent preparations of the same game must leave exactly one stored fleet whose commitment matches (persistence handled by `006-leaderboards-history-and-game-lifecycle`).
- Error messages and logs for placement failures never include a seed or partial layout of a real game.

## Requirements *(mandatory)*

### Functional Requirements

**Eligibility mask**

- **FR-201**: The system MUST represent deployment eligibility as a versioned mask per region: identifier, region identifier, integer version, one deployable/blocked flag per square, generation method description, generation time, and a note per square explaining its decision. Mask shape validation follows FR-127 of `001-game-engine-maidenhead-and-scoring`.
- **FR-202**: The candidate mask MUST mark a square deployable iff at least 50% of a fixed 20 × 20 lattice of sample points inside the square fall on land, using public-domain land polygons; the dataset name/version, sampling density and threshold MUST be recorded in the mask's method.
- **FR-203**: Historical FT8 activity (number of distinct club stations that worked the square in the evidence period) MUST be reported per square as review evidence only; it MUST NOT change any square's decision automatically.
- **FR-204**: Manual overrides MUST set a square deployable or blocked and MUST carry a non-empty reason; overrides are applied after the candidate decision; an override with a missing reason or an unknown square label MUST fail generation naming the offending entry.
- **FR-205**: Generation MUST produce a visual review report: a map of coastlines with the board grid and per-square marker (deployable, blocked, overridden), plus a table of every square with land share (%), activity count, candidate decision, final decision and reason; borderline squares (land share 40–60%) and evidence conflicts (blocked with activity ≥ 3 stations, or deployable with zero activity) MUST be highlighted.
- **FR-206**: Generation MUST be reproducible: identical inputs produce identical flags and notes; a check mode MUST compare a committed mask against regeneration and list every differing square.
- **FR-207**: A mask version referenced by any game MUST never be modified; changes require a new version. Each game keeps its own copy of the mask (snapshot) so later mask changes cannot affect it.
- **FR-208**: Mask generation MUST fail clearly if the resulting mask cannot host the configured default fleet (using FR-214 diagnostics).

**Placement**

- **FR-209**: Each machine MUST occupy a straight horizontal or vertical run of contiguous squares equal to its configured length.
- **FR-210**: Every occupied square MUST be on the board and deployable in the game's mask.
- **FR-211**: Machines MUST NOT overlap; when the game's no-touch rule is enabled, machines MUST NOT share an edge or a corner. No-touch is disabled by default.
- **FR-212**: Placement MUST be a deterministic function of (seed, rules fingerprint, mask identifier): identical inputs yield identical layouts on every supported platform.
- **FR-213**: Machines MUST be placed longest first (ties in configured order); for each machine every legal position given earlier placements MUST be a candidate, candidates tried in a seed-driven random order, with exhaustive backtracking so that a layout is returned iff at least one legal layout exists.
- **FR-214**: When no legal layout exists, generation MUST fail with error `FLEET_PLACEMENT_IMPOSSIBLE` stating the deployable-square count, the fleet's total length and the machine (type, length) at the deepest placement step that could not be satisfied in any branch; it MUST NOT return a partial layout.
- **FR-215**: Each game's seed MUST be 128 bits from a cryptographically secure random source; it MUST NOT be derived from time, game identifier or any guessable value.
- **FR-216**: All players in a game MUST face the same single layout.
- **FR-217**: Fleet regeneration MUST be allowed only when the current time is before the game start and no contact is attributed to the game; otherwise it MUST be refused with `FLEET_LOCKED`.

**Secrecy and verification**

- **FR-218**: At game creation the system MUST publish a fleet commitment = SHA-256 of the seed concatenated with the canonical serialisation of the layout.
- **FR-219**: Before reveal, machine squares, the seed and any value derived only from them (other than the commitment) MUST NOT appear in any public or player response, static asset, frontend bundle, log line or error message. A player's own state MAY include their own hit/miss squares and the identity of machines they destroyed.
- **FR-220**: The layout and seed MUST be revealed only for completed games whose rules enable reveal; anyone MUST then be able to verify the layout against the commitment; for completed games without reveal the request MUST be refused.
- **FR-221**: The committed default region and mask MUST support the default fleet, verified automatically on every change.

### Key Entities

- **Eligibility mask**: versioned per-region deployable flags with method and per-square notes.
- **Mask override**: square label, forced decision, reason.
- **Mask review evidence**: per square land share, activity count, candidate/final decision, flags (borderline, conflict).
- **Fleet seed**: secret 128-bit value per game.
- **Fleet layout**: ordered machines (ordinal, type, name, length, squares).
- **Fleet commitment**: public hash binding seed and layout.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-201**: 10,000 layouts for distinct seeds under the default rules and mask are 100% legal (straight, contiguous, deployable, non-overlapping).
- **SC-202**: For 1,000 seeds, layouts are identical across the server runtime and the organiser-tool runtime (the only places fleets are generated).
- **SC-203**: 100% of at least 20 crafted impossible configurations fail with the diagnostic and 100% of at least 10 crafted feasible-but-tight configurations succeed, each within 1 second.
- **SC-204**: Median generation time for the default fleet and mask is under 50 ms.
- **SC-205**: Across 10,000 seeds, every deployable square that belongs to at least one legal layout is occupied at least once.
- **SC-206**: A reviewer can read the decision and reason for 100% of squares from the review report alone.
- **SC-207**: The secrecy test suite finds 0 occurrences of unhit machine squares or seeds in responses, shipped files and logs for games in every pre-reveal state.
- **SC-208**: Commitment verification succeeds for 100% of revealed test games and fails for 100% of single-square alterations.

## Assumptions

- Natural Earth 1:10m land polygons (public domain) are accurate enough for 2° × 1° squares; area distortion of sampling in degree space within one square is < 1.5% and ignored.
- "Distinct club stations" in activity evidence are the players in the historical competition export (pipe-delimited CSV columns PartitionKey, QsoDate, Mode, BandTx, GridSquare, Callsign); only FT8 rows count.
- Game creation, storage and the reveal endpoint are implemented by `006-leaderboards-history-and-game-lifecycle`; organiser commands (prepare/regenerate) by `007-organiser-operations-and-data-recovery`; board rendering of revealed fleets by `005-game-board-and-member-experience`. This feature defines the rules and engine functions they call.
- Fleet composition is validated by FR-127 of `001-game-engine-maidenhead-and-scoring`; balancing is `009-simulation-and-balancing`.
