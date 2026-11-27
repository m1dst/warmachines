# Specification Analysis Report: 008-cloudflare-bootstrap-and-github-cicd

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Resolution |
|---|---|---|---|---|---|
| H1 | Inconsistency | HIGH | research R7, data-model §4 | Settings seed keys diverged from the schema | Aligned to implemented `settings(key, value_json)` keys |
| H2 | Dependency cycle | HIGH | FR-811, T036 | Setup step 9 needed 007's `admin status` | Step 9 is a read-only D1 query |
| M1 | Inconsistency | MEDIUM | FR-807 vs research R5 | Salt stored at step 6 vs after first deploy | `wrangler secret put` after the Worker exists |
| M2 | Inconsistency | MEDIUM | data-model, research | Dev-origin variable naming | Implemented as `DEV_ALLOWED_ORIGINS` |
| M3 | Inconsistency | MEDIUM | research R5 | Missing-salt behaviour | Worker falls back to an installation-scoped salt and logs nothing sensitive |
| M4 | Dependency | MEDIUM | T053 | e2e demo seed | e2e seeds via the API |
| M5 | Duplication | MEDIUM | `scripts/lib/sql.ts` | Owned twice | Single helper `scripts/lib/d1.ts` |
| L1 | Consistency | LOW | FR-822 | Superset of ARCHITECTURE §10 | Documented |
| L2 | Coverage | LOW | SC-801/804/805 | Timing measured manually | Accepted |
| L3 | Coverage | LOW | FR-824 | Token minimality only provable in a real account | Clean-room procedure in docs/INSTALL.md |

**Metrics:** 30 FR + 9 SC, 100%. **After remediation: 0 CRITICAL, 0 HIGH.**
