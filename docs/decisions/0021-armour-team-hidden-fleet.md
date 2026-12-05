# ADR-0021: Armoured machines, team months and hidden fleets as per-month rules

- **Status:** Accepted
- **Date:** 2026-12-05
- **Features:** [012](../../specs/012-armour-team-hidden-fleet/spec.md), [010](../../specs/010-shared-hit-mode/spec.md), [001](../../specs/001-game-engine-maidenhead-and-scoring/spec.md)

## Context
The product owner wants some months to play differently: machines that need several hits to
destroy, a team event where hits from different operators add up and everyone who helped scores,
and months where players do not know what they are looking for until they find it.

## Decision
Three optional rules in the month's frozen snapshot (rules version 1.4.0). Absent fields mean the
previous behaviour, so earlier months recompute exactly as before and the engine major version is
unchanged.

- **`armour`** (1–5, absent = 1): hits each machine square needs before it is knocked out. A machine
  is destroyed when all its squares are knocked out. Every hit scores `hitPoints`.
  - Individual months: after the first hit, a later contact in the same square hits it again only if
    it is with a station not yet used on that square. The same station again, a square already
    knocked out, or a miss square stay "repeat squares" (allowance used, nothing scored).
  - Not allowed with `hitMode: 'shared'`, whose one-holder-per-square model has no room for it.
- **`hitMode: 'team'`**: one board for everyone. Each player's earliest consumed contact with a
  machine square is their candidate hit on it; each square takes the earliest candidates (QSO time,
  then fingerprint, then player id, as in ADR-0016) up to `armour`, so every hit on a square is from a
  different player. Everyone whose hit was taken scores it; later contacts with a full square are
  "taken". When a machine is destroyed, every player with a hit on it gets the destroy bonus, counted
  on their own last hit on it, so tie-breakers stay based on each player's own contacts. Boards show
  every hitter of each square (`hitBy`) and its damage; misses stay private.
- **`hideFleet`**: the fleet's make-up stays secret until the month is finalised. Public rules carry
  an empty `fleet`, the board lists only destroyed machines, and `rulesHash` is withheld (sent as
  null), because the full rules are otherwise public and the hash would let anyone test guesses of
  the fleet. The fleet commitment, salted with the secret seed and covering every machine's type and
  length, still binds the fleet in the meantime; after finalisation the full rules and hash are
  public and verifiable as usual.

Shared and team months share one engine path (`computeSharedHits`): shared is the special case of
one hit per square with the bonus to the completing hit only. The Worker and admin CLI compute both
for the whole month (`isMonthWide`).

## Alternatives
- **Armour per machine (N hits anywhere on it).** Harder to show and explain on the board. Rejected.
- **Team destroy bonus to the finishing hit only, or a single club score.** Considered; the product
  owner chose "everyone who helped".
- **Hide only sizes, show the machine count.** Considered; the product owner chose to show nothing
  until a machine is destroyed.

## Consequences
- In team months, as in shared months, one player's upload can change other players' scores while
  uploads are open.
- Armour multiplies the hits a fleet needs; scoring and allowance may need retuning for such months
  (the simulator does not model armour or team play yet).
- A hidden-fleet month has no public rules hash until it is finalised.
