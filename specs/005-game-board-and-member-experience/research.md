# Research: Game Board and Member Experience

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-11-27

Related ADRs: [`0010-svg-geographic-rendering`](../../docs/decisions/0010-svg-geographic-rendering.md), [`0009-minimal-dependencies`](../../docs/decisions/0009-minimal-dependencies.md), [`0003-browser-side-adif-parsing`](../../docs/decisions/0003-browser-side-adif-parsing.md), [`0011-import-batch-protocol`](../../docs/decisions/0011-import-batch-protocol.md), [`0005-deterministic-game-replay`](../../docs/decisions/0005-deterministic-game-replay.md), [`0001-worker-static-assets-vs-pages`](../../docs/decisions/0001-worker-static-assets-vs-pages.md).

## R1 — Routing without a dependency

- **Decision**: `apps/web/src/router.ts`: ~80-line history router — a route table of `{name, pattern, auth}` matched against `location.pathname`, `navigate(to)` via `history.pushState`, `popstate` listener, `<Link>` that intercepts plain left-clicks. SPA fallback served by Workers Static Assets (`not_found_handling: "single-page-application"`).
- **Rationale**: Ten flat routes need no nested routing; avoids a runtime dependency (ADR-0009).
- **Alternatives**: React Router / TanStack Router (≥ 15 KB gzip, API churn); hash routing (ugly URLs, worse share links).

## R2 — Data fetching and state

- **Decision**: `apps/web/src/api/client.ts` wraps `fetch` (`credentials: 'same-origin'`, JSON, typed by `packages/shared/src/api.ts`), converts the error envelope into `ApiError {code, message, details, requestId, status}`. A small `useResource(key, loader, {staleMs})` hook caches GET results in memory. Session state lives in `SessionContext` (from `/auth/me`). No polling: leaderboard and board refetch on view entry and on window focus if older than 60 s.
- **Rationale**: Few endpoints; avoids React Query; honours "avoid leaderboard polling storms" (master spec §3).
- **Alternatives**: React Query/SWR (dependency); global store (unnecessary).

## R3 — Board geometry: one equirectangular coordinate system

- **Decision**: The board is one SVG whose user space is an **equirectangular projection with standard parallel 60°**: `x = (lon − west) · cos 60° = (lon − west) / 2`, `y = north − lat`. Each 2° × 1° locator square becomes a 1 × 1 square. The tactical grid, cell symbols, machine silhouettes and the geographic outlines are drawn in the same coordinates, so the grid is exactly rectangular and aligned (C-15). `viewBox = "-0.8 -0.8 (cols+0.8) (rows+0.8)"` reserves label gutters.
- **Rationale**: Square cells give usable touch targets (≥ 26 px at 320 px viewport: (320 − 2·16 − 20 label) / 10 ≈ 26.8 px) and match the tactical look, while remaining a true equirectangular (plate carrée family) projection: meridians and parallels are straight, equally spaced lines, so Maidenhead boundaries are exact. Relative to local scale at 48°N, east–west is compressed by cos 60°/cos 48° ≈ 0.75 — documented in Help ("map uses an equirectangular projection").
- **Alternatives**: Standard parallel 0° (cells 2:1, 13 px tall at 320 px — fails 24 px target); standard parallel at region centre (non-square cells, varies per region); Leaflet/MapLibre (tiles or heavy dependency; rejected in ADR-0010).

## R4 — Bundled geographic data

- **Decision**: `scripts/geo/build-web-geo.ts` converts Natural Earth 1:50m `land` and `admin_0_boundary_lines_land` (public domain; the same source files used by 002's `npm run mask:generate`) into `apps/web/public/geo/ne-50m.json`: `{format:"wm-geo/v1", source, version, quantum:0.01, land:[[[dx,dy],…],…], borders:[…]}` with coordinates quantised to 0.01° and delta-encoded. The file is committed (no network needed to build), served as a static asset (free, cacheable) and fetched lazily only when the geographic layer is first switched on. At runtime, rings are clipped to the region bounds ± 1° and projected per R3.
- **Rationale**: Region is configurable, so world coverage is bundled; 1:50m is accurate to well under one cell edge; lazy loading keeps first paint fast (SC-508). Expected size ≈ 0.6 MB raw, ≈ 0.2 MB compressed (verified at build; budget asserted in a test).
- **Alternatives**: 1:10m (several MB); 1:110m (coastline errors visible at 20° × 10° scale); TopoJSON (needs a decoder dependency); embedding in the JS bundle (slows first load).

## R5 — Accessible grid: HTML overlay on presentational SVG

- **Decision**: The SVG is `aria-hidden="true"`. An HTML `<table role="grid">` with the same geometry is overlaid (CSS grid, transparent backgrounds) and carries focus, keyboard handling and accessible names. Roving `tabindex` (one tab stop). Keys: arrows, Home/End (row), Ctrl+Home/Ctrl+End (grid), Enter/Space (open details), Escape (close). Each `gridcell` has `aria-label` built by `describeCell()` and `aria-selected` for the open cell. Column/row headers are `<th scope>`.
- **Rationale**: ARIA grid semantics inside SVG are poorly supported by screen readers; an HTML grid works in NVDA, JAWS, VoiceOver and TalkBack.
- **Alternatives**: `role="grid"` on SVG `<g>` elements (inconsistent SR support); a separate data table below the board (duplicated UI, focus not on the visual cell).

## R6 — Cell state symbols (non-colour)

| State | Shape | Text | Colour token |
|---|---|---|---|
| unplayed | none (empty square) | "Unplayed" | `--cell-unplayed` |
| miss | thin diagonal cross ✕ | "Miss" | `--cell-miss` |
| hit | explosion burst (12-point star, pale core) | "Hit" | `--cell-hit` |
| destroyed | filled square ■ + cross + machine silhouette | "Destroyed" | `--cell-destroyed` |
| blocked marker | diagonal hatching + ⊘ corner badge | "Blocked (no machines)" | `--cell-blocked` |

- **Rationale**: Each indication differs in shape (SC-505) and has a text label (FR-512). Hatching combines with any state.
- **Update 2026-12-06 (user choice)**: hits changed from a cross to an explosion burst and misses from a ring to a thin cross, picked from a side-by-side comparison. Damage dots on armoured squares were enlarged (9px desktop, 7px phone, 6px compact board and legend) and empty dots given a dark fill; on a damaged square the burst is drawn smaller and lower to leave room for them.

## R7 — Upload pipeline in the browser

- **Decision**: `apps/web/src/upload/parse.worker.ts` (module Web Worker) streams `File.stream()` through `packages/adif-parser`, normalises with `packages/shared`, filters to open months and produces the preview plus batches using 003's batch builder; progress messages every 1,000 records. `uploadController.ts` sends batches sequentially (`POST /imports`, ≤ 500 records / ≤ 256 KB), retries network failures with backoff (1 s, 2 s, 4 s, max 3), and on `401 UNAUTHENTICATED` opens an in-place Sign-in dialog, then resumes from the first unconfirmed batch with the same `importToken` (server idempotency, ADR-0011).
- **Rationale**: Keeps the UI thread responsive for 5,000+ record logs (SC-501); reuses one tested protocol implementation.
- **Alternatives**: Parsing on the main thread (jank on phones); persisting parsed data in IndexedDB for reload-resume (privacy surface, complexity; a reload simply re-parses and re-sends, which is idempotent).

## R8 — Key reveal mechanics

- **Decision**: `KeyReveal` holds the key in component state only; Copy uses `navigator.clipboard.writeText`; "Save as file" creates a `Blob` text file `war-machines-key-<CALL>.txt` with the key, callsign, installation URL and instructions; a `beforeunload` handler is active until acknowledgement; the key is cleared on unmount. Never written to storage, URL or logs.
- **Alternatives**: Forcing re-typing of the key (higher friction; checkbox + copy/save is adequate for the trial).

## R9 — Fleet verification in the browser

- **Decision**: On a revealed game page, compute `SHA-256(seed + canonicalLayout)` via Web Crypto and compare to `fleetCommitment`; then lazily import `packages/game-engine` and recompute `placeFleet(seed, rules, mask)`, comparing its canonical layout to the revealed one. Both must match for "Verified".
- **Rationale**: Gives players independent assurance (C-18); the engine is pure and contains no secrets.

## R10 — Visual identity and theming

- **Decision**: CSS custom properties in `apps/web/src/styles/tokens.css`: dark olive base, khaki panels, amber "radio display" accent, signal-red hits; every text/background pair verified ≥ 4.5:1 by a unit test (`contrast.test.ts`) using WCAG relative luminance. System font stacks (sans for UI, monospace for callsigns/keys); no web fonts (no third-party requests; CSP `font-src 'self'`). Original SVG logo and five silhouettes as React components in `apps/web/src/art/`.
- **Alternatives**: CSS framework (dependency, generic look); web fonts (size, licence review).
- **Revision (2026-11-27)**: Palette changed at the product owner's request to gunmetal-grey surfaces with an original, seamless woodland camouflage tile (inline SVG in the `--camo` custom property) on the top bar and, under a dark veil, the page background; olive-khaki accent, amber and red unchanged. Tokens live in `apps/web/src/styles.css` `:root`; `apps/web/src/contrast.test.ts` reads them (including camo fill colours and veil opacities) and checks every text colour against every surface, the lightest camo patch included.

## R11 — Error mapping completeness

- **Decision**: `apps/web/src/api/errorMessages.ts` exports `const ERROR_UI: Record<ErrorCode, {message, action}>`; TypeScript fails the build if any `ErrorCode` from `packages/shared/src/errors.ts` lacks an entry (SC-507). `RATE_LIMITED` uses `details.retryAfterSeconds`; `UNAUTHENTICATED` uses `details.reason`.

## R12 — Testing tools (dev-only dependencies)

- **Decision**: Component tests: Vitest 4.1 with `jsdom` and `@testing-library/react` (+ `user-event`). E2E: Playwright against `wrangler dev` with local D1; accessibility scans with `@axe-core/playwright` (WCAG 2.2 A/AA tags) on every route at 320, 768 and 1280 px.
- **Rationale**: Dev dependencies do not ship to users; ADR-0009 restricts runtime dependencies (React and React DOM only).

## R13 — Performance budget

- **Decision**: Initial route JS ≤ 150 KB gzip; geographic data and game engine are lazy chunks; a build-size test fails if exceeded. Board data from `/me/games/:id` is one request.
- **Rationale**: SC-508 (readable within 2 s on mid-range phone/4G).
