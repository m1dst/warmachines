# Specification Analysis Report: 003-adif-parsing-and-chronological-imports

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| C1 | Coverage | HIGH | spec.md US2 Independent Test; SC-306 | US2 named an e2e "submit" test and SC-306 (< 30 s, 1 batch) but no task wrote it | Add Playwright submit task with SC-306 timing |
| I1 | Inconsistency | HIGH | spec FR-325, contract, tasks vs feature 004 contracts | Used `AUTH_REQUIRED`/`SESSION_EXPIRED`/`ORIGIN_REJECTED`; 004 defines `UNAUTHENTICATED` (+reason) and `CSRF_REJECTED`; import rate limit differs (004: 60/10 min per member, no IP scope) | Align codes, rate limit, helper paths (`http/router.ts`, `http/log.ts`, `auth/rateLimit.ts`) |
| C2 | Coverage | MEDIUM | spec.md FR-315 | Origin/CSRF rejection not tested for import route | Add to T049 |
| I2 | Inconsistency | MEDIUM | plan.md tree vs tasks | `db-errors.ts`, worker unit tests, `imports-concurrency`/`imports-budget` tests missing from plan | Update plan structure |
| U1 | Underspecification | MEDIUM | spec.md FR-314 vs contract | Batch count bound (≤ 10) and target-game count only in contract | State in FR-314 |
| T1 | Terminology | LOW | spec "contact" vs plan "QSO" | Drift between business and technical terms | Accept (spec is stakeholder-facing) |
| U2 | Underspecification | LOW | spec US2 scenario 6 (import history UI) | UI placement belongs to 005 profile view | API covered here (FR-323); UI in 005 |

**Constitution Alignment Issues**: none (I: json_each + bounded batches; III: server re-validation + deterministic merge + concurrency guard; VI: no raw ADIF stored/logged, T051/T055).
**Unmapped Tasks**: none.

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-301–FR-312 | Yes | T009–T026 | |
| FR-313 | Yes | T046, T048 | |
| FR-314 | Yes | T027, T031, T038 | |
| FR-315 | Yes | T037, T049 | CSRF case added |
| FR-316–FR-318 | Yes | T028, T029, T034, T036, T049 | |
| FR-319–FR-322 | Yes | T028, T035, T036, T039–T047 | |
| FR-323 | Yes | T028, T030, T033, T037, T038 | |
| FR-324 | Yes | T051, T055 | |
| FR-325 | Yes | T005, T049, T050, T053, T054 | |
| FR-326–FR-329 | Yes | T032, T037, T039–T043, T049, T052 | |
| SC-301–SC-308 | Yes | T012, T013, T016, T027, T030, T039, T040, T049–T052, T056 | |

## Metrics

- Total Requirements: 37 (29 FR + 8 SC)
- Total Tasks: 59 → 60 after remediation
- Coverage: 100% of FRs; SC-306 uncovered before remediation
- Ambiguity Count: 0 · Duplication Count: 0 · Critical Issues Count: 0

## Next Actions

Resolve C1 and I1 (HIGH) before `/speckit-implement`.

## Remediation applied

- C1: New T030 [US2] Playwright submit test with SC-306 timing; tasks renumbered; dependency/parallel/coverage sections updated.
- I1: spec FR-325/FR-329/US5, research R9/R10/R11, data-model, contract and tasks T005/T037/T042/T049/T055 now use `UNAUTHENTICATED` (`details.reason`), `CSRF_REJECTED`, 004's `rateLimit` scope `import` (60/10 min/member), `apps/worker/src/http/router.ts`, `http/log.ts`.
- C2: T049 asserts missing/foreign `Origin` → `CSRF_REJECTED`.
- I2: plan.md tree lists `apps/worker/src/lib/db-errors.ts`, `apps/worker/test/*`, `imports-concurrency` and `imports-budget` tests.
- U1: FR-314 states ≤ 10 batches and 1–2 target months.
- T1, U2: accepted.

Re-check: **0 CRITICAL, 0 HIGH** remain; 100% FR coverage.
