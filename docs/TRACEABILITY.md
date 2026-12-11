# Traceability

Maps each functional requirement to the tests that check it (Constitution: requirements carry
stable IDs and `docs/TRACEABILITY.md` maps them to tests). Paths are from the repository root.
Earlier specs still list their own traceability tasks; their rows are to be added here.

## 017 Fog and thick fog

Spec: [specs/017-fog-of-war/spec.md](../specs/017-fog-of-war/spec.md). Decision:
[ADR-0027](decisions/0027-fog.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1701 | Optional `fog` rule, "fog" or "thick"; nothing changes without it | `packages/game-engine/test/fog.test.ts` (fog rule: accepts and rejects; a rules change, not an engine change); `apps/worker/test/fog.test.ts` (a month without fog is unchanged); `scripts/test/unit.test.ts` (game.defaultRules refuses `"fog": true`); every existing test (SC-1704) |
| FR-1702 | Fog never changes a result | `packages/game-engine/test/fog.test.ts` (fog never changes a result, 4 modes); `apps/worker/test/fog.test.ts` (every result is as without fog; final responses equal the month without fog) |
| FR-1703 | No mask or map in any response while fogged | `apps/worker/test/fog.test.ts` (the mask and rules hash are withheld; no square is blocked); `apps/web/src/web.test.tsx` (a fogged board loads no map); `tests/e2e/fog.spec.ts` (no map file requested) |
| FR-1704 | A shot on a blocked square is a plain miss or "fired" | `apps/worker/test/fog.test.ts` (a blocked square is a plain miss); `packages/game-engine/test/fog.test.ts` (shows fired squares only) |
| FR-1705 | Thick fog reveals no hit, position, score or rank | `apps/worker/test/fog.test.ts` (thick fog: the same whatever the fleet, individual and team); `packages/game-engine/test/fog.test.ts` (the fogged view is the same whatever the fleet, 200 seeds per mode); `apps/web/src/lib/seen-board.test.ts` (thick fog); `apps/web/src/web.test.tsx` (thick fog) |
| FR-1706 | Thick-fog leaderboard: players and shots fired only | `apps/worker/test/fog.test.ts` (thick fog leaderboard; fog leaderboard not fogged); `apps/web/src/web.test.tsx` (the fogged leaderboard lists callsigns and shots fired); `tests/e2e/fog.spec.ts` (a leaderboard without scores) |
| FR-1707 | Clears at finalisation, not at month end | `apps/worker/test/fog.test.ts` (thick fog holds through the grace window) |
| FR-1708 | Drifting fog, no map, labels readable | `apps/web/src/web.test.tsx` (fog board); `tests/e2e/fog.spec.ts` (status line, drifting layers, readable labels, no map) |
| FR-1709 | Palette, contrast, reduced motion, thick denser, named in text | `apps/web/src/contrast.test.ts` (fog contrast; thick fog is denser); `tests/e2e/fog.spec.ts` (reduced motion: the fog stands still; accessibility scans); `apps/web/src/web.test.tsx` (says what is hidden) |
| FR-1710 | The fog lifts once per browser before the replay | `apps/web/src/web.test.tsx` (fog clearing: lifts once per browser, then the replay starts after it); `tests/e2e/fog.spec.ts` (the fog lifts once on the finalised month) |
| FR-1711 | `game prepare --fog [thick]` and `game.defaultRules` | `scripts/test/unit.test.ts` (--fog gives fog, --fog thick gives thick fog, anything else is refused; describes fog in the prepare summary; game.defaultRules); `apps/worker/test/fog.test.ts` (game.defaultRules with "fog": "thick") |
| FR-1712 | Rules, help, What counts, options page and docs explain fog | `apps/web/src/web.test.tsx` (What counts shows the fog; next battle links to option-fog; every rules field has an options row); `tests/e2e/fog.spec.ts` (Help has a Fog section); README, docs/OPERATIONS.md §4.9e, docs/ARCHITECTURE.md and ADR-0027 checked by hand |
| FR-1713 | No em dash in website text | A search of `apps/web/src` and `apps/web/index.html` for the em dash (U+2014) finds none (checked by hand, task T043) |
| SC-1701 | No mask or map in any fogged response | `apps/worker/test/fog.test.ts` (fog: rules; fog: the board) |
| SC-1702 | No position, hit, score or rank in thick fog | `apps/worker/test/fog.test.ts` (byte-identical responses for two fleets); `packages/game-engine/test/fog.test.ts` (200 seeds per mode) |
| SC-1703 | Identical final results with and without fog | `packages/game-engine/test/fog.test.ts` (fog never changes a result); `apps/worker/test/fog.test.ts` (final responses equal the month without fog) |
| SC-1704 | Existing tests pass unchanged for months without fog | `apps/worker/test/fog.test.ts` (a month without fog is unchanged); every existing test passes unchanged (`npm test`, `npm run test:e2e`) |
| SC-1705 | Fogged board and clearing pass accessibility checks | `tests/e2e/fog.spec.ts` (accessibility scans; reduced motion); `apps/web/src/contrast.test.ts` (fog contrast) |
| SC-1706 | Strength and clearing date readable at once | `apps/web/src/web.test.tsx` (says what is hidden and when it clears); `tests/e2e/fog.spec.ts` (status line) |

## 016 Battle certificates

Spec: [specs/016-battle-certificates/spec.md](../specs/016-battle-certificates/spec.md). Decision:
[ADR-0026](decisions/0026-battle-certificates.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1601 | A certificate for every ranked player of every finalised battle, and no other | `apps/worker/test/certificates.test.ts` (records stored at finalisation; matches the final standings); `scripts/test/integration.test.ts` (admin finalise stores one record per ranked player) |
| FR-1602 | No certificate until results are final; says why | `apps/worker/test/certificates.test.ts` (refuses battles that are not final); `apps/web/src/pages/Certificate.test.tsx` (explains that certificates wait for final results) |
| FR-1603 | No certificate for a deleted player | `apps/worker/test/certificates.test.ts` (refuses deleted players); `scripts/test/integration.test.ts` (player delete clears certificate records) |
| FR-1610 | Club name, title, battle name, dates, board, callsign | `apps/web/src/lib/certificate/layout.test.ts` (content US1; header; battle dates); `apps/worker/test/certificates.test.ts` (matches the final standings) |
| FR-1611 | Placing, points, accuracy, machines destroyed, contacts used | `packages/shared/test/certificate.test.ts` (medals and placing); `apps/web/src/lib/certificate/layout.test.ts` (content US1, contacts and 0% accuracy); `apps/worker/test/certificates.test.ts` (matches the final standings; tied players) |
| FR-1612 | Podium medal, VICTORY stamp, achievement badges named | `packages/shared/test/certificate.test.ts` (medals); `apps/web/src/lib/certificate/layout.test.ts` (honours US3); `apps/worker/test/certificates.test.ts` (medal and victory; ties share the medal); `tests/e2e/certificates.spec.ts` (fourth place: no medal) |
| FR-1613 | Fleet destroyed together, machines credited by name | `apps/worker/test/certificates.test.ts` (team months: fleet destroyed together); `packages/game-engine/test/certificate.test.ts` (credited machines); `apps/web/src/lib/certificate/layout.test.ts` (fleet destroyed together has its date) |
| FR-1614 | Machines destroyed, oldest first, with UTC dates | `packages/game-engine/test/certificate.test.ts` (destroyed machines oldest first); `apps/web/src/lib/certificate/layout.test.ts` (battle details US4; two columns) |
| FR-1615 | Best shot or "No hits this battle"; no station, no square while unrevealed | `packages/game-engine/test/certificate.test.ts` (best shot cases); `apps/web/src/lib/certificate/layout.test.ts` (best shot without a machine, without a square, no hits); `apps/worker/test/certificates.test.ts` (hidden information) |
| FR-1616 | Board picture only for a revealed fleet, distinct symbols, unfound outlined | `apps/web/src/lib/certificate/layout.test.ts` (the board; no board when not revealed); `apps/worker/test/certificates.test.ts` (unrevealed fleet: no board); `apps/web/src/contrast.test.ts` (board symbols); `tests/e2e/certificates.spec.ts` (fleet kept secret: no board) |
| FR-1617a | Details outlast contact retention; older battles fall back to numbers and honours | `apps/worker/test/certificates.test.ts` (records stored at finalisation; built once on first request; contacts removed gives no details); `apps/web/src/lib/certificate/layout.test.ts` (no details when no longer kept); `scripts/test/integration.test.ts` |
| FR-1617 | Club average and playing options that differ from the defaults | `apps/web/src/lib/certificate/layout.test.ts` (names the options that differ; content US1); `apps/worker/test/certificates.test.ts` (matches the final standings) |
| FR-1618 | Ended early or replaced another, with the date | `apps/web/src/lib/certificate/layout.test.ts` (says when a battle replaced another or ended early) |
| FR-1620 | Stable, unique certificate number revealing nothing hidden | `packages/shared/test/certificate.test.ts` (certificate number); `apps/worker/test/certificates.test.ts` (stable number and path) |
| FR-1621 | Results date, produced date, fleet check, link and QR code | `apps/web/src/lib/certificate/layout.test.ts` (verification US5; fleet check); `apps/web/src/lib/certificate/qr.test.ts`; `tests/e2e/certificates.spec.ts` (verifies the fleet) |
| FR-1622 | Own page with a "matches the final standings" note | `apps/web/src/pages/Certificate.test.tsx` (verified note and details); `tests/e2e/certificates.spec.ts` (the certificate shows and verifies) |
| FR-1630 | Reachable from the battle page, profile and final standings | `tests/e2e/certificates.spec.ts` (history page and final standings; profile) |
| FR-1631 | Follows leaderboard visibility | `apps/worker/test/certificates.test.ts` (follows the leaderboard visibility setting); `apps/web/src/pages/Certificate.test.tsx` (asks a signed-out visitor to sign in); `tests/e2e/certificates.spec.ts` (members-only results) |
| FR-1632 | PDF (A4 landscape, selectable text) and PNG (3508 x 2480) | `apps/web/src/lib/certificate/pdf.test.ts`; `apps/web/src/lib/certificate/export.test.ts` (300 dpi pHYs); `tests/e2e/certificates.spec.ts` (downloads a PNG and a PDF) |
| FR-1633 | File names from callsign and battle id | `packages/shared/test/certificate.test.ts` (file names and paths) |
| FR-1634 | Download progress, no double start, clear failure | `apps/web/src/pages/Certificate.test.tsx` (says plainly when this browser cannot make the file; busy state) |
| FR-1635 | Profile lists finalised battles newest first with links | `apps/worker/test/certificates.test.ts` (my certificates, newest first, privately; needs a signed-in player); `tests/e2e/certificates.spec.ts` (my certificates on the profile page) |
| FR-1640 | Gunmetal and camo palette, site fonts, military motifs | `apps/web/src/contrast.test.ts` (certificate colours); the look itself is checked by hand (no automated test) |
| FR-1641 | Same certificate in light and dark themes and on every device | Manual check in [quickstart.md](../specs/016-battle-certificates/quickstart.md) (site theme row); the fixed palette is covered by `apps/web/src/contrast.test.ts` |
| FR-1642 | Fits 360 px; every fact as text; honours named | `tests/e2e/certificates.spec.ts` (360 px; accessibility check); `apps/web/src/pages/Certificate.test.tsx` (details list); `apps/web/src/lib/certificate/layout.test.ts` (badges named; board text description) |
| FR-1643 | Keyboard operable, visible focus, AA contrast | `apps/web/src/contrast.test.ts` (certificate contrast, WCAG 2.2 AA); `tests/e2e/certificates.spec.ts` (accessibility check) |
| FR-1650 | No hidden positions or fleet layout | `apps/worker/test/certificates.test.ts` (unrevealed fleet: no board, no square, no fleet cell); `tests/e2e/certificates.spec.ts` (fleet kept secret: no square anywhere) |
| FR-1651 | No worked station or contact details | `apps/worker/test/certificates.test.ts` (never a worked station); `packages/game-engine/test/certificate.test.ts` (keeps no time other than destructions and the best shot) |
| FR-1660 | Game options page explains certificates per option | `tests/e2e/a11y-smoke.spec.ts` (the `/options` page passes the accessibility scan); the Certificates subsection's wording is checked by hand (no automated test) |
