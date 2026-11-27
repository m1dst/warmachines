# ADR-0016: Shared hits ("first come, first served") as a per-month rule

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [010](../../specs/010-shared-hit-mode/spec.md), [001](../../specs/001-game-engine-maidenhead-and-scoring/spec.md)

## Context
War Machines scores each player independently: everyone hunts the same hidden fleet on their own
board. The product owner wants to try months where a hit is shared: the first player to hit a
machine square claims it for everyone, others see it, and nobody else can score it.

## Decision
- New optional rule `hitMode`: `individual` (default, and what an absent field means) or `shared`.
  It is part of the month's frozen rules; organisers pick it per month with
  `game prepare <YYYY-MM> --hit-mode shared` or for all new months through the default rules.
- "First" means earliest **QSO time**, then fingerprint, then player id. This keeps results
  independent of upload order and replayable from the stored contacts, as Principle III requires.
- Each player's consumed contacts are chosen as before (modes, locator rule, earliest N). The engine
  then assigns each machine square to its earliest consumed contact across active players; other
  players' contacts with it become "taken" (allowance used, no points). A machine is destroyed when
  all its squares are claimed; the bonus goes to the holder of the latest claim.
- Results of a shared month are computed for all active players together. The Worker recomputes
  the whole month after any upload to it; rebuild, verify and disputes use the same computation.
- Players' boards show claimed squares with the claimer's callsign; misses stay private.

## Alternatives
- **First by upload time.** Rewards uploading quickly, but depends on server timing and cannot be
  reproduced from the logs. Rejected.
- **Share misses too.** Not requested; keeps each player's exploration private.

## Consequences
- In a shared month one player's upload can change other players' scores (only while the month is
  open). The notice text explains that results are provisional until uploads close.
- Recomputing the whole month per upload costs more D1 reads than per-player recomputation; for a
  club-sized month (tens of players, at most 250 consumed contacts each) it stays well within the
  Free plan.
