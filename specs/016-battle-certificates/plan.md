# Implementation Plan: Battle certificates

**Branch**: `016-battle-certificates` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/016-battle-certificates/spec.md`

## Summary

Every ranked player in a finalised battle gets a Certificate of Service in the gunmetal and camo style: one A4 landscape page with their callsign, placing, numbers, podium medal, VICTORY stamp, achievement insignia, battle log, a mini board (revealed fleets only), and a verification block with a certificate number and QR code. It can be viewed in the page and downloaded as PDF (with selectable text) or PNG (300 dpi A4).

The server's part is small. A new column `game_results.certificate_json` holds a frozen certificate record per ranked player, written by one statement in the existing finalise batch, before the shot records are cleared. Two read-only endpoints serve it: `GET /games/:id/certificates/:callsign` (public or members only, like the leaderboard) and `GET /me/certificates`. Everything visual happens in the browser in a lazy chunk. One layout function feeds an inline SVG for the screen, and the same SVG is drawn to canvas for PNG and for a hand-written one-page PDF writer with an invisible text layer. A hand-written QR encoder keeps to ADR-0009, which allows no runtime dependency beyond React.

## Technical Context

**Language/Version**: TypeScript 5.9 (`strict`), ES2022, SVG, CSS with custom properties

**Primary Dependencies**: React 19 and Vite 8 (web); Cloudflare Workers with D1 (Wrangler 4); workspace packages `@war-machines/shared`, `@war-machines/game-engine`; `@sdarc/radio-kit`. No new runtime dependency (ADR-0009): the PDF writer (R8) and QR encoder (R9) are hand-written. New bundled asset: Saira Semi Condensed (OFL) for the certificate body text (R10)

**Storage**: D1, new column `game_results.certificate_json` (migration `0006_certificates.sql`). Nothing stored in the browser

**Testing**: Vitest 4.1 (`game-engine`, `shared`, `web` with jsdom, `worker` with the Workers pool); Playwright 1.65 with `@axe-core/playwright` (Chromium, desktop and mobile projects)

**Target Platform**: Latest two versions of Chrome, Edge, Firefox and Safari, desktop and mobile; Cloudflare Workers Free plan

**Project Type**: Web application in the monorepo (`apps/web`, `apps/worker`, `packages/*`, `scripts/`)

**Performance Goals**: Certificate page usable within 2 s on a typical phone; a download made within 10 s on a typical phone (SC-1602); certificate endpoint at most 8 D1 queries and well under 10 ms CPU with no replay; the extra finalise statement keeps the 250-player finalise inside the CPU and query limits (measured by `bench:summary`)

**Constraints**: 10 ms CPU and 50 D1 queries per request (one statement for all records, R2); no hidden fleet positions or worked stations in any response (Constitution V and VI, R3); certificates must outlast the 24-month contact retention (FR-1617a); CSP-compatible with the existing `_headers` policy, unchanged (`style-src 'self'`, `font-src 'self'`, `img-src 'self' data:`): the on-screen SVG is styled only with presentation attributes, never a `<style>` element or `style` attribute; its fonts load through `@font-face` in `styles.css`; the export image is loaded from a `data:` URL, not `blob:` (research R6); WCAG 2.2 AA; 360 px width; main bundle unchanged (lazy chunk)

**Scale/Scope**: 25 to 250 players per battle, one record each (about 0.3 KB); 2 new endpoints; 1 new page; 4 pages touched (`/history/:id`, `/history/:id/:callsign`, `/profile`, `/options`)

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| # | Principle | How this plan complies | Status |
|---|---|---|---|
| I | Free-Tier First | One Worker, no new services. Drawing, PNG and PDF are made in the browser. The endpoint reads stored rows with no replay; the one-off backfill for older battles replays one player, as the existing public board route does. Finalise gains one statement, not one per player; `bench:summary` extended and `FREE_TIER_BUDGET.md` updated | PASS |
| II | Portable, Club-Owned | Additive migration applied by the existing idempotent setup and deploy. Club name, logo and site address come from existing settings and the request's origin; nothing club-specific in source | PASS |
| III | Server-Authoritative, Deterministic | Ranks, points, medals (from rank), achievements and records all come from the server; `certificateRecord` is a pure engine function of the shot record, fleet and rules; the browser only draws | PASS |
| IV | Immutable Completed Games | The record is written once, in the finalise batch or once on first view (`WHERE certificate_json IS NULL`), and never changed. Scoring is untouched, so no rules or engine version bump. Records outlast contact retention, like the final standings (ADR-0013) | PASS |
| V | Hidden Information Stays Hidden | Unrevealed battles: no board picture, no squares, no cell indices (R3). Fleet make-up and machine names are already public after finalisation (ADR-0021). Worker tests assert it | PASS |
| VI | Security and Privacy | The record holds less than the shot record it replaces (no time per shot, no worked station). Cleared on account deletion. Read-only routes: no new CSRF surface. Visibility follows the leaderboard setting | PASS |
| VII | Test-First | Engine, shared, worker, web-unit and e2e tests listed in R14 are written first for each story | PASS |
| VIII | Accessible, Responsive | Text details list with every fact; medals and badges named in text; distinct board symbols; keyboard-operable buttons with visible focus; busy and error states announced; axe scan; 360 px. Certificate colours contrast-tested | PASS |
| - | Engineering constraints | TypeScript strict; types in `packages/shared` with the api-v1 contract change log; ADR-0026 records the certificate record and the no-dependency PDF/QR choice; OFL font licence bundled | PASS |

No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/016-battle-certificates/
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R14
├── data-model.md        # Phase 1: certificate record, API types, helpers
├── quickstart.md        # Phase 1: how to see and test certificates
├── contracts/
│   ├── api-changes.md   # Delta to the 006 api-v1 contract
│   └── ui-certificate.md  # The page, the certificate's areas, entry points
├── checklists/
│   └── requirements.md
└── tasks.md             # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
migrations/
└── 0006_certificates.sql                 # game_results.certificate_json

packages/game-engine/src/
└── certificate.ts (+ .test.ts)           # new, pure: certificateRecord(shotRecord, fleet, rules)

packages/shared/src/
├── api.ts                                # CertificateResponse, CertificateDetails, CertificateBoard,
│                                         # MyCertificatesResponse, Medal
└── certificate.ts (+ .test.ts)           # new: medalFor, placing, certificateNumber, crockford32,
                                          # certificateFileName

apps/worker/src/
├── routes/games.ts                       # GET /games/:id/certificates/:callsign
├── routes/me.ts                          # GET /me/certificates
├── services/certificates.ts              # new: load record, backfill once, build response with R3 filtering
└── services/summary.ts                   # summaryStatements: store records before clearing shots
apps/worker/test/
└── certificates.test.ts                  # new

scripts/
├── admin.ts                              # game finalise stores records; player delete clears them
├── bench-summary.ts                      # include the certificate statement
└── font-metrics.ts                       # new: advance-width tables from the bundled fonts

apps/web/public/fonts/
├── SairaSemiCondensed-Regular.woff2      # new (OFL)
├── SairaSemiCondensed-Bold.woff2         # new (OFL)
└── OFL-SairaSemiCondensed.txt

apps/web/src/
├── App.tsx                               # route /certificates/:gameId/:callsign (lazy)
├── lib/certificate/
│   ├── palette.ts, metrics.ts            # fixed colours; generated font metrics
│   ├── layout.ts (+ .test.ts)            # layoutCertificate
│   ├── qr.ts (+ .test.ts)                # QR encoder, known answers and a round-trip reader
│   ├── render-svg.tsx                    # CertificateSvg
│   ├── export.ts (+ .test.ts)            # SVG to canvas, PNG pHYs, JPEG
│   └── pdf.ts (+ .test.ts)               # one-page PDF writer
├── lib/fleet-check.ts                    # moved from Game.tsx, shared with the history page
├── pages/Certificate.tsx                 # new page: actions, note, SVG, details list, states
├── pages/Game.tsx                        # entry points on history and player board pages
├── pages/Profile.tsx                     # "My certificates"
├── pages/Options.tsx                     # "Certificates" subsection
├── contrast.test.ts                      # certificate colour pairs
└── styles.css                            # page styles (the certificate itself is styled inside its SVG)

tests/e2e/
└── certificates.spec.ts                  # new

docs/
├── decisions/0026-battle-certificates.md # new ADR
├── FREE_TIER_BUDGET.md                   # finalise benchmark with records; certificate endpoint cost
├── OPERATIONS.md                         # certificates, retention, deletion
├── ARCHITECTURE.md                       # certificate flow
└── TRACEABILITY.md                       # FR-16xx to tests
specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md   # change log + new endpoints
README.md                                 # feature list
```

**Structure Decision**: Use the existing monorepo layout. The pure record builder sits beside `summary.ts` in the engine, so the Worker and the admin CLI share it. Display rules that need no browser (medals, placing, numbers, file names) go in `packages/shared` so the Worker and web agree. Everything visual is in `apps/web/src/lib/certificate/`, loaded lazily, split into testable pure parts (layout, QR, PDF) and thin browser parts (SVG render, canvas export).

## Delivery order

Each step can ship on its own; later steps build on earlier ones.

1. **Foundation**: migration, `certificateRecord`, finalise statement (Worker and CLI), shared helpers, `GET /games/:id/certificates/:callsign` with R3 filtering and backfill. Tests first.
2. **Story 1 (P1), view**: fonts and metrics, palette, layout, SVG render, certificate page with details list and states, history page entry point.
3. **Story 3 (P1), honours**: medal, VICTORY stamp, insignia, fleet destroyed together (drawn in the layout from step 2's data).
4. **Story 2 (P1), downloads**: export to canvas, PNG with `pHYs`, PDF writer, Print, busy and error states, file names.
5. **Story 4 (P2), details**: battle log, best shot, mini board, club average, options, ended-early line.
6. **Story 5 (P2), share and check**: QR encoder, verification block and note, links from standings and player boards, members-only handling, Copy link.
7. **Story 6 (P3), profile**: `GET /me/certificates` and "My certificates".
8. **Wrap-up**: Options page subsection, ADR-0026, docs, api-v1 change log, traceability, benchmark.

## Complexity Tracking

None.
