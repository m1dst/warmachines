# ADR-0018: Credit the operator for QSOs logged under another station's callsign

- **Status:** Accepted
- **Date:** 2026-11-30
- **Features:** [003](../../specs/003-adif-parsing-and-chronological-imports/spec.md), [001](../../specs/001-game-engine-maidenhead-and-scoring/spec.md)

## Context
Station identity (C-2) took `STATION_CALLSIGN`, else `OPERATOR`, else assumed the player. A log
from a club or contest station (for example the M1T CQWW CW log, where every record has
`STATION_CALLSIGN=M1T` and `OPERATOR=M0KYB`) was rejected in full as `STATION_MISMATCH`, because
`OPERATOR` was never consulted once `STATION_CALLSIGN` was present. Making the contest call an
alias does not help a multi-operator station: an alias belongs to exactly one player.

## Decision
- `STATION_CALLSIGN` is checked first, as before. If it does not match the player or an approved
  alias, `OPERATOR` is checked; if that matches, the QSO is accepted with
  `station_source='operator'`, and the operator's callsign is its station callsign and fingerprint base.
- A QSO is rejected as `STATION_MISMATCH` only when neither field matches.
- The same shared `resolveStation` runs in the browser preview, the Worker and the admin CLI, so
  all three apply the rule.

## Alternatives
- **Alias per contest call.** Works for single-operator calls only; rejected as the general fix.
- **Ask members to rewrite STATION_CALLSIGN before uploading.** Error-prone and unfriendly.

## Consequences
- Anyone can claim QSOs from any log that lists them as `OPERATOR`. This is the same level of
  trust as the existing "assumed" fallback; `station_source='operator'` makes such QSOs easy to audit.
- The same QSO can count for two players: the operator, and a player who owns the station call or has it as an
  alias. Each player still has their own board, so this does not affect anyone else's score except
  in shared-hit months (ADR-0016), where earliest-claim rules already apply.
- Uploading a multi-op log credits only the uploader's own contacts; other operators' QSOs are
  still rejected as `STATION_MISMATCH`, which the preview reports.
