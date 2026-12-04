# Specification Quality Checklist: Adopt radio-kit

**Created**: 2026-12-04
**Feature**: [spec.md](../spec.md)

- [x] No implementation details beyond the product names it must cite
- [x] Focused on what players and organisers keep, and on what changes
- [x] Requirements testable (snapshots, full checks per stage)
- [x] Every difference from today listed with its effect and the owner's decision
- [x] Rollback and owner steps stated
- [x] No clarification markers remain

## Notes

- Restates Worked All 017's spec for War Machines; FR numbers are kept so the two can be traced.
- **Baseline (2026-12-04, `048f1ea`)**: `npm run ci:local -- --skip-docker` all green: unit 264,
  integration 59, scripts 74, e2e 14; lint, format, typecheck, build, migrations, portability and
  audit pass.
