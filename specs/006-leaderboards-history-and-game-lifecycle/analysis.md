# Specification Analysis Report: 006-leaderboards-history-and-game-lifecycle

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Recommendation |
|---|---|---|---|---|---|
| I1 | Inconsistency | HIGH | data-model G4 vs 004 deletion processing | G4 forbade deleting QSOs of completed games, but C-14 deletes a deleted player's QSOs | Reword G4; T029 asserts it |
| I2 | Inconsistency | HIGH | api-v1 `/auth/logout` vs ARCHITECTURE §8 | Was "optional"; ARCHITECTURE says session | Session-required (401 still clears cookie) in api-v1, 004 auth-api and T039 |
| I3 | Inconsistency | MEDIUM | api-v1 `/games/current` vs 003 import-api | 003 expects `openGames` objects | Adopted |
| A1 | Ambiguity | MEDIUM | FR-621 "long periods" | Not measurable | "≥ 24 h immutable, ≥ 1 h completed leaderboards" |
| U1 | Underspecification | MEDIUM | api-v1 errors per route | Common errors not stated | Added "common errors" paragraph; errors are `no-store` |
| U2 | Underspecification | LOW | Empty leaderboard; fleet 304 | Missing | Added |
| L1 | Wording | LOW | T033 edited a spec doc | Out of place | Removed |
| L2 | Wording | LOW | 004 cookie-and-csrf pointed to a nonexistent "§Caching" | Broken reference | Now §5 |

**Metrics:** 24/24 FR and 8/8 SC (100%). Total tasks: 50. Critical 0.

## Remediation applied

All fixed. **0 CRITICAL/HIGH remain.** Residual cross-feature item: implementation vs 003 import contract naming — resolved during convergence (code is authoritative; see `specs/CONVERGENCE.md`).
