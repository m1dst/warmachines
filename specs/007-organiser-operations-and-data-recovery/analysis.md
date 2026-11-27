# Specification Analysis Report: 007-organiser-operations-and-data-recovery

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Resolution |
|---|---|---|---|---|---|
| C1 | Constitution | CRITICAL | data-model §5, research R11 | Retention offered a completed-game QSO purge, conflicting with Constitution IV replay | Resolved at project level: constitution v1.0.1 clarifies that replayability holds for the retention period; ADR-0013 records the decision; final standings are permanent |
| C2 | Constitution | HIGH | FR-711, C-14 | Deletion makes the deleted player's standing non-replayable | Narrow exception in ADR-0013 / constitution v1.0.1; `game verify` reports it |
| C3 | Constitution | HIGH | plan | SQL can't be parameterised through `wrangler d1 execute` | Justified in Complexity Tracking: single audited literal encoder (`scripts/lib/d1.ts` `sql`/`lit`), fuzz/unit tested |
| I1 | Inconsistency | HIGH | data-model §1 | Audit columns didn't match the schema | Aligned to `migrations/0001_initial.sql` (`actor`, `action`, `subject`, `details_json`) |
| I2 | Inconsistency | HIGH | contracts, research | Setting keys that don't exist | Aligned to implemented keys (`club.name`, `registration.mode`, `leaderboard.visibility`, `game.defaultRules`, `retention.qsoMonths`, `turnstile.siteKey`) |
| I3 | Duplication | MEDIUM | plan, tasks | Retention/recovery/deletion SQL duplicated | CLI mirrors Worker rules; covered by integration tests |
| I4 | Inconsistency | MEDIUM | FR-729 | Restore adds one audit row vs "every table count matches" | FR-729 expects exactly one extra audit event |
| I5 | Inconsistency | MEDIUM | research R6 | `.wmbak` header length | Header format defined by implementation (`scripts/backup.ts`) |
| I6 | Inconsistency | LOW | contracts | `turnstile_site_key` listed as a setting | Setting `turnstile.siteKey` (public) + secret `TURNSTILE_SECRET_KEY` |
| U1 | Underspecified | MEDIUM | T023 | Login after restore depends on 004 endpoint | Dependency noted |
| U2 | Underspecified | LOW | plan | Helper files missing from structure | Added |
| G1 | Coverage | LOW | FR-702 | "No admin endpoint" | Covered by route table / 404 tests |
| G2 | Coverage | LOW | SC-701 | Manual usability measure | Accepted |

**Metrics:** 34 FR + 8 SC, 100% have at least one task. **After remediation: 0 CRITICAL, 0 HIGH.**
