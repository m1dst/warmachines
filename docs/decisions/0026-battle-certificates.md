# ADR-0026: Battle certificates

- **Status:** Accepted
- **Date:** 2026-12-10
- **Features:** [016](../../specs/016-battle-certificates/spec.md), [014](../../specs/014-end-of-game-moments/spec.md)

## Context
Players asked for a certificate for each battle they took part in. It should be in the site's
theme, viewable in the browser and downloadable as PDF and PNG, with any medal and badges and as
much detail as makes sense. The Worker has 10 ms of CPU per request and no canvas (Constitution I).
ADR-0009 allows no runtime dependency beyond React. The shot record that holds the detail is
cleared at finalisation (ADR-0023), contacts may be purged after 24 months (ADR-0013), and a
certificate must never show more than the final standings already make public (Constitution V).

## Decision
- **Made in the browser.** The Worker serves one small JSON document per certificate
  (`GET /games/:id/certificates/:callsign`, and `GET /me/certificates` for the profile list). The
  browser lays out, draws and exports the certificate. Certificates exist only for finalised
  battles and follow the leaderboard's visibility.
- **A frozen certificate record.** Migration 0006 adds `game_results.certificate_json`. The finalise
  batch, in the Worker and in `scripts/admin.ts`, stores every ranked player's record with one
  `UPDATE ... json_extract(?2, '$."' || player_id || '"')` statement just before the shot records
  are cleared (one statement, so 250 players stay inside the 50-query limit). The record holds
  only the squares hit and missed, each machine destroyed with its time, and the best shot; no
  worked station. Battles finalised earlier build it once on first view from the contacts still
  kept; when those are gone, the certificate shows the numbers and honours only. Deleting a player
  clears it.
- **Hidden information.** With the fleet unrevealed there is no board picture and no best-shot
  square; machine names and times only.
- **One layout, three outputs.** A pure function lays the certificate out on an A4 landscape grid
  (2970 by 2100 units of 0.1 mm). The page draws it as an inline SVG with presentation attributes
  only (the CSP has `style-src 'self'`). Downloads serialise that SVG with the fonts and logo as data
  URIs, load it as a `data:` image (the CSP allows `data:` images, not `blob:`), and draw it on a
  3508 by 2480 canvas (A4 at 300 dpi). The PNG gets a 300 dpi `pHYs` chunk.
- **PDF without a library.** A one-page PDF 1.4 writer of about 130 lines embeds the canvas as a
  JPEG and writes every text run again over it in invisible Helvetica (render mode 3), so the text
  can be searched and copied.
- **QR without a library.** About 300 lines: a byte-mode, level M encoder for versions 1 to 10 links to the
  certificate page. It is tested with the standard's published values and a round-trip reader
  written for the tests.
- **Fonts.** Black Ops One for display, as on the site, and Saira Semi Condensed Regular and Bold
  (OFL, bundled) for text, so the certificate looks the same on every device. Text widths come from
  a table generated from the font files (`npm run fonts:metrics`) and long text is squeezed to fit.
- **Certificate number.** `WM-<battle>-<code>`: the code is 8 Crockford base32 characters of
  SHA-256(`installationId:gameId:playerId`), lengthened to 12 only on a clash. Stable across
  callsign changes and does not reveal the player id.
- **Lazy.** The certificate page, its fonts, QR and PDF code load only when a certificate is opened.

## Alternatives
- **Making files in the Worker.** Over the CPU limit and no canvas; would need a paid rendering
  service.
- **Building the certificate from existing endpoints.** Four requests, a replay per view, and the
  best shot is not public anywhere.
- **Keeping `shots_json` after finalisation.** Reverses the ADR-0023 privacy decision.
- **jsPDF, pdf-lib, qrcode-generator or html2canvas.** Hundreds of KB, or imperfect SVG output, and
  against ADR-0009. `qrcode-generator` would be the choice if ADR-0009 is ever relaxed.
- **System fonts.** The certificate would differ between devices.

## Consequences
- Each finalised result row carries about 0.3 KB more; finalising 250 players measured 3.18 ms
  against the 4 ms budget.
- The PDF is an image with a text layer, not vector: it prints sharply at A4 but does not scale
  beyond it.
- Drawing an SVG with embedded fonts onto a canvas has had browser bugs (notably Safari); the e2e
  suite covers Chromium only (ADR-0019), so other browsers are checked by hand, and a failed
  download says so and offers the other format.
