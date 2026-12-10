# Quickstart: Battle certificates

How to see certificates working and run their checks. What the page and certificate show is in [contracts/ui-certificate.md](contracts/ui-certificate.md); the API is in [contracts/api-changes.md](contracts/api-changes.md).

## Prerequisites

- `npm ci` and the radio-kit sibling folder, as in the README.
- `npm run dev` (local Worker and D1 on :8787, web on :5173). It applies migration `0006_certificates.sql` to the local D1 on start.

## Automated checks

```bash
npm run test:unit          # certificateRecord, medals and placing, number, file names, layout fit, QR known answers and round trip, PDF writer, PNG pHYs
npm run test:integration   # certificate endpoint, finalise stores records in one statement, hidden-information rules, visibility, backfill, /me/certificates
npm run test:e2e -- tests/e2e/certificates.spec.ts   # view, PDF and PNG downloads, medals and badges, signed out, members only, 360 px, axe
npm run bench:summary      # finalise step now including certificate records, 25/50/100/250 players: still well inside 10 ms CPU
npm run ci:local           # everything CI runs
```

## Manual walk-through

Make a battle with `npm run admin -- game prepare`, upload ADIF from `tests/fixtures/synthetic` for several players, and finalise with `npm run admin -- game finalise <YYYY-MM> --allow-early`.

| Scenario | Set-up | Expect |
|---|---|---|
| Own certificate | Sign in as a ranked player; open `/history/<battle>` | "View my certificate"; every value matches the standings and the debrief |
| Winner | The player ranked first | Gold medal "Gold: 1st place" and the "VICTORY" stamp |
| Tie for second | Two players with equal results | Both show "Joint 2nd of N operators" and the silver medal |
| No honours | A player ranked fourth or lower with no badges | "Served with distinction in <battle>" |
| All badges | A player who destroyed the whole fleet | Three insignia, each named |
| Team month | `game prepare <month> --hit-mode team`; destroy the fleet together | "Fleet destroyed together" with the date; credited machines listed |
| Fleet not revealed | Finalise with `revealFleetOnCompletion` off | No board picture; best shot without a square; fleet check says not revealed |
| Replacement battle | A battle that replaced another (spec 015) | Replacement line with the date; file name ends `2026-12b` |
| Portable callsign | Player `DL/G4ABC/P` | Link works; file name `DL-G4ABC-P-war-machines-…`; name fits on the certificate |
| Old battle | A battle finalised before this feature | Certificate with details (built on first view); with contacts purged, numbers and honours only and the "no longer kept" line |
| PDF | "Download PDF" | One A4 landscape page; prints with nothing cut off; callsign and certificate number can be selected and searched |
| PNG | "Download PNG" | 3508 by 2480 pixels; reported as 300 dpi |
| QR code | Scan the code on the printed PDF with a phone | Opens the certificate page |
| Signed out | Open a certificate link in a private window | Same certificate and the verified note; with members-only leaderboards, the sign-in prompt |
| Phone width | 360 px wide | No sideways scrolling; the details list is readable below the certificate |
| Site theme | Switch light and dark | The certificate looks the same |

## Browser checks (manual, CI runs Chromium only)

Download both formats in Firefox and Safari (macOS and iOS) and compare with Chromium. If Safari cannot draw the fonts into the image, the button must report it cleanly (research R6).

## Privacy spot checks

- `curl localhost:8787/api/v1/games/<unrevealed battle>/certificates/<callsign>`: `details.board` is null, no `square`, no worked callsign.
- After `npm run admin -- player delete <callsign>`, that player's certificate link returns 404 and `certificate_json` is NULL for their rows.

## Walk-through results (2026-12-10)

Checked in Chromium (Playwright, desktop and 360 px) against mocked API responses, and by the automated suites:

| Scenario | Result | Covered by |
|---|---|---|
| Own certificate, entry points on history, standings, player board and profile | Pass | `tests/e2e/certificates.spec.ts` |
| Winner, tie for second, no honours, all badges, fleet destroyed together, replacement and ended-early lines, `DL/G4ABC/P` fits | Pass | `apps/web/src/lib/certificate/layout.test.ts` |
| Fleet not revealed: no board, no square, fleet check "not revealed" | Pass | `apps/worker/test/certificates.test.ts`, e2e |
| Old battle: built on first view; with contacts purged, numbers and honours only | Pass | `apps/worker/test/certificates.test.ts` |
| PDF: one A4 landscape page, text layer selectable and searchable (opened and text extracted in a PDF reader) | Pass | e2e, by hand |
| PNG: 3508 by 2480, 300 dpi `pHYs` | Pass | e2e, `export.test.ts` |
| Print: only the certificate, filling an A4 landscape page | Pass (print media screenshot) | by hand |
| Signed out, members only | Pass | e2e |
| 360 px: no sideways scrolling | Pass | e2e |
| Player deleted: 404 and `certificate_json` cleared | Pass | `scripts/test/integration.test.ts` |

**Not yet checked** (needs a person with the devices):

- Scanning the QR code on a printed certificate with a phone. The encoder passes the standard's published values and a round-trip reader, but no independent decoder has read it yet.
- Firefox and Safari (macOS and iOS) downloads.
- A physical print.

