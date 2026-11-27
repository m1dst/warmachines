# ADR-0005: Deterministic replay from QSOs + immutable rules + fleet

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [001-game-engine-maidenhead-and-scoring](../../specs/001-game-engine-maidenhead-and-scoring/spec.md), [006](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md)

## Context
Players upload logs repeatedly, partially and out of order. Results must not depend on upload
order and must be reproducible for disputes and history.

## Decision
The engine's `computePlayerResult(qsos, rules, fleet)` is a pure function. Eligible QSOs are
sorted by `(qso_at, worked_callsign, band, fingerprint)` and the first `qsoAllowance` are
consumed. After every import the Worker recomputes the affected player's whole game result and
upserts the `game_results` projection. Fleets come from a seeded deterministic PRNG (xoshiro128**
seeded by a cyrb128 hash), with canonical enumeration of legal placements and complete
backtracking.

## Alternatives
- **Incremental event processing** (apply each new QSO as it arrives): order-dependent; late
  imports that predate counted contacts would need compensation logic.
- **`Math.random` or a platform RNG for fleets**: not reproducible.

## Consequences
- Recomputation cost is bounded (at most `qsoAllowance` consumed QSOs per player-game) and fits
  the CPU budget.
- Whole-game rebuilds run locally via `npm run admin -- game rebuild` with identical code.
- Golden tests pin outputs, so engine changes that alter results are detected and require a new
  engine version (ADR-0006).
