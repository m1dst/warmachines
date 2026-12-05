# Implementation Plan: Adopt radio-kit

**Branch**: `011-adopt-radio-kit` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

The plan of record spans three local repositories (War Machines, radio-kit, Worked All), so it lives
in Worked All's feature 017:
- `WorkedAll/specs/017-war-machines-on-kit/plan.md` (stages, constitution checks for both projects);
- `research.md` (decisions R1–R10);
- `contracts/` (the import contract copied here, the characterisation contract, the differences);
- `quickstart.md` (how each stage is checked).

## War Machines constitution check (1.2.0)

| Rule | How this change complies |
|---|---|
| Spec Kit workflow; artifacts reflect the code | this spec, plan, tasks and checklist; analysis and convergence in Worked All 017 |
| ADRs for changed decisions | ADR-0020 (adopt radio-kit; the import wire format on the kit's protocol, superseding ADR-0011's wire format) |
| API versioned under `/api/v1/`; stable error codes | error codes unchanged; the import contract changes within v1 by the owner's decision (not in production; one client in the same deploy) |
| Migrations forward-only with rollback | no migration |
| Infrastructure and CI changes reviewed, with rollback | stage 3; rollback in spec.md |
| No production deploy without the owner | nothing deploys |

## Stages

| Stage | Contents |
|---|---|
| 0 | characterisation snapshots at `048f1ea` (`scripts/test/__characterisation__/`) and this spec |
| 1 | log reading and seeded random on the kit |
| 2 | Worker routes, errors, auth, imports; the web client's API, router, remembered key and key dialog |
| 3 | the organiser's tools |
