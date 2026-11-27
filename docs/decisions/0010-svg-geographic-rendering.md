# ADR-0010: SVG equirectangular map instead of Leaflet/MapLibre

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [005-game-board-and-member-experience](../../specs/005-game-board-and-member-experience/spec.md), [002](../../specs/002-fleet-generation-and-deployment-eligibility/spec.md)

## Context
The master spec suggests Leaflet or MapLibre with bundled GeoJSON. The board is a fixed grid of
2°×1° Maidenhead squares. We need accurate outlines, no tile service, keyboard access and a small
bundle.

## Decision
Render the geographic layer as SVG in plate carrée (x = longitude, y = −latitude), where the
Maidenhead grid is exactly rectangular and aligns with the tactical grid. `npm run geo:build`
clips Natural Earth 1:50m country polygons (public domain) to the region plus a margin and
quantises coordinates to 0.01°, producing `apps/web/src/geo/<regionId>.json`.

## Alternatives
- **Leaflet + GeoJSON without tiles**: about 40 KB gzipped; Web Mercator distorts the grid's
  aspect ratio; extra keyboard and accessibility work around map widgets.
- **MapLibre**: 200 KB+ gzipped and WebGL; overkill.

## Consequences
- No runtime dependency; one SVG hosts both the tactical and geographic layers.
- The map is equirectangular and labelled as such; it is geodetically correct in longitude and
  latitude.
- Clubs using other regions run `npm run geo:build -- --region <id>`.
