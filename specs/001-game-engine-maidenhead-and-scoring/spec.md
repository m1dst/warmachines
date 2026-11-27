# Feature Specification: Game Engine — Maidenhead Mapping, QSO Eligibility and Scoring

**Feature Branch**: `001-game-engine-maidenhead-and-scoring`

**Created**: 2026-11-27

**Status**: Draft (clarified, planned)

**Input**: User description: "Maidenhead validation/mapping (all 100 cells, boundaries, 4/6/8 chars, worked vs own locator), region definition/validation, QSO eligibility & normalisation (FT8 mode rules, bands, station identity), fingerprinting/dedup, chronological first-N allowance with stable tie-breaks, shots/hits/destroyed scoring, counters, achievements, ranking tie-breakers, deterministic replay & frozen rules reproducibility." Source: `WAR_MACHINES_SPEC.md` §4, §6, §7 (reconciliation), §13.

## Clarifications

### Session 2026-11-27

- Q: Which station identity is used to decide whether a logged contact belongs to the player? → A: The log's station callsign, else the operator callsign, else a trust-based fallback marked "assumed". Matching compares base callsigns (prefix/suffix designators such as `EA8/`, `/P`, `/M`, `/QRP` removed) against the player's callsign and approved aliases. (C-2)
- Q: Can a player shoot an on-board square that is blocked for machine deployment? → A: Yes; it is always a miss. The eligibility mask constrains placement only. (C-3)
- Q: How are two contacts with the same station, worked callsign, band, mode and exact same second treated? → A: They collapse to one contact; identity is `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE`. (C-4)
- Q: Which logged modes count as FT8? → A: `MODE=FT8`; legacy `MODE=MFSK` with `SUBMODE=FT8`. `MFSK` without submode, `FT4` and all other modes are not FT8. (C-6)
- Q (revised 2026-11-27): Which modes count? → A: Configurable per game in the rules snapshot (`modes`: `"all"` or a list); new games default to `"all"`. The normalised mode is the upper-cased ADIF `MODE`, except `MFSK` with a `SUBMODE` takes the submode (`MFSK/FT8` is `FT8`). A snapshot without `modes` means FT8 only, so older games replay unchanged. (C-6 revised, ADR-0014)
- Q: How are ties and non-participants handled in ranking? → A: Players with zero eligible contacts are not ranked. Players with identical ranking keys share a rank (competition ranking 1, 1, 3). Zero-score players compare equal on the last two tie-breakers. (C-7)
- Q: How is a logged time with only hours and minutes interpreted? → A: Seconds are taken as 00. (C-8)
- Q: When two collapsed duplicates carry different contacted locators, which is kept? → A: Deterministically: a valid locator beats a missing/invalid one; among valid locators the alphabetically first (upper-cased) wins. This keeps results independent of upload order.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Contacted locator lands on the exact board square (Priority: P1)

A player's FT8 contact with a station in locator `JO31` must reveal board square C2 on the default board; a contact with a station outside the board reveals nothing. Organisers can define a different board region provided it aligns with 4-character locator squares.

**Why this priority**: Every shot depends on correct geography; a wrong mapping invalidates the whole competition.

**Independent Test**: Feed every 4/6/8-character locator of the 100 default squares, the five reference examples and boundary locators to the mapping function and compare with the expected labels.

**Acceptance Scenarios**:

1. **Given** the default region, **When** locators `JO20`, `JO31`, `JO40`, `JN58`, `JN69` are mapped, **Then** they yield B3, C2, D3, E5, F4 respectively.
2. **Given** the default region, **When** each of the 100 board squares is converted to its locator and back, **Then** the same square is returned every time.
3. **Given** `jo31ab`, `JO31AB12` and `JO31`, **When** mapped, **Then** all yield C2 (first four characters used, case-insensitive).
4. **Given** `JO3`, `JO31A`, `JO31ABC`, `JS31`, `JO31AZ`, an empty value, **When** validated, **Then** each is invalid and yields no square.
5. **Given** locators just outside each edge of the default region (`JN05` west of 2°E, `KN15` east of 22°E, `JO23` north of 53°N, `JN22` south of 43°N), **When** mapped, **Then** each is valid but off-board.
6. **Given** a region whose western edge is not a multiple of 2° from 180°W, or whose rows/columns are outside 1–26, **When** the region is validated, **Then** it is rejected with a specific reason.

---

### User Story 2 - Only the earliest eligible FT8 contacts count (Priority: P2)

A player uploads logs (possibly several times, out of order, with duplicates). The system decides which contacts are eligible FT8 contacts for the month, collapses duplicates, and counts only the earliest N (the game's QSO allowance) in UTC order, whatever the upload order.

**Why this priority**: The allowance is the core fairness rule; it must be correct before scoring is meaningful.

**Independent Test**: Provide synthetic contact sets with mixed modes, bands, months, station identities, duplicates and identical timestamps; check the eligible set, the consumed first-N list and the rejection reasons, under random input permutations.

**Acceptance Scenarios**:

1. **Given** contacts logged as FT8, MFSK+FT8, MFSK (no submode), FT4 and SSB, **When** eligibility is evaluated, **Then** only the first two are FT8 and the others are rejected as not FT8.
2. **Given** an eligible contact with a missing locator and one with an off-board locator, **When** the allowance is computed, **Then** both consume allowance under a rules snapshot without `locatorRequired`; with `locatorRequired: true` (the default for games created from 2026-11-27) the contact without a valid locator is ignored and uses no allowance, while the off-board one still does (ADR-0014).
3. **Given** an allowance of 3 and 5 stored eligible contacts (the earliest 3 consumed), **When** a contact earlier than all of them is added, **Then** it becomes the first consumed contact and the previously third one is no longer consumed.
4. **Given** two contacts with the identical second, **When** ordered, **Then** they are ordered by worked callsign, then band, then contact identity, identically for every input order.
5. **Given** the same contact present twice (same station, worked callsign, second, band, mode), **When** evaluated, **Then** it counts once.
6. **Given** a log whose station callsign is `EA8/G4ABC/P` and a player `G4ABC`, **When** identity is checked, **Then** the contact belongs to the player; a station callsign `M0XYZ` that is neither the player nor an approved alias is rejected as station mismatch.
7. **Given** a contact with no station callsign and no operator, **When** evaluated, **Then** it is accepted under the trust-based fallback and flagged as assumed.
8. **Given** a time `1234` on `20261105`, **When** normalised, **Then** the contact time is 2026-11-05 12:34:00 UTC.
9. **Given** a contact at exactly the first second of the next month, **When** evaluated for this month's game, **Then** it is outside the game window.
10. **Given** a contact record carrying both the contacted station's locator and the operator's own locator, **When** the contact is normalised, **Then** only the contacted station's locator is retained for the shot square.

---

### User Story 3 - Shots, hits and destroyed machines are scored once (Priority: P3)

For each consumed contact in order, the system classifies it (missing locator, out of board, repeated square, or a new shot) and awards hit points and destruction bonuses exactly once, producing counters and achievements the player can see.

**Why this priority**: Scoring turns eligible contacts into game outcomes; depends on US1 and US2 semantics but is testable with hand-built inputs.

**Independent Test**: Given a fixed fleet and a hand-written ordered list of consumed contacts, compare the computed score, counters, per-square outcomes and achievements with expected values.

**Acceptance Scenarios**:

1. **Given** a contact in a square occupied by a machine, **When** scored, **Then** it is a hit worth the configured hit points (default 1).
2. **Given** a second contact in the same square on another band, **When** scored, **Then** it consumes allowance, counts as a repeated square and adds 0 points.
3. **Given** the last unhit square of a machine is hit, **When** scored, **Then** the machine is destroyed and the destruction bonus (default 5) is added once.
4. **Given** a contact in a mask-blocked on-board square, **When** scored, **Then** it is a miss.
5. **Given** a player who destroys a first, a third and finally all machines, **When** results are produced, **Then** the achievements first-destroyed, three-destroyed and fleet-destroyed are recorded with the contact time at which each was earned.
6. **Given** contacts in the previous month's game, **When** this month's game is scored, **Then** they have no effect (shot history and allowance are per game).

---

### User Story 4 - Monthly ranking with deterministic tie-breakers (Priority: P4)

The leaderboard orders players by score, then machines destroyed, then hit squares, then fewer contacts needed to reach their final score, then the earlier last scoring contact. Exact ties share a rank.

**Why this priority**: Needed for a winner, but scoring results can be shown without ranking.

**Independent Test**: Rank crafted result sets that exercise each tie-breaker and exact ties.

**Acceptance Scenarios**:

1. **Given** two players with equal score, **When** ranked, **Then** the one with more destroyed machines ranks higher; if still equal, more hits; then fewer contacts to final score; then earlier last scoring contact.
2. **Given** three players with identical keys followed by one lower, **When** ranked, **Then** ranks are 1, 1, 1, 4.
3. **Given** two zero-score players with different contact counts, **When** ranked, **Then** they share a rank.
4. **Given** a player with zero eligible contacts, **When** the ranking is produced, **Then** the player does not appear.

---

### User Story 5 - Results are reproducible forever (Priority: P5)

An organiser can replay any game — current or completed years later — from the stored contacts, the game's frozen rules and its fleet, and obtain exactly the same results. Rule sets are validated and fingerprinted so a later configuration change can never alter a past game.

**Why this priority**: Underpins trust, disputes and immutability; it is a property verified across all other stories.

**Independent Test**: Replay golden fixture games and compare byte-for-byte; permute and re-batch inputs; validate malformed rule sets.

**Acceptance Scenarios**:

1. **Given** a stored golden game (contacts, rules, fleet, expected results), **When** replayed by the current engine, **Then** the serialised results are byte-identical to the stored expectation.
2. **Given** the same contacts split into different batches and shuffled, **When** replayed, **Then** results are byte-identical.
3. **Given** a rule set with a negative allowance, duplicate machine types, a machine longer than the board, or a mask whose size does not match the region, **When** validated, **Then** it is rejected listing every violation.
4. **Given** two rule sets differing only in key order, **When** fingerprinted, **Then** their fingerprints are equal; changing any value changes the fingerprint.
5. **Given** a rule set recorded with an engine major version the current engine does not support, **When** replay is requested, **Then** replay fails with an explicit unsupported-version error instead of computing different results.

### Edge Cases

- Locators on exact region edges: the western edge square (lower-left corner at 2°E) is on-board; the square whose lower-left corner is at 22°E is off-board; the square with lower-left latitude 52°N is row 1; the square with lower-left latitude 43°N is row 10; 42°N is off-board.
- Field transitions within the board (e.g. `JN99`→`KN09`, `JN19`→`JO10`, `JN59`→`JO50`) map to adjacent squares.
- Regions in the southern/western hemispheres (negative longitudes/latitudes) map correctly.
- Locator with surrounding whitespace or lower case is accepted; locator with internal spaces is invalid.
- Contact on 1 January 00:00:00 UTC belongs to January; 31 December 23:59:59 belongs to December.
- Invalid calendar date (e.g. 20260230) or time (2460, 1261) is rejected as invalid date/time.
- Band missing but frequency present derives the band; band present but unknown with valid frequency derives from frequency; both invalid rejects.
- Worked callsign equal to the player's own callsign is still a valid worked callsign (no special rule).
- Allowance larger than the number of eligible contacts: all are consumed; remaining = allowance − consumed.
- A hit on a machine already destroyed cannot occur (each square shot once), but repeated-square contacts on destroyed machines add nothing.
- Collapsed duplicates with different locators resolve by the deterministic preference in Clarifications.
- Station callsign present but invalid (e.g. `???`) is treated as a mismatch, not as absent.

## Requirements *(mandatory)*

### Functional Requirements

**Region and Maidenhead mapping**

- **FR-101**: A board region MUST be defined by identifier, name, western edge longitude, northern edge latitude, column count and row count, and MUST be validated: western edge and northern edge are whole degrees; the western edge is ≥ 180°W and an even number of degrees east of 180°W; 1 ≤ columns, rows ≤ 26; the eastern edge (west + 2° × columns) ≤ 180°E; the southern edge (north − rows) ≥ 90°S; north ≤ 90°N. Each violation MUST be reported with a specific reason.
- **FR-102**: The default region MUST be `central-europe-v1`: 2°E–22°E, 43°N–53°N, 10 × 10 squares.
- **FR-103**: Board squares MUST be labelled by column letter (A… west→east) followed by row number (1… north→south), e.g. `B3`.
- **FR-104**: A locator MUST be accepted only if, after trimming surrounding whitespace and ignoring case, it is a 4-, 6- or 8-character Maidenhead locator (field letters A–R, square digits 0–9, subsquare letters A–X, extended digits 0–9). Anything else is invalid.
- **FR-105**: A valid locator MUST map using its first four characters: lower-left longitude = 20 × field-letter index − 180 + 2 × first digit; lower-left latitude = 10 × second field-letter index − 90 + second digit; column = (longitude − west) / 2; row = north − latitude − 1. The locator is on-board iff 0 ≤ column < columns and 0 ≤ row < rows.
- **FR-106**: Mapping MUST reproduce the reference table (`JO20`→B3, `JO31`→C2, `JO40`→D3, `JN58`→E5, `JN69`→F4) and MUST round-trip all squares of any valid region (square → 4-character locator → same square).
- **FR-107**: The system MUST convert a board square to its 4-character locator and geographic bounds (west, south, east, north) for display and help.
- **FR-108**: The shot square MUST be derived only from the contacted station's locator; the operator's own locator MUST never be used.

**Normalisation and eligibility**

- **FR-109**: Callsigns MUST be normalised by trimming and upper-casing; a callsign is valid only if it is 3–20 characters of letters, digits and `/`, with no empty segments, and its base callsign contains at least one letter and one digit. The base callsign MUST be derived by removing designator segments (`P`, `M`, `MM`, `AM`, `QRP`, `QRPP`, `A`, `B`, single digits) and choosing the longest remaining segment (ties: the last one).
- **FR-110**: Contact date/time MUST be read as UTC from an 8-digit date and a 4- or 6-digit time; a 4-digit time means seconds = 00 (C-8). Impossible dates/times MUST be rejected as invalid date/time.
- **FR-111** (revised 2026-11-27): Mode MUST be normalised to the upper-cased ADIF `MODE`, or to the `SUBMODE` when `MODE` is `MFSK` and a submode is present (so `MFSK`/`FT8` is `FT8`); empty or malformed modes are rejected. A QSO counts only if its normalised mode is allowed by the game's rules `modes` (`"all"` or a list); a rules snapshot without `modes` allows only `FT8` (C-6 revised, ADR-0014).
- **FR-112**: Band MUST be the logged band if it is a supported amateur band; otherwise it MUST be derived from the logged frequency using the supported band plan; if neither yields a supported band the contact is rejected as invalid band. Supported bands: 2190m, 630m, 160m, 80m, 60m, 40m, 30m, 20m, 17m, 15m, 12m, 10m, 6m, 4m, 2m, 1.25m, 70cm, 23cm.
- **FR-113**: Station identity MUST be the station callsign if present, else the operator callsign, else "assumed" (the player's callsign, flagged as assumed) (C-2). The contact belongs to the player iff the station's base callsign equals the player's callsign or an approved alias; an assumed station always belongs.
- **FR-114**: A contact MUST be an eligible FT8 contact for a game iff its UTC time is within [game start, game end), it is FT8, its worked callsign is valid, its band is supported and its station belongs to the player. Locator validity MUST NOT affect eligibility. Every rejection MUST carry exactly one reason from: `NOT_FT8`, `INVALID_CALL`, `INVALID_DATETIME`, `INVALID_BAND`, `STATION_MISMATCH`, `OUTSIDE_GAME_WINDOW` (checked in that order).
- **FR-115**: Each normalised contact MUST have the identity `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE` (station base callsign, full normalised worked callsign, UTC second, band, mode). Contacts with equal identity MUST collapse to one (C-4), keeping the locator chosen by the deterministic preference in Clarifications and, for the stored station details, the station source precedence station callsign > operator > assumed, then the alphabetically first full station callsign.

**Allowance and scoring**

- **FR-116**: Eligible contacts MUST be ordered by (UTC time, worked callsign, band, identity) ascending — a total order independent of input order.
- **FR-117**: The first `qsoAllowance` eligible contacts in that order MUST be consumed; all of them consume allowance regardless of locator or board position. Adding an earlier contact MUST re-derive the consumed set.
- **FR-111a** (2026-11-27): Rules MAY carry `bands` (`"all"` or a list of ADIF bands such as `["20m"]`); absent means all bands. A contact counts only if its band is allowed, checked with the mode rule before the allowance cap, in the browser preview, on import (`BAND_NOT_ALLOWED`) and in scoring (ADR-0014).
- **FR-118a** (2026-11-27): When the rules set `locatorRequired: true`, eligible contacts without a valid locator MUST be excluded before the allowance is applied (no shot, no allowance used) and reported in the missing-locator counter; when the field is absent or false they consume allowance as before (ADR-0014).
- **FR-118**: Each consumed contact MUST be classified in order as exactly one of: missing/invalid locator; out of board; repeated square (square already shot in this game by this player); or shot. A shot is a miss or a hit.
- **FR-119**: A shot on a mask-blocked on-board square MUST be a miss (C-3).
- **FR-120**: A hit MUST add `hitPoints` once per machine square; completing all squares of a machine MUST add `destroyBonus` once.
- **FR-121**: Results per player per game MUST include: score, hits, machines destroyed, unique shots, consumed, eligible total, remaining allowance, counters (missing locator, out of board, repeated square, on-board valid = shots + repeated), contacts-to-final-score (1-based index of the last score-changing consumed contact; none if score 0), last scoring contact time (none if score 0), per-square outcomes (square, hit/miss, contact time) and destroyed machines (type, time).
- **FR-122**: Achievements `first_destroyed`, `three_destroyed`, `fleet_destroyed` MUST be awarded when the respective destroyed-machine count is first reached, with the contact time; achievements MUST NOT affect ranking.
- **FR-123**: Shot history and allowance MUST be scoped to one player in one game; contacts of other games MUST have no effect.

**Ranking**

- **FR-124**: Players MUST be ranked by score ↓, machines destroyed ↓, hits ↓, contacts-to-final-score ↑, last scoring contact time ↑.
- **FR-125**: Players with identical keys MUST share a rank using competition ranking (1, 1, 3); zero-score players MUST compare equal on the last two keys; players with zero eligible contacts MUST be excluded (C-7). Within a shared rank, display order MUST be by callsign ascending.

**Rules, determinism and replay**

- **FR-126**: Given the same contacts, rules and fleet, results MUST be byte-identical in canonical serialised form regardless of input order, batch boundaries or platform.
- **FR-127**: A rule set MUST be validated: semantic `rulesVersion`/`engineVersion`; `qsoAllowance` integer 1–1000; fleet of 1–10 machines with unique types, non-empty names and integer lengths 1–max(columns, rows); `hitPoints` and `destroyBonus` integers 0–1000; `noTouch` boolean; `submissionGraceDays` integer 0–14; `revealFleetOnCompletion` boolean; a valid region (FR-101); a mask whose region id and dimensions match the region and whose flags are only eligible/blocked. All violations MUST be reported together.
- **FR-128**: A rule set MUST have a fingerprint equal to the SHA-256 of its canonical serialisation (keys sorted, no insignificant whitespace); key order MUST NOT affect it.
- **FR-129**: Every result MUST record the engine version; replaying a rule set whose engine major version is unsupported MUST fail with `UNSUPPORTED_ENGINE_VERSION`.
- **FR-130**: A maintained set of golden games MUST be replayed by every engine release and MUST match their stored expected results byte-for-byte; a mismatch blocks release.
- **FR-131**: Engine computations MUST NOT depend on the current time, network, randomness (other than an explicitly supplied seed) or any hosting-platform service.
- **FR-132**: Engine inputs MUST be limited to contacts, rules, fleet and player identity; there MUST be no input path for externally supplied scores, hits, ranks or machine positions.

### Key Entities

- **Region**: board geography (id, name, west, north, columns, rows); immutable per game.
- **Board square**: column/row index, label, 4-character locator, bounds.
- **Eligibility mask**: per-square deployable/blocked flags for a region, versioned (generation in `002-fleet-generation-and-deployment-eligibility`).
- **Raw contact**: logged fields (worked call, station call, operator, date, time, mode, submode, band, frequency, contacted locator).
- **Normalised contact**: station base callsign, station source (station/operator/assumed), worked callsign, UTC second, band, mode, locator (optional), identity.
- **Rules snapshot**: allowance, fleet composition, scoring, placement, grace days, reveal flag, region, mask, versions, fingerprint.
- **Fleet**: machines with type, name, length and occupied squares (from feature 002).
- **Player result**: score and counters per FR-121, achievements, engine version.
- **Ranking entry**: player, rank, keys.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-101**: 100% of the 100 default squares, the 5 reference examples, and 4/6/8-character variants map to the expected square.
- **SC-102**: A boundary suite of at least 40 locators (each region edge, each field transition, negative coordinates, invalid formats) passes 100%.
- **SC-103**: Across 1,000 random permutations and batch splits of a synthetic month (≥ 30 players, ≥ 5,000 contacts), results are byte-identical in 100% of runs.
- **SC-104**: One player's monthly result for 5,000 stored contacts is computed in under 5 ms median on a typical laptop, keeping server recomputation within the hosting CPU budget.
- **SC-105**: 100% of golden games reproduce byte-identically on every release.
- **SC-106**: Ranking of 250 synthetic players with crafted ties matches the expected ranks and order in 100% of cases.
- **SC-107**: In property tests, 0 missing-locator or off-board contacts produce a shot and 100% of eligible contacts within the first N consume allowance.
- **SC-108**: Feeding the same contact set 1, 2 or 10 times yields identical results (0 duplicate awards).

## Assumptions

- Only 4-character squares matter for play; 10-character locators are out of scope and treated as invalid.
- The supported band list is the ADIF band enumeration from 2190m to 23cm; FT8 activity on higher bands is negligible for this club.
- Prefix/suffix designators are recognised by the fixed list in FR-109; exotic portable formats fall back to "longest segment".
- Persistence, APIs and UI that consume these results belong to `003-adif-parsing-and-chronological-imports`, `005-game-board-and-member-experience` and `006-leaderboards-history-and-game-lifecycle`; fleet layouts come from `002-fleet-generation-and-deployment-eligibility`.
- Default scoring (1 point per hit, +5 per destroyed machine), fleet (14 squares) and allowance (250) are provisional and subject to `009-simulation-and-balancing`.
