# Specification Analysis Report: 001-game-engine-maidenhead-and-scoring

**Run**: 2026-11-27 (`/speckit-analyze` over spec.md, plan.md, tasks.md; constitution v1.0.0)

## Findings

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| U1 | Underspecification | HIGH | spec.md FR-115; research.md R5 | Duplicate collapse fixed the locator preference but not which station callsign/source is kept; stored rows could depend on upload order | Add deterministic station-detail precedence; add `mergeDuplicate` to contract/tasks |
| A1 | Ambiguity | MEDIUM | tasks.md T014 | Placeholder "`JN15`→A9? (computed from formula)" (wrong value, unresolved) | Use computed edge squares JN15→A8, KN05→J8, JO22→B1, JN23→B10 |
| I1 | Inconsistency | MEDIUM | plan.md tree vs tasks T011 / contract | `errors.ts` missing from plan; `SUPPORTED_ENGINE_MAJOR = 1` vs `[1]` | Add file; align constant |
| C1 | Coverage | MEDIUM | spec.md FR-126 ("regardless of platform") | Determinism only tested in Node | Add Workers-runtime parity task |
| C2 | Coverage | MEDIUM | spec.md Edge Cases (worked call = own call) | No test | Extend T025 |
| A2 | Ambiguity | MEDIUM | spec.md SC-104 "typical laptop" | Reference environment undefined | Define in plan Technical Context |
| A3 | Ambiguity | LOW | spec.md US2 scenario 3 | "already counted" unclear | Reword ("5 stored, earliest 3 consumed") |
| I2 | Inconsistency | LOW | spec.md US1 scenario 7 | Worked-vs-own-locator scenario verified by US2 tasks | Move to US2 |
| I3 | Inconsistency | LOW | data-model.md `game_results` columns | Not defined in ARCHITECTURE §5 | Mark as proposal; migration authoritative |
| D1 | Duplication | LOW | FR-127 mask clause vs 002 FR-201 | Mask shape validation in two specs | Keep single implementation here; 002 references FR-127 |

**Constitution Alignment Issues**: none.
**Unmapped Tasks**: none (T001–T004, T008–T012 are shared infrastructure).

## Coverage Summary

| Requirement Key | Has Task? | Task IDs | Notes |
|---|---|---|---|
| FR-101–FR-107 | Yes | T013–T018 | |
| FR-108 | Yes | T025, T034 | |
| FR-109–FR-117 | Yes | T019–T036 | |
| FR-118–FR-123 | Yes | T037–T041 | |
| FR-124–FR-125 | Yes | T042–T043 | |
| FR-126 | Yes | T046, T051, T057 | T057 added |
| FR-127–FR-130 | Yes | T015, T018, T044–T052 | |
| FR-131 | Yes | T007 | |
| FR-132 | Yes | T045 | |
| SC-101–SC-108 | Yes | T014, T042, T046, T048, T052–T054 | |

## Metrics

- Total Requirements: 40 (32 FR + 8 SC)
- Total Tasks: 57 → 58 after remediation
- Coverage: 100% of FRs (platform clause of FR-126 partial before remediation)
- Ambiguity Count: 3 · Duplication Count: 1 · Critical Issues Count: 0

## Next Actions

No CRITICAL. Fix U1 and MEDIUM items before `/speckit-implement`.

## Remediation applied

- U1: FR-115 adds station-detail precedence; research R5, contract (`mergeDuplicate`), plan, T024/T033 updated.
- A1: T014 lists computed edge squares.
- I1: plan lists `errors.ts`; `SUPPORTED_ENGINE_MAJOR = [1]`.
- C1: T057 Workers-runtime parity added; quickstart validation is T058.
- C2: T025 covers worked call equal to own call.
- A2: plan defines GitHub `ubuntu-latest` runner as SC-104 reference.
- A3/I2: US2 scenario 3 reworded; locator-source scenario moved to US2 #10.
- I3: data-model marks columns as proposal.
- D1: accepted.

Re-check: **0 CRITICAL, 0 HIGH** remain; 100% FR coverage.
