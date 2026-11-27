# ADR-0007: Land-fraction eligibility mask with activity evidence and manual overrides

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [002-fleet-generation-and-deployment-eligibility](../../specs/002-fleet-generation-and-deployment-eligibility/spec.md), [009](../../specs/009-simulation-and-balancing/spec.md)

## Context
Machines should sit on land squares that players can plausibly work. A sea-majority square must
not be as playable as land, and one operator once working a square is not evidence that it is
viable.

## Decision
`npm run mask:generate` samples each cell on a 40×40 grid against Natural Earth 1:10m land
polygons (public domain). Cells with a land fraction ≥ 0.5 are eligible. Historical FT8 activity
(distinct stations that worked the square, from authorised data) is recorded as review metadata
only. Manual overrides, each with a written reason, live in
`config/masks/<maskId>.overrides.json`. The generator writes the mask JSON and a Markdown review
report with an ASCII map and per-cell notes. Masks are versioned and snapshotted into each game's
rules.

## Alternatives
- **Activity-only mask**: biased by one small club's habits; rejected by the master spec.
- **Hand-drawn mask**: not reproducible.

## Consequences
- Clubs using other regions get a mask by running the generator with their region definition.
- Placement fails clearly (`FLEET_PLACEMENT_IMPOSSIBLE`) if a mask cannot hold the fleet.
