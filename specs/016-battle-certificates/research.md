# Research: Battle certificates

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-10

Each decision records what was chosen, why, and what else was considered. R-numbers are referenced from the plan, data model and contracts.

## R1. Where certificates are made: in the browser

- **Decision**: The Worker serves one small JSON document per certificate (`GET /games/:id/certificates/:callsign`, [contracts/api-changes.md](contracts/api-changes.md)). The browser draws the certificate and creates the PNG and PDF.
- **Rationale**: Constitution I limits each request to 10 ms CPU and says heavy work runs in the browser. Drawing a 3508 by 2480 image or writing a PDF in the Worker would blow that budget, and Workers have no canvas. The JSON is a handful of indexed reads with no replay (R2), so viewing a certificate costs less than viewing the final standings (SC-1607).
- **Alternatives**: Server-made PDF/PNG (CPU limit, no canvas, would need a paid product such as Browser Rendering: rejected by Constitution I). Building the certificate from existing endpoints in the browser (leaderboard, summary, public board, fleet): four requests, the public board replays contacts on each request and is not available for unrevealed fleets, and the best shot is not public anywhere: rejected.

## R2. Keeping certificate details after finalisation: a frozen certificate record

- **Decision**: New column `game_results.certificate_json` (migration `0006_certificates.sql`). In the batch that finalises a battle, just before the shot records are cleared (ADR-0023), one extra statement stores each ranked player's certificate record, built by a new pure engine function `certificateRecord(shotRecord, fleet)` ([data-model.md](data-model.md)). It holds only: the squares the player hit and missed, each machine they destroyed with its time, and their best shot. It is kept with the final standings permanently.
- **Rationale**: The shot record is cleared at finalisation for privacy, and contacts may be purged after 24 months (ADR-0013). Without a frozen record the board picture, destroyed machines and best shot would either need a replay on every request (CPU, and impossible after purge) or would vanish. The record is smaller than the shot record (no time for each shot), holds no worked station, and is derived from data that is already part of the final standings.
- **One statement, not one per player**: `UPDATE game_results SET certificate_json = json_extract(?2, '$."' || player_id || '"') WHERE game_id = ?1 AND final_rank IS NOT NULL`, with all records in one JSON object. A batch of 250 single-row updates would count as 250 D1 queries, over the 50-query limit. About 0.3 KB a player, so 75 KB for 250 players, well inside D1's statement and parameter limits. Measured by a benchmark task alongside `bench:summary`.
- **Both finalise paths**: the Worker's `summaryStatements` (lazy and scheduled finalisation) and `scripts/admin.ts` `game finalise` call the same engine function.
- **Battles finalised before this feature** (shot records already cleared): on the first certificate request, if the record is missing and the player's contacts are still kept, the Worker builds it once by replaying that player's contacts, which is the same work the public board route already does per request, and stores it with `WHERE certificate_json IS NULL`. If the contacts have been purged, `details` is `null` and the certificate shows numbers and honours only (FR-1617a).
- **Alternatives**: Keep `shots_json` after finalisation (reverses the ADR-0023 privacy decision, keeps a time for every shot: rejected). Replay on every request (CPU per request, fails after purge: rejected). A separate `certificates` table (one more join and one more delete path for the same lifetime as the result row: rejected).

## R3. Hidden information on certificates

- **Decision**: The Worker filters by what is public for that battle:
  - Board picture (`details.board`): only when the fleet was revealed. Hits on an unrevealed fleet would show where machines were (FR-1616).
  - Best shot square: only when revealed. Machine names and the fleet's size: always, because after finalisation the full rules, including the fleet's make-up, are public even for hidden-fleet battles (ADR-0021); positions are not.
  - Never: worked stations, contact times other than destruction times and the best shot, or any unhit machine's position in an unrevealed battle.
- **Rationale**: Constitution V and FR-1650. The certificate must show no more than the final standings, the month in numbers and the revealed fleet already make public, plus the best shot agreed in the clarifications.
- **Tests**: worker tests assert the response for an unrevealed battle has no `board`, no `bestShot.square`, and no cell index anywhere.

## R4. Visibility and caching

- **Decision**: Certificate endpoints reuse `leaderboardCache` (public or members only, FR-1631). Public responses are `public, max-age=3600` like public boards; a finalised battle never changes. `GET /me/certificates` is `private, no-store` like other `/me` routes.
- **Deleted players**: the final standings show "Deleted player"; the certificate endpoint returns `NOT_FOUND` for that entry, and the account deletion in `scripts/admin.ts` also clears `certificate_json` for the player's finalised rows (FR-1603).

## R5. Certificate number

- **Decision**: `WM-<battle>-<code>`, for example `WM-2612B-K7Q4XM2D`: the battle id without the dash (`2026-12b` becomes `2612B`), then the first 40 bits of SHA-256(`installationId:gameId:playerId`) in Crockford base32 (8 characters). The Worker checks the battle's ranked players for a clash and, only then, lengthens the clashing codes to 12 characters, so numbers stay stable and unique (FR-1620).
- **Rationale**: Stable across callsign changes (uses the player id), hides the internal player id, short enough to read out, and carries the battle so a reader can tell at a glance which battle it is for. Crockford base32 avoids I, L, O and U, so it reads well aloud and in print.
- **Alternatives**: `gameId + callsign` (changes with display callsign, not a number). A stored serial (needs a write on first view, and ordering would depend on who looked first: rejected).

## R6. Drawing: one layout, SVG on screen, the same SVG for downloads

- **Decision**: A pure layout function `layoutCertificate(data, options)` returns positioned elements (text runs with font, size, anchor and maximum width; shapes; the board grid; the medal; badges; the QR matrix). `CertificateSvg` renders that layout as an inline SVG with a `viewBox` of 2970 by 2100 (A4 landscape, 0.1 mm units) that scales to any screen. For downloads the same SVG is serialised with its fonts and the club logo embedded as data URIs, loaded into an `Image`, and drawn onto a 3508 by 2480 canvas.
- **Rationale**: One drawing for the screen and both files, so they match (FR-1632) and cannot drift. SVG scales to 360 px wide screens without sideways scrolling and stays sharp. The layout function is unit tested without a browser.
- **Text fitting**: long callsigns and battle names use SVG `textLength` with `lengthAdjust="spacingAndGlyphs"` when the estimated width, from a per-font advance-width table generated from the bundled fonts, exceeds the box. Nothing overlaps or is cut off, whatever the length (edge cases).
- **Content Security Policy** (`apps/web/public/_headers`, unchanged): `style-src 'self'` blocks `<style>` elements and `style` attributes in the page, so `CertificateSvg` uses SVG presentation attributes only (`fill`, `font-family`, `font-size` and so on), and the certificate fonts are declared with `@font-face` in `styles.css` (`font-src 'self'`). For export, the serialised SVG, which may carry its own `<style>` with the fonts as data URIs because an image document is not styled by the page, is loaded as a `data:image/svg+xml` URL (`img-src 'self' data:` allows it; `blob:` images are not allowed). The finished files are offered through an object URL on a download link, which `img-src` does not govern. An e2e test downloads both formats under the real policy.
- **Risk**: Safari has had bugs with fonts in SVG drawn to canvas. The e2e suite runs Chromium only (ADR-0019), so a manual Safari and Firefox check is in [quickstart.md](quickstart.md). If drawing fails, the button reports that this browser cannot create the file and the other format and the view still work (edge case).
- **Alternatives**: Canvas 2D drawing for export and separate HTML/CSS for the screen (two renderers that drift: rejected). `html2canvas` or `dom-to-image` (dependencies, imperfect output: rejected under ADR-0009).

## R7. PNG

- **Decision**: `canvas.toBlob('image/png')` at 3508 by 2480 (A4 at 300 dpi, FR-1632), with a `pHYs` chunk set to 300 dpi (11811 pixels per metre) spliced in after `IHDR`, so print dialogs size it as A4. File name per FR-1633.
- **Rationale**: Built into every target browser; no dependency.

## R8. PDF: a small hand-written writer, image plus invisible text

- **Decision**: `lib/certificate/pdf.ts` writes a one-page PDF 1.4 file, A4 landscape (841.89 by 595.28 pt):
  - the certificate as a JPEG image XObject (`DCTDecode`, from `canvas.toBlob('image/jpeg', 0.92)` at 3508 by 2480), drawn to fill the page;
  - every text run from the layout written again over it in Helvetica (standard Type 1, WinAnsiEncoding, not embedded) with text render mode 3 (invisible), at the same positions and sizes, so the text can be selected, searched and copied (FR-1632);
  - an Info dictionary: Title "Certificate of Service: G4ABC, December 2026", Author (the club name), Subject, Creator "War Machines", CreationDate.
  - Characters outside WinAnsi are replaced in the text layer only (the image keeps them).
- **Rationale**: ADR-0009 allows no runtime dependency beyond React. The writer is about 150 lines, unit tested by parsing its own output (xref offsets, object count, that the callsign text appears in the content stream). JPEG needs no compression code in the browser; PNG inside a PDF would need re-encoding of the pixel data. The invisible-text-over-image technique is what scanners use for searchable PDFs and is read by every PDF viewer.
- **Size**: roughly 0.8 to 1.5 MB per file at quality 0.92.
- **Alternatives**: jsPDF with svg2pdf.js, or pdf-lib with fontkit (vector output, but about 300 to 600 KB of dependency and imperfect SVG pattern support: rejected under ADR-0009). Browser print to PDF (`window.print()` with a print stylesheet): does not give a downloaded file in one action, and page setup varies by browser. Offered as well, as "Print", because it costs nothing.

## R9. QR code: a small hand-written encoder

- **Decision**: `lib/certificate/qr.ts`: byte mode, error correction level M, versions 1 to 10 (up to 213 bytes, ample for `https://<club host>/certificates/2026-12b/DL/G4ABC/P`), all eight masks scored as in ISO/IEC 18004, Reed-Solomon over GF(256). It returns a module matrix that the layout draws as SVG squares.
- **Rationale**: ADR-0009. The encoder is about 250 lines.
- **Verification (as built)**: known-answer tests for the parts the standard publishes (Reed-Solomon codewords for the standard's worked example, the format and version information bit strings, version capacities), plus a round-trip test: a small QR reader written for the test decodes the encoder's matrices (format bits, unmasking, codeword order, byte-mode payload) for lengths up to the 213-byte limit and all eight masks. The plan to generate reference vectors once with a third-party encoder was dropped: running downloaded code to make fixtures was not allowed in the implementation session. A phone scan of a printed certificate is in the [quickstart.md](quickstart.md) walk-through as the end-to-end check.
- **Alternatives**: `qrcode-generator` (MIT, about 20 KB) would be the choice if a dependency were allowed; noted in the ADR in case ADR-0009 is revisited.

## R10. Fonts

- **Decision**: Display: the bundled Black Ops One (OFL), as on the site. Body: bundle **Saira Semi Condensed** Regular and Bold (OFL, Google Fonts) as TTF in `apps/web/public/fonts/` with its licence (TTF so `scripts/font-metrics.ts` can read the advance widths for text fitting). Used only on the certificate, so the site's body font is unchanged.
- **Rationale**: The site's body font is the visitor's system font, so a certificate drawn with it would differ between devices, against FR-1641. A condensed, squared sans suits the military style, has tabular figures for the numbers, and is open licensed as the constitution requires. Fonts are fetched only when a certificate is opened (lazy chunk, R12).
- **Alternatives**: System fonts (differ by device: rejected). Black Ops One for everything (hard to read at small sizes: rejected).

## R11. Look and feel

- **Decision**: Recorded here so it survives later sessions (memory: theme decisions go in the spec set).
  - Page: gunmetal ground `#24282d` with the site's woodland camo as an SVG `<pattern>` at low opacity, framed by a double engraved border (olive-khaki `#bcc47f` outer rule, gunmetal inner rule) with rivets at the corners and stencil corner brackets.
  - Centre panel: the dispatch-paper colour `#e6dec2` with ink `#1f2023` for the citation, so the main text is dark on light for print, as the 014 dispatch card.
  - Header: the War Machines emblem on both sides, club name, "WAR MACHINES" in Black Ops One, and "CERTIFICATE OF SERVICE" stencilled.
  - Citation: "This certifies that" / callsign in Black Ops One, very large / "served in the battle of December 2026 and placed 3rd of 24 operators".
  - Stat strip: four plaques (Points, Accuracy, Machines destroyed, Contacts used) in tabular figures.
  - Honours row: the podium medal (gold `#d4af37`, silver `#c0c4c8`, bronze `#b0703c`, each with ribbon and its name and place in text), the 014 "VICTORY" stamp in `--c-paper-stamp` red at an angle, and the three achievement insignia (one chevron, three chevrons, a full roundel) each named.
  - Lower panels: the battle log (machines destroyed with dates, best shot, club average, options), the mini board, and the verification block (number, finalised date, fleet check, QR code and link).
  - Footer: signature-style line "Issued by [club name]" and "Produced on [date] UTC".
  - No confetti, no gradients that imitate gloss (FR-1640). Colours are fixed constants in `lib/certificate/palette.ts`, not the site's CSS variables, so the theme of the viewer does not change the certificate (FR-1641); `contrast.test.ts` gains the certificate's text pairs.

## R12. Bundle size and loading

- **Decision**: The certificate page and all of `lib/certificate/` are a lazy chunk (`import()` from the route), so the main bundle does not grow. Fonts and the logo are fetched only when the page opens or a download starts.
- **Rationale**: Existing pages are not slowed; the chunk warning limit (600 KB) is respected.

## R13. Where the certificate appears

- **Decision**: Route `/certificates/:gameId/:callsign` (callsign URL-encoded, since portable callsigns contain `/`). Linked from: the battle's history page (own certificate, prominent, when signed in and ranked); each row of the final standings ("Certificate" link); the other player's board page; the profile ("My certificates", from `GET /me/certificates`). Battles not yet final show the line "Certificates are issued once the results are final" on the history page (FR-1602).
- **Profile**: `GET /me/certificates` is one query over the signed-in player's finalised result rows joined to games, with each battle's operator count from a grouped subquery.

## R14. Tests (written first, Constitution VII)

- **Engine** (`packages/game-engine/src/certificate.test.ts`): `certificateRecord` for individual, shared, team and armoured battles; best shot rule (first destroying contact, else first hit, else none); records hold no times other than destruction and best shot.
- **Shared** (`packages/shared`): `medalFor(rank)`, ordinal and "Joint" wording, certificate number formatting and Crockford base32, file name sanitising.
- **Worker** (`apps/worker/test/certificates.test.ts`): finalisation stores records in one statement; values match the standings; unrevealed battles leak no board, square or cell; members-only visibility; not-final, unranked and deleted players get `NOT_FOUND` or `FORBIDDEN`; the backfill path for a battle finalised before this feature, with contacts kept and with contacts purged; `GET /me/certificates`.
- **Web unit** (`apps/web/src/lib/certificate/*.test.ts`): layout fits long names (no element outside its box); QR encoder vectors; PDF writer output parses (header, xref offsets, trailer) and contains the text layer; PNG `pHYs` splice.
- **E2E** (`tests/e2e/certificates.spec.ts`): view, download PDF and PNG (checks file names, PNG dimensions, PDF page size and text), medal and badges per player, signed-out view, members-only redirect, 360 px width with no sideways scrolling, axe scan with no serious or critical violations.
