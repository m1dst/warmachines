# Specification Analysis Report: 002-fleet-generation-and-deployment-eligibility

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| C1 | Coverage | MEDIUM | spec.md FR-207; tasks T026/T027 | "Mask version immutable once referenced" had no enforcing task (snapshot half covered by 001) | Generator refuses changed flags without a higher `--version`; add to T017/T023 and contract |
| U1 | Underspecification | MEDIUM | tasks.md T037 | Vague task ("open issue", no concrete file change) | Replace with concrete ADR-0007 artifact-link update |
| U2 | Underspecification | MEDIUM | tasks.md T036 | Mixed target (spec folder of 007 + OPERATIONS.md) | Single concrete file: `docs/OPERATIONS.md` section |
| C2 | Coverage | MEDIUM | spec.md FR-216 | "Same layout for all players" only implied | Add cross-player consistency assertion to T030 |
| A1 | Ambiguity | MEDIUM | spec.md SC-202 | Required browser-runtime parity although fleets are never generated in browsers | Scope SC-202 to server + organiser-tool runtimes |
| D1 | Dependency | MEDIUM | tasks.md T030 | Constitution V secrecy test depends on routes from 005/006 | Keep; dependency documented; unit-level redaction covered by T029 |
| A2 | Ambiguity | LOW | spec.md FR-214 (pre-clarify) | "first machine" diagnostic ambiguous with backtracking | Already reworded to "deepest placement step" during checklist review |

**Constitution Alignment Issues**: none (V covered by T029/T030; IV by FR-207/217; III by T008/T014).
**Unmapped Tasks**: none.

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-201–FR-206 | Yes | T015–T023, T026, T027 | |
| FR-207 | Yes | T017, T023, T026, T027 | enforcement added |
| FR-208 | Yes | T017, T023 | |
| FR-209–FR-214 | Yes | T004–T005, T007–T012, T014 | |
| FR-215 | Yes | T006 | |
| FR-216 | Yes | T012, T030 | assertion added |
| FR-217 | Yes | T034–T036 | |
| FR-218–FR-220 | Yes | T028–T033 | |
| FR-221 | Yes | T027 | |
| SC-201–SC-208 | Yes | T008–T010, T014, T018, T028, T030 | |

## Metrics

- Total Requirements: 29 (21 FR + 8 SC)
- Total Tasks: 39
- Coverage: 100% of FRs (FR-207 partial before remediation)
- Ambiguity Count: 2 · Duplication Count: 0 · Critical Issues Count: 0

## Next Actions

No CRITICAL/HIGH. Apply MEDIUM fixes; T030 must be scheduled with features 005/006.

## Remediation applied

- C1: T017/T023 and contracts/fleet-api.md require a higher `--version` for changed flags; coverage table updated.
- U1: T037 now updates `docs/decisions/0007-eligibility-mask.md` with artifact links/decisions.
- U2: T036 targets `docs/OPERATIONS.md` "Regenerate a fleet".
- C2: T030 asserts two players' hits are consistent with one stored layout.
- A1: SC-202 scoped to server and organiser-tool runtimes; requirements checklist note updated.
- D1: dependency retained and documented in tasks Dependencies.

Re-check: **0 CRITICAL, 0 HIGH** remain; 100% FR coverage.
