# Specification Analysis Report: 004-player-identity-credentials-and-sessions

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

| ID | Category | Severity | Location | Summary | Recommendation |
|---|---|---|---|---|---|
| C1 | Constitution | HIGH | tasks T049; constitution §V | `/me/export` is player-facing but no test asserted it never discloses fleet seeds or unhit cells | Extend T049 |
| I1 | Inconsistency | HIGH | FR-434; 006 `/config` | Privacy notice needs visibility/retention/contact publicly; no contract field carried them | Add `privacy` to `/config`; T061 |
| U1 | Underspecification | MEDIUM | cookie-and-csrf §1; T041 | Cookie clearing on expired/revoked sessions untested | Extend T041 |
| A1 | Ambiguity | MEDIUM | FR-427 | No bounds stated for recovery codes or the Turnstile token | Enumerate the bounds |
| G1 | Coverage | MEDIUM | SC-409; T060 | Only a local timing proxy | Add a deployed p95 measurement |
| G2 | Coverage | MEDIUM | SC-402; T026 | Human-timing outcome, which e2e can't measure | Add a timed tester run to T062 |
| G3 | Coverage | LOW | FR-424 import scope | Enforced by 003's route | Note in the coverage table |
| D1 | Duplication | LOW | FR-406/FR-412 | Different secret types | Keep |
| F1 | Ordering | LOW | T047/T054/T058 | All edit `adminStatements.ts` | Already sequenced |

**Metrics:** 34/34 FR and 10/10 SC have at least one task (100%). Total tasks: 62. Ambiguity 1, duplication 1, critical 0.

## Remediation applied

All findings fixed (T049, T061 plus the `/config` privacy field, T041, FR-427, T060, T062, the coverage note). **0 CRITICAL/HIGH remain**; D1 and F1 accepted.
