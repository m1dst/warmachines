# Implementation Plan: Game Board and Member Experience

**Branch**: `005-game-board-and-member-experience` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-game-board-and-member-experience/spec.md`

## Summary

A React 19 + Vite 8 single-page app served by Workers Static Assets provides Welcome, Join, Sign in, Recover, Upload, My Board, Leaderboard, History, Profile and Help views via a tiny dependency-free history router. The board is one SVG in an equirectangular coordinate system (standard parallel 60°, so 2°×1° locator squares are square cells) combining the tactical grid, non-colour cell symbols, original machine silhouettes and a lazily loaded Natural Earth geographic layer (ADR-0010), with an HTML grid overlay providing keyboard and screen-reader access. Upload parsing runs in a Web Worker using 003's parser and batch protocol. Every rule value on Help comes from the active game's rules snapshot; every server error code maps to a message and action. WCAG 2.2 AA and 320 px reflow are enforced by axe scans and Playwright viewport tests.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`, `jsx: react-jsx`), ES2022, CSS with custom properties

**Primary Dependencies**: Runtime: `react@19`, `react-dom@19` only (ADR-0009). Build: Vite 8. Workspace: `packages/shared` (API types, error codes, normalisation), `packages/adif-parser` (003), `packages/game-engine` (001/002; locator geometry, lazy `placeFleet` for verification). Dev-only: `jsdom`, `@testing-library/react`, `@testing-library/user-event`, `@axe-core/playwright`

**Storage**: None server-side in this feature (APIs from 004/006). Browser: session cookie (server-managed), `localStorage['wm.geoLayer']` only

**Testing**: Vitest 4.1 (jsdom) for mappers, hooks and components (co-located `*.test.ts(x)`); Playwright e2e in `tests/e2e/` against `npm run dev` (Wrangler 4 + local D1, seeded via `tests/e2e/fixtures/seed.ts`); `@axe-core/playwright` WCAG 2.2 A/AA scans at 320/768/1280 px. Worker + D1 behaviour is covered by `@cloudflare/vitest-pool-workers` tests in 004/006.

**Target Platform**: Latest two versions of Chrome, Edge, Firefox, Safari (desktop + iOS/Android)

**Project Type**: Web application (SPA) in the monorepo `apps/web`

**Performance Goals**: My Board readable ≤ 2 s on mid-range phone/4G (SC-508); initial route JS ≤ 150 KB gzip; parsing a 5,000-record log ≤ 3 s in the Web Worker on a mid-range phone; 60 fps grid focus movement

**Constraints**: CSP `script-src 'self'` (no inline scripts/styles injected at runtime — use CSS files and SVG attributes); no third-party requests (no tiles, fonts or analytics); no hidden fleet data in bundle; no polling (refetch on focus ≥ 60 s); geographic data lazy (≈ 0.2 MB compressed)

**Scale/Scope**: 12 routes, ~30 components, 25–250 players per installation, leaderboard ≤ 250 rows

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | Static assets served without invoking the Worker; heavy ADIF parsing in a browser Web Worker; batches ≤ 500 records; no polling; geo data static and lazy | PASS |
| II | Portable, Club-Owned | No URLs/keys in bundle; club name and Turnstile site key read from `GET /config` at runtime; bundled Natural Earth data, no third-party map service | PASS |
| III | Server-Authoritative | UI renders server-reported shots/scores/ranks only; never submits results; browser fleet verification is read-only confirmation | PASS |
| IV | Immutable Completed Games | History reads finalised standings and revealed fleet; no UI path mutates completed games | PASS |
| V | Hidden Information | Board built only from `/me/games/:id` DTO; fleet board only from `/games/:id/fleet` after reveal; bundle-scan test asserts no fleet data; engine lazy chunk contains no seeds | PASS |
| VI | Security & Privacy | Key held only in component state, never stored; cookie HttpOnly (server); same-origin JSON requests satisfy CSRF contract; open-redirect guard on `next`; CSP-compatible (no inline script) | PASS |
| VII | Test-First | Each story starts with failing component tests and Playwright journeys; axe scans required | PASS |
| VIII | Accessible, Responsive | WCAG 2.2 AA tokens with contrast unit test; HTML grid overlay with keyboard model; distinct symbols + text; 320/768/1280 px e2e; bundled georeferenced vectors | PASS |
| — | Engineering constraints | TypeScript strict; runtime deps limited to React/ReactDOM with justification; typed API contract from `packages/shared` | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/005-game-board-and-member-experience/
├── plan.md
├── research.md
├── data-model.md          # frontend view models
├── quickstart.md
├── contracts/
│   ├── ui-routes.md
│   └── components.md
├── checklists/
│   ├── requirements.md
│   └── ux.md
├── tasks.md
└── analysis.md
```

### Source Code (repository root)

```text
apps/web/
├── index.html                       # no inline script; <script type="module" src="/src/main.tsx">
├── vite.config.ts
├── public/
│   ├── _headers                     # created by 004 (security headers)
│   └── geo/ne-50m.json              # generated by scripts/geo/build-web-geo.ts (committed)
└── src/
    ├── main.tsx  App.tsx  router.ts
    ├── api/        client.ts  errorMessages.ts  hooks.ts (useResource, useConfig, useCurrentGame)
    ├── session/    SessionContext.tsx
    ├── model/      session.ts game.ts board.ts leaderboard.ts (+ *.test.ts mappers)
    ├── views/      WelcomeView JoinView SignInView RecoverView UploadView BoardView
    │               LeaderboardView HistoryView HistoryGameView ProfileView HelpView NotFoundView (.tsx)
    ├── components/ AppShell Nav Counters MachineList ScoreSummary AchievementBadges KeyReveal
    │               FileDropZone UploadPreview ReplaceConfirmDialog UploadProgress ImportSummary
    │               LeaderboardTable MonthSelector FleetVerification MembersOnlyNotice ErrorBanner
    │               SignInDialog ConfirmDialog LiveAnnouncer (.tsx)
    │   └── board/  Board TacticalLayer GeoLayer CellSymbol BoardGrid CellDetails BoardLegend (.tsx)
    │               useGridKeyboard.ts  geometry.ts  useGeoData.ts
    ├── upload/     parse.worker.ts  uploadController.ts
    ├── art/        Logo.tsx  MachineSilhouette.tsx
    ├── strings/    en.ts
    └── styles/     tokens.css  base.css  board.css  (+ contrast.test.ts)

scripts/geo/build-web-geo.ts         # Natural Earth → apps/web/public/geo/ne-50m.json

tests/e2e/
├── fixtures/seed.ts                 # seeds local D1 (players, game, results, completed+revealed game)
├── join.spec.ts  board.spec.ts  returning-upload.spec.ts  leaderboard-history.spec.ts
├── profile.spec.ts  help.spec.ts  errors.spec.ts  a11y.spec.ts  responsive.spec.ts
```

**Structure Decision**: All UI code under `apps/web/src` (ARCHITECTURE §2, §9). View files are thin compositions; logic is in mappers (`model/`), hooks and the upload controller so it can be unit-tested without a browser. Protocol and parsing logic is imported from 003's packages, not re-implemented.

## Complexity Tracking

No constitution violations.
