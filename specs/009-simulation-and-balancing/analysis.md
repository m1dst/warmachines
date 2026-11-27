# Specification Analysis Report: 009-simulation-and-balancing

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Resolution |
|---|---|---|---|---|---|
| H1 | Constitution III | HIGH | research R6 | Pseudonym tie-break used SHA-256 inside the pure engine | Pseudonyms ordered by QSO count then key (no hashing) |
| H2 | Correctness | HIGH | research R4, FR-912 | Concern that fleets depend on allowance | Not applicable: placement seed covers fleet, placement, region and mask only (packages/game-engine/src/fleet.ts) |
| H3 | Inconsistency | HIGH | FR-925, data-model §6 | Activity measure diverged from mask generator | Both use distinct club stations per square |
| M1 | Inconsistency | MEDIUM | plan, research, tasks | Non-existent engine names | Use `generateFleet`, `rankResults`, `runSimulation` |
| M2 | Story independence | MEDIUM | US1 | Fixture dependency on generator | Committed fixtures in tests/fixtures |
| M3 | Ambiguity | MEDIUM | FR-913/915 | Percentile method | Nearest-rank on sorted values (run.ts `dist`) |
| L1 | Inconsistency | LOW | plan | Task reference | Corrected |
| L2 | Assumption | LOW | FR-923 | Synthetic calls must validate | They do |
| L3 | Dependency | LOW | T049 | Real-data figures need club permission | Aggregate-only report |

**Metrics:** 28 FR + 7 SC, 100%. **After remediation: 0 CRITICAL, 0 HIGH.**
