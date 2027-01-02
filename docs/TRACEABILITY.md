# Traceability

Maps each functional requirement to the tests that check it (Constitution: requirements carry
stable IDs and `docs/TRACEABILITY.md` maps them to tests). Paths are from the repository root.
Every spec has a section, newest first. `npm run traceability` checks the links (CI runs it):
every requirement a spec defines has a row, and every test file a row names exists.

## 020 Organiser area

Spec: [specs/020-organiser-area/spec.md](../specs/020-organiser-area/spec.md). Decision:
[ADR-0034](decisions/0034-organiser-area.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-2001 | A registered, active player with a key may be an organiser; nothing changes without one | `scripts/test/integration.test.ts` (organiser role); `apps/worker/test/organiser-access.test.ts` (refuses whoever cannot be one; /auth/me) |
| FR-2002 | Command line grants, removes and lists; first and last organiser | `scripts/test/integration.test.ts` (organiser role); `tests/e2e/organiser.spec.ts` (US1) |
| FR-2003 | Organisers add, remove and step down; never none left | `apps/worker/test/organiser-access.test.ts` (adding organisers; removing organisers); `apps/web/src/pages/organiser/area.test.tsx` (Organisers page) |
| FR-2004 | Role checked on every request | `apps/worker/test/organiser-access.test.ts` (ends access on the next request); `apps/worker/test/organiser-accounts.test.ts` (loses the role while a change is under way) |
| FR-2005 | Everyone else gets the unknown address answer | `apps/worker/test/organiser-access.test.ts` (the organiser area exists only for active organisers) |
| FR-2006 | Link for organisers only; the public site names none | `apps/worker/test/organiser-access.test.ts` (tells nobody else who the organisers are); `apps/web/src/pages/organiser/area.test.tsx` (the way in) |
| FR-2007 | Own key needed for adding, codes and deletion; never filled in | `apps/worker/test/organiser-accounts.test.ts` (re-entering the key; recovery codes; deletion); `apps/web/src/pages/organiser/ActionForm.test.tsx`; `apps/web/src/pages/organiser/Dashboard.test.tsx` (warns when this browser remembers the key) |
| FR-2008 | Nothing on your own account | `apps/worker/test/organiser-accounts.test.ts` (refuses every action on the organiser's own account); `apps/web/src/pages/organiser/Account.test.tsx` (a sentence instead of actions) |
| FR-2009 | Other organisers are protected, apart from restoring and handicap | `apps/worker/test/organiser-accounts.test.ts` (protects other organisers); `apps/web/src/pages/organiser/Account.test.tsx` (a sentence instead of actions) |
| FR-2010 | Changing a key needs the current key | `apps/worker/test/auth.test.ts` (key rotation) |
| FR-2011 | Same-origin check and 60 changes an hour | `apps/worker/test/organiser-access.test.ts` (refuses another origin, and the 61st change in an hour) |
| FR-2012 | List, pages, search and filters | `apps/worker/test/organiser-accounts.test.ts` (finding accounts); `apps/web/src/pages/organiser/Accounts.test.tsx` |
| FR-2013 | What an account page shows | `apps/worker/test/organiser-accounts.test.ts` (shows what one account holds); `apps/web/src/pages/organiser/Account.test.tsx` (account page) |
| FR-2014 | No access key yet, explained | `apps/worker/test/organiser-accounts.test.ts` (searches and filters by label); `apps/web/src/pages/organiser/Account.test.tsx` (explains what it means) |
| FR-2015 | Same effect and same rules as the command line | `scripts/test/organiser-parity.test.ts`; `scripts/test/account-commands.test.ts` |
| FR-2016 | All or nothing, refused with a reason | `apps/worker/test/organiser-accounts.test.ts` (guarded change; suspending, restoring and signing out) |
| FR-2017 | Deletion: callsign typed, consequences said, callsign not kept | `apps/worker/test/organiser-accounts.test.ts` (deletion); `apps/web/src/pages/organiser/Account.test.tsx` (deletes only with the callsign typed in); `tests/e2e/organiser.spec.ts` (US6) |
| FR-2018 | Recovery code shown once and kept nowhere | `apps/worker/test/organiser-accounts.test.ts` (recovery codes); `apps/web/src/pages/organiser/RecoveryCodeDialog.test.tsx`; `tests/e2e/organiser.spec.ts` (US3) |
| FR-2019 | What is waiting, with counts and links | `apps/worker/test/organiser-accounts.test.ts` (dashboard); `apps/web/src/pages/organiser/Dashboard.test.tsx`; `tests/e2e/organiser.spec.ts` (US5) |
| FR-2020 | The month and the newest 20 actions | `apps/worker/test/organiser-accounts.test.ts` (dashboard; history of organiser actions); `apps/web/src/pages/organiser/Dashboard.test.tsx` |
| FR-2021 | No hidden position, seed or result | `apps/worker/test/organiser-leak.test.ts` |
| FR-2022 | No contacts, locators, keys, tokens or stored forms | `apps/worker/test/organiser-accounts.test.ts` (never a secret, a contact or a square) |
| FR-2023 | Command-line jobs have no address | `apps/worker/test/organiser-access.test.ts` (offers only the addresses in the contract) |
| FR-2024 | Reason of 1 to 300 characters; one entry with each change | `apps/worker/test/organiser-access.test.ts` (needs a reason); `apps/worker/test/organiser-accounts.test.ts` (guarded change; records the organiser by id) |
| FR-2025 | Reading is not recorded; normal audit retention | `apps/worker/test/organiser-accounts.test.ts` (records nothing when read); `apps/worker/test/lifecycle.test.ts` (audit retention) |
| FR-2026 | Role in export, backup and restore; gone with the account | `apps/worker/test/imports.test.ts` (exports the organiser role to organisers only); `scripts/test/integration.test.ts` (backup and restore); `apps/worker/test/organiser-accounts.test.ts` (deleting takes the role with it) |
| FR-2027 | Privacy page | `apps/web/src/pages/Privacy.test.tsx` (says what organisers can see and do) |
| FR-2028 | Theme, phone, keyboard, accessibility | `tests/e2e/a11y-smoke.spec.ts` (the organiser area); `apps/web/src/contrast.test.ts` |
| FR-2029 | Normal dashes only | A search of every added line for the em dash (U+2014) finds none (checked by hand, task T065) |
| FR-2030 | Operations guide | [OPERATIONS.md](OPERATIONS.md) section 3.8, checked by hand |
| FR-2031 | ADR, and pointers from ADR-0004, spec 007 and the architecture | [ADR-0034](decisions/0034-organiser-area.md), checked by hand |
| SC-2001 | Recovery code within a minute on a phone | 20 s at 360 px, by a scripted browser at a human-like pace, 2027-01-02 (task T066); the steps are in `tests/e2e/organiser.spec.ts` (US3) |
| SC-2002 | Suspend within 30 seconds of opening the dashboard | 14 s at 360 px, by a scripted browser at a human-like pace, 2027-01-02 (task T066); the steps are in `tests/e2e/organiser.spec.ts` (US4, US5) |
| SC-2003 | Site and command line leave the same data | `scripts/test/organiser-parity.test.ts` |
| SC-2004 | No leak in any kind of month | `apps/worker/test/organiser-leak.test.ts` |
| SC-2005 | Same answer as an unknown address for every address and method | `apps/worker/test/organiser-access.test.ts` (answers everyone else exactly as an unknown address does) |
| SC-2006 | A session without the key is not enough | `apps/worker/test/organiser-access.test.ts` (needs the organiser's own key); `apps/worker/test/organiser-accounts.test.ts` (recovery codes; deletion); `apps/worker/test/auth.test.ts` (key rotation) |
| SC-2007 | Always an active organiser left | `apps/worker/test/organiser-access.test.ts` (keeps at least one when two act at the same moment) |
| SC-2008 | Cost for 250 accounts | `apps/worker/test/organiser-accounts.test.ts` (cost); figures in [FREE_TIER_BUDGET.md](FREE_TIER_BUDGET.md) |
| SC-2009 | Existing tests unchanged without organisers | Every existing test passes unchanged (`npm test`, `npm run test:e2e`); checked by hand (task T065) |

## 019 Mode groups

Spec: [specs/019-mode-groups/spec.md](../specs/019-mode-groups/spec.md). Decision:
[ADR-0029](decisions/0029-mode-groups.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1901 | Phone, digital and CW, alone, together or with named modes; "any mode" stays on its own | `packages/shared/test/mode-groups.test.ts` (expandModeChoice, parseModeChoice); `scripts/test/integration.test.ts` (mode groups) |
| FR-1902 | A contact counts under a group when its normalised mode is a member | `apps/worker/test/imports.test.ts` (mode groups); `packages/game-engine/test/scoring.test.ts` (mode groups); the members' own tests are in radio-kit |
| FR-1903 | Picture and unrecognised modes are in no group and count only when named | `packages/shared/test/mode-groups.test.ts` (never counts picture modes); `apps/worker/test/imports.test.ts` (mode groups: SSTV, ATV, FAX, FOO) |
| FR-1904 | Months without groups behave and read exactly as before | `packages/shared/test/mode-groups.test.ts` (named lists as before); `apps/web/src/web.test.tsx` (mode groups); `apps/worker/test/lifecycle.test.ts` (template without groups); every existing test passes unchanged |
| FR-1905 | A month's members are fixed when it is created | `packages/game-engine/test/scoring.test.ts` (follows the saved list, not the installed kit); `apps/worker/test/lifecycle.test.ts` (expands the template again) |
| FR-1906 | The same rule in the preview, the server and scoring | `apps/worker/test/imports.test.ts` (the server stores exactly what the preview counts); `apps/web/src/web.test.tsx` (mode groups: preview counter) |
| FR-1907 | Groups wherever modes are chosen; changes follow ADR-0014 | `scripts/test/integration.test.ts` (mode groups: prepare; set-modes with groups; default rules) |
| FR-1908 | The admin tools refuse other, picture, all with anything else and an empty list | `packages/shared/test/mode-groups.test.ts` (parseModeChoice refusals); `scripts/test/integration.test.ts` (refuses all with anything else, and the words other and picture) |
| FR-1909 | Groups described in plain words on every page | `packages/shared/test/mode-groups.test.ts` (wording); `apps/web/src/web.test.tsx` (mode groups); `apps/web/src/lib/certificate/layout.test.ts` (names a mode group month in words) |
| FR-1910 | The live spots map applies a month's groups | `apps/web/src/lib/live-spots.test.ts` (mode groups) |
| FR-1911 | Options page, Help, README, operations guide and ADR | `apps/web/src/web.test.tsx` (the options page offers the groups); `tests/e2e/mode-groups.spec.ts` |
| FR-1912 | The rules version is raised | `packages/game-engine/test/fog.test.ts` (rules version); `packages/game-engine/test/defaults.test.ts` (modeChoice) |
| FR-1913 | Normal dashes only | A search of every changed file for the em dash (U+2014) finds none (checked by hand, task T039) |
| SC-1901 | A phone month counts every voice contact | `apps/worker/test/imports.test.ts` (a phone month counts voice contacts) |
| SC-1902 | Preview and server agree for every mode and combination | `apps/worker/test/imports.test.ts` (the server stores exactly what the preview counts) |
| SC-1903 | Existing months byte-identical | Every existing test passes unchanged (`npm test`, `npm run test:e2e`); checked by hand (task T040) |
| SC-1904 | Replay unaffected by a later grouping | `packages/game-engine/test/scoring.test.ts` (follows the saved list, not the installed kit) |
| SC-1905 | One admin command sets a group | `scripts/test/integration.test.ts` (prepares a phone month) |
| SC-1906 | No internal names, empty lists or repeated modes on any page | `apps/web/src/web.test.tsx` (mode groups); `packages/shared/test/mode-groups.test.ts` (wording) |

## 018 Fog handicaps

Spec: [specs/018-player-fog-handicap/spec.md](../specs/018-player-fog-handicap/spec.md). Decision:
[ADR-0028](decisions/0028-fog-handicap.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1801 | A player may carry a fog or thick fog handicap; nothing changes without one | `apps/worker/test/handicap.test.ts` (a handicapped player's own view: none is unchanged); every existing test passes unchanged (SC-1804); `scripts/test/integration.test.ts` (player handicap) |
| FR-1802 | A handicap never changes a result | `apps/worker/test/handicap.test.ts` (a handicap never changes a final result, 50 seeds; once final, everything shows) |
| FR-1803 | Effective fog: the stronger of the month's fog and the handicap, for that player only | `apps/worker/test/handicap.test.ts` (effective fog; toDetail with a fog override; the stronger of the month fog and the handicap applies; /auth/me carries the handicap); `apps/web/src/web.test.tsx` (fog handicap: the player's own board) |
| FR-1804 | Thick handicap: nobody can see or work out the player's results | `apps/worker/test/handicap.test.ts` (nothing leaks: A's responses are the same whatever the fleet; the leaderboard withholds the row for everyone) |
| FR-1805 | Thick handicap: the player sees no hit or result | `apps/worker/test/handicap.test.ts` (thick: a thick-fog board, nothing that depends on a hit; rebuild and export) |
| FR-1806 | Live leaderboard: unranked "In the fog"; final standings rank everyone | `apps/worker/test/handicap.test.ts` (the leaderboard: ranks the others without it; once final, everyone is ranked); `apps/web/src/web.test.tsx` (fog handicap: the leaderboard); `tests/e2e/handicap.spec.ts` (the leaderboard lists the player "In the fog") |
| FR-1807 | Fog handicap: no mask in the player's own views; described as honour-based | `apps/worker/test/handicap.test.ts` (fog: no mask); `apps/web/src/web.test.tsx` (player handicaps section: honour-based) |
| FR-1808 | Team and shared-hit months: the player is blind, their hits still shown to others | `apps/worker/test/handicap.test.ts` (team and shared-hit months); `apps/web/src/web.test.tsx` (player handicaps section: team and first come, first served) |
| FR-1809 | A badge with the strength in text by the callsign | `apps/web/src/web.test.tsx` (fog handicap: the player's own board; the leaderboard badges); `apps/web/src/lib/certificate/layout.test.ts` (fog handicap line); `tests/e2e/handicap.spec.ts` (badges); `apps/web/src/web.test.tsx` (fog handicap banner); `apps/web/src/contrast.test.ts` (the handicap banner); `tests/e2e/handicap.spec.ts` (a banner tells the player about their handicap) |
| FR-1810 | Organisers set, change, remove and list handicaps, audited, until removed | `scripts/test/integration.test.ts` (player handicap: sets, changes and removes, audited; list --handicapped, show, suspend keeps it, delete clears it) |
| FR-1811 | The handicap fog lifts at finalisation, with the reveal | `apps/worker/test/handicap.test.ts` (the grace window is still handicapped); `apps/web/src/web.test.tsx` (a fog handicap lifts at finalisation; the cleared line names the handicap, once per browser); `tests/e2e/handicap.spec.ts` (the handicap lifts once on the finalised month) |
| FR-1812 | Options, help, README, operations guide and ADR explain handicaps | `apps/web/src/web.test.tsx` (explains player handicaps in their own section, with how they combine); the Help page, README, OPERATIONS.md and ADR-0028 checked by hand (task T043) |
| FR-1813 | No em dash in website text | A search of `apps/web/src` and `apps/web/index.html` for the em dash (U+2014) finds none (checked by hand, task T036) |
| SC-1801 | No thick-handicapped result in any response before finalisation | `apps/worker/test/handicap.test.ts` (a thick handicap: nothing leaks) |
| SC-1802 | Unhandicapped players' responses unchanged apart from handicapped rows and live ranks | `apps/worker/test/handicap.test.ts` (none: unchanged; the leaderboard ranks match the month without the thick-handicapped player) |
| SC-1803 | Identical final results with and without handicaps | `apps/worker/test/handicap.test.ts` (a handicap never changes a final result, 50 seeds) |
| SC-1804 | Existing tests pass unchanged without handicaps | Every existing test passes unchanged (`npm test`, `npm run test:e2e`); checked by hand (task T044) |
| SC-1805 | One command to set or remove a handicap | `scripts/test/integration.test.ts` (player handicap: sets, changes and removes) |
| SC-1806 | A badge naming the strength in text on the leaderboard | `apps/web/src/web.test.tsx` (fog handicap: the leaderboard); `tests/e2e/handicap.spec.ts` (badges) |
| SC-1807 | Handicapped board, badges and reveal pass accessibility checks | `apps/web/src/contrast.test.ts` (fog handicap badge contrast); `tests/e2e/handicap.spec.ts` (accessibility scans) |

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
| FR-1621 | Results date, produced date, fleet check, link and QR code | `apps/web/src/lib/certificate/layout.test.ts` (verification US5; fleet check); QR encoder: `@sdarc/radio-kit/qr` (its tests are in radio-kit); `tests/e2e/certificates.spec.ts` (verifies the fleet) |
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

## 015 Replacement games

Spec: [specs/015-replacement-games/spec.md](../specs/015-replacement-games/spec.md). Decision:
[ADR-0025](decisions/0025-replacement-games.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1501 | One command ends, finalises and replaces the game; same rules options | `scripts/test/integration.test.ts` (game replace: ends and finalises the old game and creates the replacement in one step); `scripts/test/unit.test.ts` (rulesFromFlags: keeps everything from the base rules; applies every flag prepare accepts; refuses invalid values) |
| FR-1502 | Typed confirmation, a plan of what happens, dry run | `scripts/test/integration.test.ts` (game replace: validates before changing anything, dry run and wrong confirmation); the printed plan wording is checked by hand |
| FR-1503 | Both steps together or neither; never two active games | `scripts/test/integration.test.ts` (changes nothing when contacts arrive while it prepares, GAME_CHANGED); `apps/worker/test/replacement.test.ts` (makes the replacement the current game and the only open one) |
| FR-1504 | End moment recorded and shown; normal finalisation for the old game | `scripts/test/integration.test.ts` (ends and finalises the old game: ends_at, final ranks, summary); `apps/worker/test/replacement.test.ts` (makes the replacement the current game: old game completed with its end); `tests/e2e/replacement.spec.ts` (the replaced game says it ended early) |
| FR-1505 | Replacement has its own rules, fleet, commitment and identity | `scripts/test/integration.test.ts` (ends and finalises the old game: new fleet commitment, rules hash, replaces_game_id); `apps/worker/test/replacement.test.ts` (names the games apart, links them both ways and keeps the new fleet secret; refuses malformed game ids); `packages/shared/test/game-id.test.ts` (game ids) |
| FR-1506 | Contacts go to the game whose window holds them | `apps/worker/test/replacement.test.ts` (gameForQso picks the open game whose window holds the contact; stores only contacts made after the replacement, with its own allowance); `apps/web/src/web.test.tsx` (counts a replacement game's allowance from its own start) |
| FR-1507 | Current game is the one whose window holds now | `apps/worker/test/replacement.test.ts` (makes the replacement the current game; a replacement can itself be replaced) |
| FR-1508 | Daily job still creates months and finalises replacements | `apps/worker/test/replacement.test.ts` (the monthly cycle carries on: creates next month and finalises the replacement after its grace days) |
| FR-1509 | Months without a replacement unchanged, results byte-identical | `apps/worker/test/replacement.test.ts` (without a replacement, the month game is current exactly as before); `apps/worker/test/migration-0005.test.ts` (keeps every row); `tests/e2e/replacement.spec.ts` (the earlier month is unaffected); replay of the restored backup with `game verify --all` before and after checked by hand (tasks T002, T036) |
| FR-1510 | Board, leaderboard and history say replaced or ended early, with date | `tests/e2e/replacement.spec.ts` (the board says the game replaced an earlier one; history says which ended early; the replaced game links to its replacement); `apps/worker/test/replacement.test.ts` (names the games apart: endedEarly, replacesGameId) |
| FR-1511 | Upload preview counts contacts before the game's start | `apps/web/src/web.test.tsx` (import preview: keeps only contacts inside the window of a replacement game and counts those before it started) |
| FR-1512 | Audit entry: old game, new game, end moment, rules hash | `scripts/test/integration.test.ts` (ends and finalises the old game: game.replace audit entry with rulesHash) |
| FR-1513 | Runbook and Game options page describe replacements | Documented in docs/OPERATIONS.md §4.9d and the "Replacement game" row of the Game options page; checked by hand |
| FR-1514 | Refused for a game not started, ended or completed | `scripts/test/integration.test.ts` (refuses a game that is no longer active, GAME_NOT_ACTIVE) |
| SC-002 | Always a current game to upload to | `apps/worker/test/replacement.test.ts` (makes the replacement the current game: starts at the end moment) |
| SC-003 | Replaying existing games gives stored results | `scripts/test/integration.test.ts` (game verify --all after a replacement); the full backup replay is checked by hand (tasks T002, T036) |
| SC-004 | Contacts on both sides counted in the right game only | `apps/worker/test/replacement.test.ts` (stores only contacts made after the replacement; gameForQso) |
| SC-005 | Board alone shows replaced and when | `tests/e2e/replacement.spec.ts` (the board says the game replaced an earlier one, and when) |

## 014 End-of-game moments

Spec: [specs/014-end-of-game-moments/spec.md](../specs/014-end-of-game-moments/spec.md). Decision:
[ADR-0023](decisions/0023-end-of-month-summary.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1401 | Each moment plays once per browser, then at rest; seen state stays local | `apps/web/src/lib/seen-moments.test.ts` (seen moments: one key per player and month; remembers moments marked seen); `apps/web/src/lib/moments.test.ts` (shows moments already seen at rest; plays each moment in turn, marking it seen; a restart does not replay); `tests/e2e/end-of-game.spec.ts` (reveal and debrief: plays once, then shows at rest) |
| FR-1402 | "Show again" and Skip; no "Show again" with reduced motion | `apps/web/src/web.test.tsx` (end-of-game moment frame: while playing, a Skip button; at rest, Show again, hidden with reduced motion); `apps/web/src/lib/moments.test.ts` (skipAll ends the sequence; Show again replays one moment); `tests/e2e/end-of-game.spec.ts` (Skip ends the whole sequence; reduced motion: no Show again) |
| FR-1403 | Reduced motion shows finished states at once | `apps/web/src/lib/moments.test.ts` (with reduced motion shows everything at rest at once; marks everything seen and never replays); `tests/e2e/end-of-game.spec.ts` (reduced motion: final states at once, nothing moves) |
| FR-1404 | Text line for each moment, announced once, not colour alone | `apps/web/src/web.test.tsx` (end-of-game moment frame: text in a status region, the stamp is visual only; board overlays keep every square description); `tests/e2e/end-of-game.spec.ts` (accessibility at 360 and 1280 px) |
| FR-1405 | Readable within 8 seconds; page stays usable | `apps/web/src/lib/moments.test.ts` (plays due moments in order, each readable within 8 s; eight machines still fit the 8 s rule); `apps/web/src/web.test.tsx` (end-of-game moment frame: the rest of the page usable) |
| FR-1406 | Gunmetal and camo palette, military motifs, no confetti | `apps/web/src/contrast.test.ts` (debrief dispatch paper; stamps and the mission clock, spec 014); the look itself is checked by hand |
| FR-1407 | No hidden information or worked stations, except own best contact | `apps/worker/test/end-of-game.test.ts` (unrevealed fleet: no public route names a machine square or worked station; best contact only on their own board); `packages/game-engine/test/summary.test.ts` (shotRecord keeps no worked callsign; with the fleet unrevealed names no square and no machine); `tests/e2e/end-of-game.spec.ts` (another player's board; an unrevealed fleet names no square) |
| FR-1410 | Fleet-destroyed moment: sweep, dimming, stamp with UTC time | `apps/worker/test/end-of-game.test.ts` (fleetDestroyedAt: null until every machine is destroyed; armoured month; hidden fleet); `apps/web/src/lib/moments.test.ts` (due moments follow the data-model table); `apps/web/src/web.test.tsx` (board overlays: outlines, dimming and a stamp); `tests/e2e/end-of-game.spec.ts` (fleet destroyed: sweep, stamp, message and badge) |
| FR-1411 | Individual months: contacts used, allowance, tie-break reminder | `apps/web/src/lib/moments.test.ts` (fleet destroyed: individual months, contacts used and the tie-break reminder); `tests/e2e/end-of-game.spec.ts` (fleet destroyed: 87 of your 250 contacts) |
| FR-1412 | "Entire fleet destroyed" badge stamped on first appearance | `apps/web/src/lib/moments.test.ts` (due moments follow the data-model table: the badge moment); `tests/e2e/end-of-game.spec.ts` (fleet destroyed: sweep, stamp, message and badge) |
| FR-1413 | Shared-board honour roll: hitters, destroyers, last machine time | `apps/web/src/lib/moments.test.ts` (honour roll: everyone credited with a hit, who destroyed each machine); `apps/worker/test/end-of-game.test.ts` (team and first-come months: honour roll in the summary; destroyedBy names the claimant); `packages/game-engine/test/summary.test.ts` (team and shared months); `tests/e2e/end-of-game.spec.ts` (team month: the honour roll) |
| FR-1420 | Contacts used and remaining, counting up with the replay | `apps/web/src/lib/moments.test.ts` (ammunition: counts up from the value last shown; late uploads never move the counter); `tests/e2e/end-of-game.spec.ts` (out of ammunition: 250 / 250) |
| FR-1421 | Spent state with locked-in points; rank can still change | `apps/web/src/lib/moments.test.ts` (ammunition: says when it is spent); `tests/e2e/end-of-game.spec.ts` (out of ammunition) |
| FR-1430 | Cease-fire notice with countdown and UTC close time | `apps/web/src/lib/moments.test.ts` (cease fire: counts down to the close of uploads); `apps/web/src/web.test.tsx` (cease fire clock: ticks every minute, says uploads have closed); `tests/e2e/end-of-game.spec.ts` (cease fire: countdown) |
| FR-1431 | Upload nudge with last upload date, upload deadline aware | `apps/web/src/lib/moments.test.ts` (cease fire: nudges only players who uploaded before the month ended; with an upload deadline); `apps/worker/test/end-of-game.test.ts` (lastUploadAt); `tests/e2e/end-of-game.spec.ts` (cease fire: the upload reminder) |
| FR-1440 | Reveal outlines unfound machines with type, squares and found count | `apps/web/src/lib/moments.test.ts` (reveal captions: outlines only machines the viewer did not destroy); `tests/e2e/end-of-game.spec.ts` (reveal and debrief) |
| FR-1441 | Debrief card: rank, points, hits, accuracy, best contact, club average | `apps/web/src/lib/moments.test.ts` (debrief: rank, points with the club average, accuracy, best contact); `apps/worker/test/end-of-game.test.ts` (best contact); `packages/game-engine/test/summary.test.ts` (players and their mean score); `tests/e2e/end-of-game.spec.ts` (reveal and debrief) |
| FR-1441a | Another player's debrief has no best contact | `apps/web/src/lib/moments.test.ts` (debrief: never shows it on another player's card); `apps/worker/test/end-of-game.test.ts` (best contact: only on their own board); `tests/e2e/end-of-game.spec.ts` (another player's board: their debrief without a best contact) |
| FR-1442 | Podium with shared ties and VICTORY; none when provisional | `apps/web/src/lib/moments.test.ts` (podium: places 1 to 3, tied players share a step, provisional standings give none); `tests/e2e/end-of-game.spec.ts` (podium and month in numbers: VICTORY on the winner only) |
| FR-1443 | Month in numbers: unplayed, most-shot, longest survivor, first hit | `packages/game-engine/test/summary.test.ts` (squares never played, most-shot square, first hit and the longest survivor; with the fleet unrevealed); `apps/worker/test/end-of-game.test.ts` (month in numbers: builds the summary at finalisation; deleted player; follows leaderboard visibility); `tests/e2e/end-of-game.spec.ts` (podium and month in numbers) |
| FR-1444 | Fleet check verified or could not verify, with commitment date | `apps/web/src/web.test.tsx` (fleet check moment: verified with the commitment date, or could not verify); `apps/worker/test/end-of-game.test.ts` (committedAt); `tests/e2e/end-of-game.spec.ts` (reveal and debrief: Fleet verified) |
| FR-1445 | Next battle: under way or starting, board and options linked | `apps/web/src/lib/moments.test.ts` (next battle: under way, about to start, or missing); `apps/web/src/web.test.tsx` (next battle links point at real rows on the Game options page); `tests/e2e/end-of-game.spec.ts` (reveal and debrief: Next battle) |
| FR-1450 | Options page says how moments differ per option | The end-of-game section of the Game options page (`apps/web/src/pages/Options.tsx`) is checked by hand for every listed option; `tests/e2e/a11y-smoke.spec.ts` (the `/options` page passes the accessibility scan) |
| SC-1402 | No movement with reduced motion | `tests/e2e/end-of-game.spec.ts` (reduced motion: final states at once, nothing moves) |
| SC-1403 | Every fact as text; no accessibility violations | `tests/e2e/end-of-game.spec.ts` (accessibility at 360 and 1280 px: axe, playing and at rest) |
| SC-1404 | Readable in 8 seconds; skipped with one action | `apps/web/src/lib/moments.test.ts` (each readable within 8 s of starting; skipAll); `tests/e2e/end-of-game.spec.ts` (Skip ends the whole sequence) |
| SC-1405 | No hidden position, fleet size or worked station leaks | `apps/worker/test/end-of-game.test.ts` (unrevealed fleet: no public route names a machine square or worked station); `tests/e2e/end-of-game.spec.ts` (another player's board; an unrevealed fleet names no square) |
| SC-1407 | Every moment fits 360 px without sideways scrolling | `tests/e2e/end-of-game.spec.ts` (accessibility at 360 px: no sideways scrolling) |

## 013 Upload deadline

Spec: [specs/013-upload-deadline/spec.md](../specs/013-upload-deadline/spec.md). Decision:
[ADR-0022](decisions/0022-upload-deadline.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1301 | Optional `uploadWithinHours` (1-720); absent gives old results | `packages/game-engine/test/upload-deadline.test.ts` (validates the rule; changes nothing when the month has no deadline); `scripts/test/unit.test.ts` (rulesFromFlags: applies every flag, upload-within); `scripts/test/integration.test.ts` (upload deadline: --upload-within 24 stored, "soon" refused) |
| FR-1302 | First receipt time stored, never changed on re-upload | `apps/worker/test/armour-team.test.ts` (upload deadline: re-uploads keep the original receipt time) |
| FR-1303 | Late contacts ignored before the allowance cap | `packages/game-engine/test/upload-deadline.test.ts` (ignores contacts received after the deadline, before the allowance cap); `apps/worker/test/armour-team.test.ts` (upload deadline: late contacts are ignored); `scripts/test/integration.test.ts` (late uploads do not count) |
| FR-1304 | Organiser-loaded contacts exempt | `packages/game-engine/test/upload-deadline.test.ts` (counts exactly on the deadline, and exempts organiser loads); `scripts/test/integration.test.ts` (organiser loads are exempt) |
| FR-1305 | Rules box, rules page, options page and preview explain it | `apps/web/src/web.test.tsx` (import preview: past-deadline count; Game options page explains every playing option; next battle links); the rules box and rules page wording checked by hand |
| SC-1301 | Rebuild and verify reproduce deadline months | `scripts/test/integration.test.ts` (upload deadline: rebuild and verify) |

## 012 Armoured machines, team months and hidden fleets

Spec: [specs/012-armour-team-hidden-fleet/spec.md](../specs/012-armour-team-hidden-fleet/spec.md). Decision:
[ADR-0021](decisions/0021-armour-team-hidden-fleet.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1201 | Optional `armour`, team mode and `hideFleet`; absent gives old results | `packages/game-engine/test/armour-team.test.ts` (rule validation; leaves unarmoured months exactly as before; armour and team months); `apps/worker/test/armour-team.test.ts` (team month; individual armoured month; hidden fleet) |
| FR-1202 | Armour above 1 refused with shared hits | `packages/game-engine/test/armour-team.test.ts` (rule validation: rejects bad combinations); `scripts/test/unit.test.ts` (rulesFromFlags: refuses invalid values and combinations) |
| FR-1203 | Team months computed for the whole month, order-independent | `packages/game-engine/test/armour-team.test.ts` (team months: identical results for any order of players and contacts); `apps/worker/test/armour-team.test.ts` (team month: two players share each square) |
| FR-1204 | Hidden fleet: make-up and rules hash secret until final | `apps/worker/test/armour-team.test.ts` (hidden fleet: the make-up stays secret until a machine is destroyed or the month is final) |
| FR-1205 | `game prepare` flags or the default rules | `scripts/test/unit.test.ts` (rulesFromFlags: applies every flag prepare accepts; keeps everything the flags do not change); setting them in `game.defaultRules` checked by hand |
| FR-1206 | Rules pages, options page and "What counts" explain each option | `apps/web/src/web.test.tsx` (Game options page: explains every playing option; damage and armour in the legend; next battle links); the "What counts" wording checked by hand |
| SC-1201 | Team results the same for any order | `packages/game-engine/test/armour-team.test.ts` (team months: identical results for any order of players and contacts) |
| SC-1202 | Individual and shared months recompute unchanged | `packages/game-engine/test/armour-team.test.ts` (leaves unarmoured months exactly as before); `packages/game-engine/test/shared-hits.test.ts` (shared hits suite); existing tests pass unchanged (`npm test`) |

## 011 Adopt radio-kit (shared foundations)

Spec: [specs/011-adopt-radio-kit/spec.md](../specs/011-adopt-radio-kit/spec.md). Decisions:
[ADR-0020](decisions/0020-adopt-radio-kit.md), [ADR-0024](decisions/0024-uploads-only-add.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-001 | Log reading and tidying from the kit; own copies removed | `scripts/test/characterisation.test.ts` (each snapshot unchanged apart from the accepted differences); `packages/shared/test/shared.test.ts` (callsigns, bands, QSO normalisation, station identity and fingerprints); `scripts/test/ci-checks.test.ts` (validate runs every contract step: check:no-duplicates) |
| FR-002 | Keys, sessions, recovery and rate limits from the kit, identity frozen | `apps/worker/test/identity.test.ts` (equals the kit's War Machines identity; keeps the values credentials depend on); `apps/worker/test/auth.test.ts` (registration; login, sessions and key rotation; rate limits; organiser-approved recovery) |
| FR-003 | Kit web plumbing and upload batch protocol | `apps/worker/test/api.test.ts` (health, version and security headers; structured errors); `apps/worker/test/auth.test.ts` (CSRF and request hygiene); `apps/worker/test/imports.test.ts` (import batches) |
| FR-004 | Organiser tools run on the kit, same commands | `scripts/test/characterise-ops.test.ts` (tool outputs at 048f1ea); `scripts/test/integration.test.ts` (backs up and restores; another product's database refused); `scripts/test/unit.test.ts` (installation guards) |
| FR-005 | Kit web plumbing and seeded random; fleets unchanged | `scripts/test/characterisation.test.ts` (prng and fleet snapshots unchanged) |
| FR-003a | Web API unchanged except D4 and D5 | `apps/worker/test/imports.test.ts` (a merge names no scopes, any replace refused (D4); optional fields ignored (D8); concurrent first batches (D7)); `apps/worker/test/api.test.ts` (public API); contract in specs/011-adopt-radio-kit/contracts/import-api.md checked by hand |
| FR-006 | Every difference goes to the owner | `scripts/test/characterisation.test.ts` (each accepted difference is D1 or D2 and names a snapshot); the owner's decisions in the spec's differences table checked by hand |
| FR-007 | Log reading snapshots reproduced exactly | `scripts/test/characterisation.test.ts` (characterisation against 048f1ea (spec 011 FR-007)) |
| FR-008 | Existing keys, codes and sessions still verify; other products' do not | `apps/worker/test/identity.test.ts` (keeps the values existing credentials depend on); `scripts/test/unit.test.ts` (.wmbak encryption: refuses a Worked All backup); a Worked All key being refused checked by hand |
| FR-009 | Tool outputs reproduced; backups restore under War Machines' identity | `scripts/test/characterise-ops.test.ts` (tool outputs at 048f1ea (spec 011 FR-009)); `scripts/test/unit.test.ts` (.wmbak encryption); `scripts/test/integration.test.ts` (backs up (encrypted) and restores) |
| FR-010 | Full checks pass after each stage; tests change only in imports | `scripts/test/ci-checks.test.ts` (validate runs every contract step in order; ci:local stays in sync with ci.yml); that tests changed only in imports checked by hand in the stage commits |
| FR-011 | Three stages, revertible latest first, no data migration | Process rule; the stage commits and the spec's Rollback section checked by hand |
| FR-013 | Kit linked locally until the owner releases it | `scripts/test/ci-checks.test.ts` (validate runs every contract step: check:kit-pin --strict); the dependency in package.json (now the released v0.3.0) checked by hand |
| FR-014 | Nothing pushed, tagged, merged or deployed without the owner | Process rule; checked by hand |

## 010 Shared hits ("first come, first served") mode

Spec: [specs/010-shared-hit-mode/spec.md](../specs/010-shared-hit-mode/spec.md). Decision:
[ADR-0016](decisions/0016-shared-hit-mode.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-1001 | Optional `hitMode`; absent means individual; frozen with the rules | `packages/game-engine/test/shared-hits.test.ts` (leaves individual months exactly as before); `apps/worker/test/shared-hits.test.ts` (leaves individual months unchanged); `scripts/test/integration.test.ts` (prepares a shared-hits month: hitMode stored in the rules) |
| FR-1002 | Same consumed contacts; earliest contact of any player claims the square | `packages/game-engine/test/shared-hits.test.ts` (earliest QSO, whoever uploaded first; same-second ties; only consumed contacts can claim); `apps/worker/test/shared-hits.test.ts` (gives the hit to the earlier QSO) |
| FR-1003 | Taken squares use allowance and score nothing; bonus to the last claim | `packages/game-engine/test/shared-hits.test.ts` (earliest QSO: outcome taken; destroy bonus to whoever completes the machine); `apps/worker/test/shared-hits.test.ts` (bonus to the last hitter); `scripts/test/integration.test.ts` (dispute shows taken) |
| FR-1004 | Claimed squares and destroyed machines shown to all; misses private | `apps/worker/test/shared-hits.test.ts` (shows the claimer to the other; machine destroyed by others shown as destroyed); `packages/game-engine/test/shared-hits.test.ts` (keeps misses private); `apps/web/src/web.test.tsx` (shared-hits board: hit by another player) |
| FR-1005 | Whole-month recompute on any change; rebuild, verify and disputes too | `apps/worker/test/shared-hits.test.ts` (updates both players); `scripts/test/integration.test.ts` (prepares a shared-hits month and rebuilds/verifies it as one computation) |
| FR-1006 | Rules pages and "What counts" explain the mode | `apps/web/src/web.test.tsx` (Game options page explains every playing option; next battle links: shared points at option-hits); the "What counts" wording checked by hand |
| FR-1007 | `game prepare --hit-mode shared` or the default rules | `scripts/test/integration.test.ts` (prepares a shared-hits month); `scripts/test/unit.test.ts` (rulesFromFlags: applies every flag; refuses invalid values); setting it in `game.defaultRules` checked by hand |
| SC-1001 | Same results for any upload order | `packages/game-engine/test/shared-hits.test.ts` (identical results for any order of players and contacts (SC-1001)) |
| SC-1002 | `game verify` reports no differences for shared months | `scripts/test/integration.test.ts` (prepares a shared-hits month and rebuilds/verifies it) |

## 009 Simulation and Balancing

Spec: [specs/009-simulation-and-balancing/spec.md](../specs/009-simulation-and-balancing/spec.md). Decision:
[ADR-0007](decisions/0007-eligibility-mask.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-901 | Read the club CSV export, columns by header name | `scripts/test/integration.test.ts` (game load: dry-runs, loads, dedupes; the same loader the simulator uses, comma form); pipe form, UTC rejection and reject counts in the simulator checked by hand |
| FR-902 | Read ADIF files and folders with the game's station rules | No simulator test; reading an ADIF folder with `npm run simulate -- --input` checked by hand |
| FR-903 | Synthetic generator as an input source | `packages/game-engine/test/simulation.test.ts` (is reproducible; reports sane metrics: both run on synthetic activity) |
| FR-904 | Refuse real input files inside the repository outside `data/private/` | Not automated; checked by hand (`data/private/` is gitignored) |
| FR-905 | Eligibility, allowance, scoring and ranking from the shared engine | No test compares the simulator with the engine (SC-904); checked by hand in `packages/game-engine/src/simulation/run.ts` |
| FR-906 | Allowances configurable, default 100, 150, 200, 250 | `packages/game-engine/test/simulation.test.ts` (reports sane metrics: allowances 100 and 250, consumed never above the allowance); the `--allowances` default checked by hand |
| FR-907 | Fleet presets and custom length lists | `packages/game-engine/test/simulation.test.ts` (runs the `standard-14` preset); the other presets and custom lists checked by hand |
| FR-908 | Default and east-shifted regions, plus custom regions | Not automated; `npm run simulate -- --regions` checked by hand |
| FR-909 | Mask choice per region, all-eligible fallback flagged | Not automated; checked by hand |
| FR-910 | Placements, master seed, month range and no-touch configurable | `packages/game-engine/test/simulation.test.ts` (is reproducible: placements and seed given, another seed gives other results); month range and `--no-touch` checked by hand |
| FR-911 | Grid of allowances, fleets, regions and masks; infeasible ones skipped | Not automated; checked by hand |
| FR-912 | Seeded placements shared by all players and all allowances | `packages/game-engine/test/simulation.test.ts` (is reproducible: same inputs and seed give identical reports) |
| FR-913 | Fleet-clear and win probabilities, expected and percentile figures | `packages/game-engine/test/simulation.test.ts` (reports sane metrics: fleet-clear probability within bounds) |
| FR-914 | Distinct shots versus allowance | `packages/game-engine/test/simulation.test.ts` (reports sane metrics: more shots with a larger allowance, consumed capped) |
| FR-915 | Per-cell locator coverage and on-board fractions | `packages/game-engine/test/simulation.test.ts` (reports sane metrics: coverage for all 100 cells) |
| FR-916 | Eligible cells, legal placements and occupancy per machine length | Not automated; the summary's legal placements line checked by hand |
| FR-917 | JSON, CSV tables and a Markdown summary per run | Not automated; `scripts/simulate.ts` output files checked by hand |
| FR-918 | Players pseudonymised P01...Pnn; no callsigns in outputs | `packages/game-engine/test/simulation.test.ts` (reports sane metrics and pseudonymises players; no synthetic callsign in the report) |
| FR-919 | Run folder under gitignored `simulation-output/` | Not automated; checked by hand (`simulation-output/` is in .gitignore) |
| FR-920 | Byte-identical outputs; no wall-clock times or absolute paths | `packages/game-engine/test/simulation.test.ts` (is reproducible: identical reports); files on disk and other platforms checked by hand |
| FR-921 | Run manifest with versions, parameters, seed and input digests | Not automated; checked by hand |
| FR-922 | Aggregate-only export report, refused if a callsign appears | Not automated; checked by hand |
| FR-923 | Seeded, deterministic synthetic generator | `packages/game-engine/test/simulation.test.ts` (generates deterministic synthetic activity) |
| FR-924 | Generator writes CSV, ADIF and a demo dataset; fixtures regenerate | Not automated; `npm run fixtures` regenerating `tests/fixtures/synthetic/club-sample.csv` checked by hand |
| FR-925 | Per-region activity evidence accepted by `mask:generate` | Not automated; checked by hand |
| FR-926 | `docs/SIMULATION_REPORT.md` with findings and a recommendation | Not automated; checked by hand (the report is not yet in docs/) |
| FR-927 | Progress shown; default grid within 10 minutes | Not automated; timing a default run checked by hand |
| FR-928 | Invalid parameters or missing inputs: clear message, exit 2 | Not automated; checked by hand |

## 008 Cloudflare Bootstrap and GitHub CI/CD

Spec: [specs/008-cloudflare-bootstrap-and-github-cicd/spec.md](../specs/008-cloudflare-bootstrap-and-github-cicd/spec.md). Decisions:
[ADR-0001](decisions/0001-worker-static-assets-vs-pages.md), [ADR-0008](decisions/0008-deployment-ownership.md), [ADR-0019](decisions/0019-linux-only-ci.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-801 | One setup command; tools work on Windows, macOS, Linux | `scripts/test/cross-platform.test.ts` (cross-platform guard: scripts/ uses only portable process launching and paths; package.json scripts avoid sh-only syntax); running on Windows and macOS checked by hand (ADR-0019) |
| FR-802 | Checks Node, npm and Wrangler versions | No automated test; checked by hand |
| FR-803 | Few prompts, each with a flag; non-interactive lists missing flags | No automated test; checked by hand |
| FR-804 | Installation id pattern; worker and database names | `scripts/test/characterise-ops.test.ts` (installation-id and custom-domain rules); `scripts/test/unit.test.ts` (installation guards: setup and deploy name the Worker and the database from one installation id) |
| FR-805 | Database found or created; foreign database refused | `scripts/test/integration.test.ts` (another product's database: applyMigrations refuses it and changes nothing); `scripts/test/unit.test.ts` (installation guards: another product's record refused); lookup and creation checked by hand |
| FR-806 | Generated config from a template, byte-identical, template clean | `scripts/test/characterise-ops.test.ts` (production and development configuration snapshots; a value that would break the configuration is refused); `scripts/test/ci-checks.test.ts` (check-portability passes on this repository) |
| FR-807 | IP-hash salt generated and kept only as a secret | No automated test; checked by hand |
| FR-808 | Only pending migrations applied; failure stops setup | `scripts/test/ci-checks.test.ts` (check-migrations); stopping setup checked by hand |
| FR-809 | Settings seeded insert-if-absent | No automated test; checked by hand |
| FR-810 | Fleet must fit the chosen mask before deploy | No automated test of setup; checked by hand |
| FR-811 | No organiser account; read-only organiser check | No automated test; checked by hand |
| FR-812 | Build and deploy with assets, 00:05 UTC cron, build id | `scripts/test/characterise-ops.test.ts` (production configuration: assets, cron `5 0 * * *`, BUILD_ID); `scripts/test/ci-checks.test.ts` (deploys the validated commit: WM_BUILD_ID is the commit) |
| FR-813 | Smoke checks, naming each failure | `scripts/test/unit.test.ts` (pollVersion (the Version smoke check); waitForVersion); the other checks checked by hand |
| FR-814 | URL, handover checklist and a secret-free manifest | No automated test; checked by hand |
| FR-815 | Re-run changes only what is missing | No automated test; checked by hand |
| FR-816 | Account switch needs confirmation; adopt option | No automated test; checked by hand |
| FR-817 | Manifest rebuilt from hosting lookups | No automated test; checked by hand |
| FR-818 | Non-interactive deploy, safe to re-run | `scripts/test/characterise-ops.test.ts` (the deploy dry run's configuration); the deploy steps checked by hand |
| FR-819 | Deploy in CI from environment values only | `scripts/test/ci-checks.test.ts` (deploy --ci environment: lists missing or blank required variables; Deploy workflow: deploys the validated commit with environment values only) |
| FR-820 | `doctor` checks and exit codes | No automated test; checked by hand |
| FR-821 | `dev` starts a local stack without an account | `scripts/test/ci-checks.test.ts` (has the scripts-tests job: CI runs `npm run dev -- --setup-only`); the other options checked by hand |
| FR-822 | Validation workflow steps, no secrets | `scripts/test/ci-checks.test.ts` (CI workflow: runs on pull requests and pushes to main with no secrets; validate runs every contract step in order; has the scripts-tests, e2e, secret-scan and actionlint jobs) |
| FR-823 | Deployment workflow gated, serialised, no secrets printed | `scripts/test/ci-checks.test.ts` (Deploy workflow: runs after CI on main, serialised; preflight only proceeds for successful push runs; gates deployment on the token secret and installation variable; never echoes secrets) |
| FR-824 | Token needs only three permissions, documented | Documented in docs/CI_SETUP.md §2; checked by hand |
| FR-825 | GitHub CLI and web UI steps for secrets | Documented in docs/CI_SETUP.md §3; checked by hand |
| FR-826 | Forward-only migrations; rollback note; rollback policy | `scripts/test/ci-checks.test.ts` (check-migrations: is forward-only; check-rollback-note: requires a section for infrastructure changes); policy in docs/CI_SETUP.md §6, checked by hand |
| FR-827 | Portability scan fails on ids, URLs and credentials | `scripts/test/ci-checks.test.ts` (check-portability: detects account ids, D1 UUIDs, workers.dev hosts and tokens; ignores placeholders; passes on this repository) |
| FR-828 | Works on workers.dev; custom domain optional | `scripts/test/characterise-ops.test.ts` (workers.dev stays on by default); `scripts/test/ci-checks.test.ts` (custom domain: renders a route only when configured); docs/CI_SETUP.md §7 checked by hand |
| FR-829 | Install, CI setup and free-tier budget documentation | docs/CI_SETUP.md and docs/FREE_TIER_BUDGET.md checked by hand; install steps are in README.md (there is no docs/INSTALL.md) |
| FR-830 | Clean-room acceptance test with a validation log | Manual procedure in [quickstart.md](../specs/008-cloudflare-bootstrap-and-github-cicd/quickstart.md) (Scenario G); checked by hand, the validation log is still empty |

## 007 Organiser Operations and Data Recovery

Spec: [specs/007-organiser-operations-and-data-recovery/spec.md](../specs/007-organiser-operations-and-data-recovery/spec.md). Decisions:
[ADR-0002](decisions/0002-d1-persistence.md), [ADR-0004](decisions/0004-authentication-and-recovery.md), [ADR-0013](decisions/0013-retention-deletion-and-replayability.md), [ADR-0014](decisions/0014-configurable-modes.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-701 | One organiser command, local by default, prints the target | `scripts/test/unit.test.ts` (admin main rejects invalid input with exit 2: unknown command, `--env staging`); `scripts/test/integration.test.ts` (organiser workflow on isolated local D1); printing the target checked by hand |
| FR-702 | Superseded by spec 020: organisers can look after accounts on the website, nothing else | `apps/worker/test/organiser-access.test.ts` (offers only the addresses in the contract) |
| FR-703 | One audit event per state change, atomic with it | `scripts/test/integration.test.ts` (set-modes: audited; deletes a player per C-14: `player.deleted` audit without the callsign; game load audited; qso remove audits); one event for every command checked by hand |
| FR-704 | Destructive commands need typed confirmation | `scripts/test/integration.test.ts` (set-modes, finalise and player delete refuse a wrong or missing `--confirm`; game load and qso remove refuse `--confirm wrong`; game replace validates before changing anything) |
| FR-705 | JSON output and exit statuses 0-4 | `scripts/test/unit.test.ts` (maps errors to exit codes; admin main rejects invalid input with exit 2); `scripts/test/integration.test.ts` (verify exits 1 on a difference; refusals exit 3) |
| FR-706 | No keys, verifiers, tokens, seeds or passphrases in output | `scripts/test/integration.test.ts` (issues a recovery code: code never stored in plaintext or in the audit log); full output scan checked by hand |
| FR-707 | All input validated and bound safely; invalid input exits 2 | `scripts/test/unit.test.ts` (sql builds bound statements; argument validation: callsigns, game ids, settings; admin main rejects invalid input with exit 2 before touching D1) |
| FR-708 | `status` report | No automated test; checked by hand (OPERATIONS.md §2) |
| FR-709 | `player list` with filters | No automated test; checked by hand (OPERATIONS.md §3) |
| FR-710 | `player suspend` revokes sessions; `unsuspend` restores | `apps/worker/test/auth.test.ts` (blocks suspended accounts); the command itself checked by hand |
| FR-711 | `player delete` anonymises, keeps completed standings | `scripts/test/integration.test.ts` (finalises early, refuses rebuild, deletes a player per C-14 and reports them as not replayable) |
| FR-712 | `alias add` uniqueness; `alias revoke` keeps QSOs | `scripts/test/integration.test.ts` (enforces alias uniqueness and settings validation); `alias revoke` checked by hand |
| FR-713 | Allowlist, registration mode, leaderboard visibility | `scripts/test/integration.test.ts` (registration mode allowlist stored); `scripts/test/unit.test.ts` (validates settings: registration.mode, leaderboard.visibility); `apps/worker/test/auth.test.ts` (supports closed and allowlist registration modes); allowlist add/remove checked by hand |
| FR-714 | `recovery issue`: 72-hour single-use code, sessions revoked | `scripts/test/integration.test.ts` (issues a recovery code: verifier stored, sessions revoked, second issue supersedes the first); `apps/worker/test/auth.test.ts` (organiser-approved recovery: exchanges a code, preserving QSOs and scores; rejects expired codes); refusal for unknown or suspended players checked by hand |
| FR-715 | `sessions revoke` revokes all a player's sessions | No automated test of the command; checked by hand |
| FR-716 | `game list` and `game inspect`, fleet only with reveal | `scripts/test/unit.test.ts` (admin main rejects `game inspect 2026-13` with exit 2); output and reveal option checked by hand |
| FR-717 | `game prepare` idempotent; unplaceable fleet creates nothing | `scripts/test/integration.test.ts` (prepares a game: created then not created again; prepares a month on another board; refuses an unknown board or fleet) |
| FR-718 | `game regenerate` only before start and without QSOs | No automated test; checked by hand |
| FR-719 | `game finalise` after the window, verified, idempotent | `scripts/test/integration.test.ts` (finalises early, refuses rebuild: refused while the window is open, stores the summary and certificates) |
| FR-720 | `game rebuild` recomputes; refused for completed games | `scripts/test/integration.test.ts` (prepares a game, rebuilds and verifies results; finalises early, refuses rebuild) |
| FR-721 | `game replay-verify` lists differences, exit 1; deleted players not replayable | `scripts/test/integration.test.ts` (rebuilds and verifies results: altered score exits 1; deletes a player and reports them as not replayable) |
| FR-722 | `dispute` report from the engine, export | `scripts/test/integration.test.ts` (handles disputes; shared-hits dispute shows "taken"); CSV/JSON export and the in-repository refusal checked by hand |
| FR-723 | `audit list` newest first with filters | No automated test; checked by hand |
| FR-724 | `settings get/set` validated, only affects later games | `scripts/test/unit.test.ts` (validates settings, including an unplaceable game.defaultRules; parses setting values); `scripts/test/integration.test.ts` (settings set refuses an invalid value with exit 2) |
| FR-725 | `retention apply`: dry run, deletes only expired records | No automated test of the command; checked by hand (OPERATIONS.md §5) |
| FR-726 | `backup` export and manifest | `scripts/test/integration.test.ts` (backs up (encrypted) and restores: writes the backup and manifest); `scripts/test/unit.test.ts` (derives manifest paths); manifest fields checked by hand |
| FR-727 | Plaintext warning; encrypted `.wmbak` with AES-256-GCM and scrypt | `scripts/test/unit.test.ts` (.wmbak encryption: round-trips, fails with a wrong passphrase or tampering, refuses short passphrases); `scripts/test/integration.test.ts` (encrypted backup leaves no plaintext file) |
| FR-728 | `restore` checks, confirms, refuses populated targets | `scripts/test/integration.test.ts` (restores into a fresh database; populated target refused without `--force-overwrite`; wrong passphrase fails) |
| FR-729 | Row counts compared with the manifest after restore | `scripts/test/integration.test.ts` (row counts equal, the audit table holding one more row) |
| FR-730 | Restored environment works with only the backup | `scripts/test/integration.test.ts` (credential verifiers and games identical after restore); sign-in and replay-verify on the restored copy checked by hand |
| FR-731 | Guarded point-in-time restore | No automated test; checked by hand (BACKUP_RESTORE.md §5) |
| FR-732 | Automated restore test; documented restore drill | `scripts/test/integration.test.ts` (backs up (encrypted) and restores into a fresh database with identical data); the drill is in BACKUP_RESTORE.md §6, checked by hand |
| FR-733 | OPERATIONS.md documents every command and procedure | Documented in docs/OPERATIONS.md; checked by hand |
| FR-734 | BACKUP_RESTORE.md and security documentation | Documented in docs/BACKUP_RESTORE.md; security topics checked by hand (there is no docs/SECURITY.md) |
| SC-701 | Recovery leaves QSOs and scores unchanged | `apps/worker/test/auth.test.ts` (exchanges a one-time code for a new key, preserving QSOs and scores) |
| SC-704 | Verify catches altered results, 0 differences otherwise | `scripts/test/integration.test.ts` (altered score exits 1; rebuilt data verifies with exit 0) |

## 006 Leaderboards, History and Game Lifecycle

Spec: [specs/006-leaderboards-history-and-game-lifecycle/spec.md](../specs/006-leaderboards-history-and-game-lifecycle/spec.md). Decisions:
[ADR-0005](decisions/0005-deterministic-game-replay.md), [ADR-0006](decisions/0006-game-rule-versioning.md),
[ADR-0012](decisions/0012-game-lifecycle-and-grace-period.md), [ADR-0013](decisions/0013-retention-deletion-and-replayability.md),
[ADR-0014](decisions/0014-configurable-modes.md), [ADR-0025](decisions/0025-replacement-games.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-601 | One game per UTC month, half-open window | `apps/worker/test/api.test.ts` (creates the current game: startsAt and endsAt); `packages/shared/test/shared.test.ts` (computes month ids and half-open windows); `packages/game-engine/test/scoring.test.ts` (month boundaries are half-open) |
| FR-602 | Game creation idempotent and race-safe | `apps/worker/test/api.test.ts` (creates exactly one fleet under concurrent first access); `scripts/test/integration.test.ts` (prepares a game: a second prepare creates nothing) |
| FR-603 | Created by cron, first request or prepare; never by id lookup | `apps/worker/test/api.test.ts` (creates the current game on first access; unknown game id is 404); `apps/worker/test/lifecycle.test.ts` (runs the daily cron idempotently: creates the month); `scripts/test/integration.test.ts` (prepares a game) |
| FR-604 | Frozen rules snapshot; set-modes the only exception | `apps/worker/test/api.test.ts` (immutable rules snapshot: later settings do not alter it); `scripts/test/integration.test.ts` (set-modes: audited, recomputed, verifiable) |
| FR-605 | Fleet commitment published; seed and positions hidden | `apps/worker/test/api.test.ts` (fleetCommitment published; never exposes the fleet seed or machine cells before reveal) |
| FR-606 | Fleet regeneration only before start and with no QSOs | No automated test; `game regenerate` refusals (docs/OPERATIONS.md) checked by hand |
| FR-607 | States scheduled, active, closed, completed | `apps/worker/test/api.test.ts` (state active); `apps/worker/test/lifecycle.test.ts` (finalises after the grace period: state completed; lists history with states) |
| FR-608 | Imports only until month end plus grace days | `apps/worker/test/imports.test.ts` (enforces month boundaries, grace periods and future timestamps); `apps/worker/test/api.test.ts` (submissionClosesAt; previous month open during the grace period) |
| FR-609 | Finalised by cron or lazily; idempotent; fleet revealed | `apps/worker/test/lifecycle.test.ts` (finalises after the grace period; runs the daily cron idempotently); `scripts/test/integration.test.ts` (finalises early) |
| FR-610 | Completed games immutable; deleted players kept | `apps/worker/test/lifecycle.test.ts` (late imports rejected, rebuild only verifies, settings never alter it; "Deleted player"); `scripts/test/integration.test.ts` (finalises early, refuses rebuild) |
| FR-611 | Leaderboard row fields | `apps/worker/test/lifecycle.test.ts` (ranks live leaderboards; achievements per row) |
| FR-612 | Ordering and tie-breaks, shared ranks 1, 1, 3 | `packages/game-engine/test/scoring.test.ts` (ranking: orders by score, destroyed, hits, fewer QSOs, earlier last score; shares ranks for exact ties); `apps/worker/test/lifecycle.test.ts` (ranks live leaderboards with tie-breakers) |
| FR-613 | Who is listed; completed standings frozen | `apps/worker/test/lifecycle.test.ts` (hides suspended players; keeps final standings for deleted players) |
| FR-614 | Leaderboard per non-scheduled game, provisional or final | `apps/worker/test/lifecycle.test.ts` (provisional true while open, false once finalised) |
| FR-615 | Public or members-only visibility | `apps/worker/test/api.test.ts` (honours members-only leaderboard visibility); `apps/worker/test/end-of-game.test.ts` (follows the leaderboard visibility setting) |
| FR-616 | Achievements shown, never affect ranking | `packages/game-engine/test/scoring.test.ts` (grants achievements for 1, 3 and all machines destroyed); `apps/worker/test/lifecycle.test.ts` (achievements on the row) |
| FR-617 | History list newest first, paginated | `apps/worker/test/lifecycle.test.ts` (lists history with player counts, newest first); `tests/e2e/replacement.spec.ts` (history lists both December games); pagination checked by hand |
| FR-618 | Revealed fleet, seed and commitment reproduce the layout | `apps/worker/test/lifecycle.test.ts` (reveals the fleet and verifies the commitment); `packages/game-engine/test/fleet.test.ts` (fleet commitment; validateFleetLayout rejects tampered layouts); `apps/worker/test/api.test.ts` (fleet refused before reveal) |
| FR-619 | One versioned API (v1) documented in one contract | `apps/worker/test/api.test.ts` (reports health and version: apiVersion v1); the contract in specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md checked by hand |
| FR-620 | One error envelope with stable codes and a request id | `apps/worker/test/api.test.ts` (returns structured errors for unknown routes and methods) |
| FR-621 | Cache lifetimes for public, changing and personal responses | `apps/worker/test/end-of-game.test.ts` (summary public max-age=3600; private for members); `apps/worker/test/activity.test.ts` (no-store when unavailable); the leaderboard, rules and fleet cache headers checked by hand |
| FR-622 | No seed or unhit machine cell before reveal | `apps/worker/test/api.test.ts` (never exposes the fleet seed or machine cells before reveal); `tests/e2e/a11y-smoke.spec.ts` (hidden fleet is not served to the browser) |
| FR-623 | Own state private; rebuild limited to 10 an hour | `apps/worker/test/imports.test.ts` (keeps players isolated; rebuilds a player result deterministically; limits rebuilds to 10 an hour) |
| FR-624 | Public health and version, no secrets | `apps/worker/test/api.test.ts` (reports health, version and security headers) |
| SC-603 | Replay reproduces final figures and ranks | `scripts/test/integration.test.ts` (rebuilds and verifies results); `apps/worker/test/imports.test.ts` (rebuilds a player result deterministically) |
| SC-604 | Recomputation confirms commitment; altered layouts fail | `apps/worker/test/lifecycle.test.ts` (verifies the commitment); `packages/game-engine/test/fleet.test.ts` (validateFleetLayout rejects tampered layouts) |
| SC-605 | No seeds or unhit cells in any response before reveal | `apps/worker/test/api.test.ts` (never exposes the fleet seed or machine cells before reveal) |
| SC-608 | Settings changes alter no existing game | `apps/worker/test/api.test.ts` (later settings changes do not alter the existing game); `apps/worker/test/lifecycle.test.ts` (settings changes never alter the finalised game) |

## 005 Game Board and Member Experience

Spec: [specs/005-game-board-and-member-experience/spec.md](../specs/005-game-board-and-member-experience/spec.md). Decisions:
[ADR-0001](decisions/0001-worker-static-assets-vs-pages.md), [ADR-0010](decisions/0010-svg-geographic-rendering.md),
[ADR-0015](decisions/0015-pskreporter-activity.md), [ADR-0017](decisions/0017-live-activity-heatmap.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-501 | Bookmarkable addresses, back/forward, "Page not found" view | `tests/e2e/a11y-smoke.spec.ts` (smoke: every public page renders, including an unknown address); back/forward and the "Page not found" wording checked by hand |
| FR-502 | Persistent navigation; sign-in needed views ask to sign in | `tests/e2e/member-journey.spec.ts` (leaderboard, history, profile and sign-out: main navigation, /board says "Sign in required" when signed out) |
| FR-503 | Welcome: brand, explanation, month, deadline, Join and Sign in | `tests/e2e/member-journey.spec.ts` (first upload: Welcome heading and join link); `tests/e2e/replacement.spec.ts` (the home page counts the replacement's allowance); deadline and time remaining checked by hand |
| FR-504 | Join order: callsign, log, preview, register, key, upload | `tests/e2e/member-journey.spec.ts` (first upload registers, shows the key once, imports and shows the board) |
| FR-505 | Key shown once; continue only after "I have saved my key" | `tests/e2e/member-journey.spec.ts` (first upload: Continue disabled until the box is ticked); Copy, "Save as file" and the leave warning checked by hand |
| FR-506 | Sign in with forgiving key format and one generic failure | `tests/e2e/member-journey.spec.ts` (returning member signs in with a lower-case key; wrong key gives one message); `apps/worker/test/auth.test.ts` (rejects wrong keys uniformly; blocks suspended accounts) |
| FR-507 | Recover with callsign and code, then the new key | `apps/worker/test/auth.test.ts` (organiser-approved recovery: exchanges a one-time code; rejects expired codes); the Recover page itself checked by hand |
| FR-508 | Upload by file picker with a preview before submission | `tests/e2e/member-journey.spec.ts` (first upload: import preview counts); `apps/web/src/web.test.tsx` (import preview: applies mode, station, open-month and earliest-N rules locally); drag-and-drop and progress checked by hand |
| FR-509 | Merge and "replace this month" modes (replace withdrawn by ADR-0024) | `apps/worker/test/imports.test.ts` (uploads only add: a replace upload is refused and removes nothing; any replace is refused before anything is stored) |
| FR-510 | Upload progress, result summary, resume without duplicates | `tests/e2e/member-journey.spec.ts` (Upload complete status with new contacts and duplicates ignored); `apps/worker/test/imports.test.ts` (retried batch is idempotent; never duplicates contacts on repeat uploads); resume after re-sign-in checked by hand |
| FR-511 | Board grid, legend, score and rank, fleet list without positions | `apps/web/src/web.test.tsx` (Board: renders 100 labelled cells); `tests/e2e/member-journey.spec.ts` (first upload: My battle board); `apps/worker/test/api.test.ts` (never exposes machine cells before reveal) |
| FR-512 | Distinct symbol, label and colour per cell state and blocked | `apps/web/src/web.test.tsx` (Board: non-colour state text and blocked squares; fog board legend); `apps/web/src/contrast.test.ts` (theme contrast) |
| FR-513 | Original silhouettes over destroyed machines | No automated test; the silhouettes on destroyed machines are checked by hand |
| FR-514 | Counters exactly as the server reports them | `tests/e2e/member-journey.spec.ts` (first upload: QSOs used, Missing locator and Outside board counters) |
| FR-515 | Switchable bundled map aligned with the grid | `apps/web/src/web.test.tsx` (fog board: a fogged board loads no map); the map switch, alignment and the notice when it cannot load checked by hand |
| FR-516 | Cell details: label, locator, bounds, state, shot details | `apps/web/src/web.test.tsx` (Board: selecting a cell shows its locator); `tests/e2e/a11y-smoke.spec.ts` (battle board keyboard operable: Enter opens details); bounds and shot details checked by hand |
| FR-517 | Board shows only server state, no hidden positions | `apps/worker/test/api.test.ts` (never exposes the fleet seed or machine cells before reveal); `tests/e2e/a11y-smoke.spec.ts` (hidden fleet is not served to the browser); `packages/game-engine/test/scoring.test.ts` (player board view reveals only own shots) |
| FR-518 | Leaderboard columns, shared ranks, provisional or final, month | `tests/e2e/member-journey.spec.ts` (leaderboard lists the player and says Provisional); `apps/worker/test/lifecycle.test.ts` (ranks live leaderboards with tie-breakers); own-row highlight and month selector checked by hand |
| FR-519 | Members-only mode shows a sign-in prompt to visitors | `apps/worker/test/api.test.ts` (honours members-only leaderboard visibility); `apps/worker/test/end-of-game.test.ts` (follows the leaderboard visibility setting); the prompt on Leaderboard and History checked by hand |
| FR-520 | History list; final standings, revealed fleet and browser verification | `tests/e2e/member-journey.spec.ts` (history: fleet revealed after finalisation); `apps/web/src/web.test.tsx` (fleet check moment: verified or could not verify); `tests/e2e/end-of-game.spec.ts` (reveal and debrief: Fleet verified); `apps/worker/test/lifecycle.test.ts` (lists history with player counts) |
| FR-521 | Deleted players shown as "Deleted player" | `apps/worker/test/lifecycle.test.ts` (keeps final standings for deleted players as "Deleted player"); `apps/worker/test/end-of-game.test.ts` (a player deleted after finalisation shows as "Deleted player") |
| FR-522 | Profile details and account actions | `tests/e2e/member-journey.spec.ts` (profile shows the import history; sign out); `apps/worker/test/auth.test.ts` (logout-all; rotates the key); `apps/worker/test/imports.test.ts` (exports personal data and records deletion requests); the page's other actions checked by hand |
| FR-523 | Help reads rule values from the active rules snapshot | `tests/e2e/member-journey.spec.ts` (rules page reflects the active game snapshot); `apps/web/src/web.test.tsx` (what counts: summarises a month from its own rules); the privacy notice is FR-538 |
| FR-524 | Each server error code has a message and next action | `tests/e2e/member-journey.spec.ts` (wrong key: one plain message); the messages for the other error codes checked by hand |
| FR-525 | Loading, empty and error states for every data view | No automated test for 005 views; loading, empty and error states checked by hand |
| FR-526 | Keyboard operable; grid one tab stop with arrow keys | `tests/e2e/a11y-smoke.spec.ts` (the battle board is keyboard operable and passes axe); `apps/web/src/web.test.tsx` (Board: roving tabindex and ArrowRight; InfoTip closes on Escape); Home/End and dialog focus checked by hand |
| FR-527 | Page titles, headings, landmarks, cell names, live regions | `apps/web/src/web.test.tsx` (Board: labelled cells with locator and state); `tests/e2e/a11y-smoke.spec.ts` (public pages have no serious axe violations; every page has a main h1) |
| FR-528 | WCAG 2.2 AA contrast, focus, targets, reflow, reduced motion | `apps/web/src/contrast.test.ts` (theme contrast, WCAG 2.2 AA); `tests/e2e/a11y-smoke.spec.ts` (axe scans); `tests/e2e/end-of-game.spec.ts` (reduced motion: nothing moves) |
| FR-529 | Mobile, tablet, desktop layouts; no sideways scroll | `tests/e2e/a11y-smoke.spec.ts` (every public page renders without horizontal overflow); `tests/e2e/end-of-game.spec.ts` (accessibility at 360 and 1280 px: no sideways scrolling) |
| FR-533 | Public Game options page lists every month setting | `apps/web/src/web.test.tsx` (Game options page explains every playing option; next battle links point at real rows); `tests/e2e/a11y-smoke.spec.ts` (/options renders and passes axe) |
| FR-534 | Square details hide the mask's review notes | No automated test; that square details show no land fraction or activity counts is checked by hand |
| FR-535 | Board replays what changed since the last look | `apps/web/src/lib/seen-board.test.ts` (freshSince: first look replays everything in firing order; only what changed; short replay); `apps/web/src/web.test.tsx` (fog clearing: the replay starts after it; reduced motion); the heatmap fade and radar ping checked by hand |
| FR-532 | Recent PSKReporter activity for a selected square | `apps/worker/test/activity.test.ts` (PSKReporter summary; shared cache; says so when unavailable; switched off); `apps/web/src/web.test.tsx` (square activity panel when activity is unavailable) |
| FR-537 | Opt-in live heatmap of current activity on the board | `apps/web/src/lib/live-spots.test.ts` (topics and spots; rolling window; LiveFeed pauses while hidden); `tests/e2e/live-heatmap.spec.ts` (opt-in, counts stations per square, remembered choice) |
| FR-538 | Privacy page from club settings; analytics only with a token | `apps/web/src/pages/Privacy.test.tsx` (visibility and retention; optional services; club wording; beacon loading); `apps/worker/test/api.test.ts` (offers analytics only with a valid token; passes on the privacy contact and legal basis); `scripts/test/unit.test.ts` (validates settings); `tests/e2e/a11y-smoke.spec.ts` (CSP allows the beacon and its report) |
| FR-536 | Each month's counting rules in plain words | `apps/web/src/web.test.tsx` (what counts: summarises a month from its own rules; announces rule changes and asks for a re-upload) |
| FR-530 | Military and radio theme, original art, licensed fonts | `apps/web/src/contrast.test.ts` (theme colours); originality, licences and theme fit checked by hand (design review) |
| FR-531 | Competition dates and times shown in UTC and labelled | `tests/e2e/replacement.spec.ts` (dates labelled UTC); time remaining in days and hours checked by hand |
| SC-502 | No serious axe issues; keyboard-only journeys | `tests/e2e/a11y-smoke.spec.ts` (public pages have no serious axe violations; battle board keyboard operable) |
| SC-506 | Help rule values match the rules snapshot | `tests/e2e/member-journey.spec.ts` (rules page reflects the active game snapshot); `apps/web/src/web.test.tsx` (what counts) |

## 004 Player Identity, Credentials and Sessions

Spec: [specs/004-player-identity-credentials-and-sessions/spec.md](../specs/004-player-identity-credentials-and-sessions/spec.md). Decisions:
[ADR-0002](decisions/0002-d1-persistence.md), [ADR-0004](decisions/0004-authentication-and-recovery.md),
[ADR-0013](decisions/0013-retention-deletion-and-replayability.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-401 | Register with a callsign, normalised to a valid base callsign | `apps/worker/test/auth.test.ts` (rejects portable designators and invalid callsigns; issues a one-time key: callsign upper-cased); `packages/shared/test/shared.test.ts` (callsigns) |
| FR-402 | Registration modes open, allowlist and closed | `apps/worker/test/auth.test.ts` (supports closed and allowlist registration modes); `scripts/test/integration.test.ts` (enforces alias uniqueness and settings validation: registration mode) |
| FR-403 | Atomic callsign claims; aliases also taken | `apps/worker/test/auth.test.ts` (makes concurrent first claims atomic; never issues a second key; rejects callsigns already used as another player's alias; claiming a player the organiser loaded) |
| FR-404 | Optional human verification, failing closed | No automated test; checked by hand with Turnstile configured (missing or failed challenge refused) |
| FR-405 | One-time 130-bit access key in `WM-` format | `apps/worker/test/auth.test.ts` (issues a one-time 130-bit key; never issues a second key for an existing callsign); `packages/shared/test/shared.test.ts` (access keys: formats and normalises) |
| FR-406 | Only one-way verifiers of keys and codes are stored | `apps/worker/test/auth.test.ts` (stores only a verifier); `scripts/test/integration.test.ts` (issues a recovery code: verifier stored, code never stored in plaintext) |
| FR-407 | Registration starts a session at once | `apps/worker/test/auth.test.ts` (starts a secure session: `/auth/me` signed in); `tests/e2e/member-journey.spec.ts` (first upload registers and imports) |
| FR-408 | Key shown once, saved, acknowledged before continuing | `tests/e2e/member-journey.spec.ts` (first upload registers, shows the key once: Continue disabled until acknowledged) |
| FR-409 | Sign in anywhere; key entry tolerant of formatting | `apps/worker/test/auth.test.ts` (logs in on a new device with callsign + key); `packages/shared/test/shared.test.ts` (access keys: formats and normalises); `tests/e2e/member-journey.spec.ts` (returning member signs in on a new device) |
| FR-410 | One identical failure; failures never create anything | `apps/worker/test/auth.test.ts` (rejects wrong keys uniformly; never issues a second key: no cookie); `tests/e2e/member-journey.spec.ts` (wrong key is rejected without revealing whether the callsign exists) |
| FR-411 | Suspended player refused without a session | `apps/worker/test/auth.test.ts` (blocks suspended accounts) |
| FR-412 | 256-bit session secret in a secure HttpOnly cookie, stored hashed | `apps/worker/test/auth.test.ts` (issues a one-time key and starts a secure session: cookie attributes; secret not in the database) |
| FR-412a | Opt-in remembered key per device, forgotten on sign-out | `apps/web/src/web.test.tsx` (remembered access key); `tests/e2e/member-journey.spec.ts` (a remembered access key signs the member back in until they sign out) |
| FR-413 | Sessions expire after 30 days | `apps/worker/test/auth.test.ts` (expires sessions after 30 days and reports SESSION_EXPIRED; cookie Max-Age) |
| FR-414 | Sign out here or everywhere, effective at once | `apps/worker/test/auth.test.ts` (logout revokes the current session; logout-all revokes every session) |
| FR-415 | "Who am I" without secrets | `apps/worker/test/auth.test.ts` (issues a one-time key: `/auth/me` principal) |
| FR-416 | Expired or revoked session treated as signed out with a reason | `apps/worker/test/auth.test.ts` (expires sessions after 30 days and reports SESSION_EXPIRED); the `revoked` and `missing` reasons are checked by hand |
| FR-417 | Rotate the key; old key and other sessions revoked | `apps/worker/test/auth.test.ts` (rotates the key, revoking the old key and other sessions; refuses to rotate the key without the current one; refuses a key that was already replaced); `tests/e2e/member-journey.spec.ts` (a new access key needs the current one) |
| FR-418 | Organiser issues a 72-hour single-use recovery code | `scripts/test/integration.test.ts` (issues a recovery code: verifier stored, sessions revoked, second issue supersedes the first) |
| FR-419 | Recovery gives a new key and keeps all data | `apps/worker/test/auth.test.ts` (exchanges a one-time code for a new key, preserving QSOs and scores) |
| FR-420 | One generic failure for any bad recovery code | `apps/worker/test/auth.test.ts` (a reused code gives RECOVERY_INVALID; rejects expired codes) |
| FR-421 | Credential changes never free a callsign | `apps/worker/test/auth.test.ts` (rejects expired codes and does not open the callsign for re-registration) |
| FR-422 | Aliases managed by the organiser and unique | `scripts/test/integration.test.ts` (enforces alias uniqueness); `apps/worker/test/auth.test.ts` (rejects callsigns already used as another player's alias); `apps/worker/test/imports.test.ts` (accepts approved aliases) |
| FR-423 | Suspend and reinstate; suspension blocks and keeps data | `apps/worker/test/auth.test.ts` (blocks suspended accounts); `apps/worker/test/lifecycle.test.ts` (hides suspended players); reinstatement and session revocation by `player suspend` are checked by hand |
| FR-424 | Fixed-window rate limits with retry-after | `apps/worker/test/auth.test.ts` (rate-limits repeated login failures per callsign; limits key change attempts to 5 per hour per player); the other limits and hashed addresses are checked by hand |
| FR-425 | State changes need JSON and the site's own origin | `apps/worker/test/auth.test.ts` (rejects state-changing requests without a same-origin Origin header; requires JSON); `apps/worker/test/imports.test.ts` (requires authentication and CSRF protection) |
| FR-426 | Security headers on every response | `apps/worker/test/api.test.ts` (reports health, version and security headers); `tests/e2e/a11y-smoke.spec.ts` (CSP: no page breaks the policy; API security headers) |
| FR-427 | Small bodies; fields validated for type and length | `apps/worker/test/auth.test.ts` (requires JSON and bounds body size; rejects invalid callsigns, including 30 characters); `packages/shared/test/shared.test.ts` (access keys: rejects malformed keys) |
| FR-428 | Secrets never in logs, errors, audit or exports | `apps/worker/test/auth.test.ts` (key and session secret not in stored data); `scripts/test/integration.test.ts` (recovery code not in the audit log); `apps/worker/test/imports.test.ts` (export holds no verifier or token hash) |
| FR-429 | Security events audited without secrets or callsigns | `scripts/test/integration.test.ts` (recovery issue: code not in the audit log; player delete: audited by player id, no callsign); the full event list is checked by hand with `audit list` |
| FR-430 | Request deletion; organiser processes and anonymises | `apps/worker/test/imports.test.ts` (records deletion requests); `scripts/test/integration.test.ts` (deletes a player per C-14); `apps/worker/test/lifecycle.test.ts` (keeps final standings for deleted players as "Deleted player") |
| FR-431 | Export all personal data, without verifiers | `apps/worker/test/imports.test.ts` (exports personal data and records deletion requests) |
| FR-432 | Store only the personal data needed | Checked by hand against the schema in migrations/ (no e-mail, real name, raw address or fingerprint) |
| FR-433 | Configurable, documented retention | `scripts/test/unit.test.ts` (validates settings: retention.qsoMonths); `apps/worker/test/lifecycle.test.ts` (deletes audit entries after 180 days); `scripts/test/integration.test.ts` (retention apply deletes audit entries); other purge periods documented in docs/OPERATIONS.md and checked by hand |
| FR-434 | Privacy notice with visibility and retention, no sign-in | `apps/web/src/pages/Privacy.test.tsx` (states visibility and retention from the club settings); `tests/e2e/a11y-smoke.spec.ts` (`/privacy` without signing in) |
| SC-408 | Foreign-origin, no-origin and non-JSON changes refused | `apps/worker/test/auth.test.ts` (rejects state-changing requests without a same-origin Origin header; requires JSON and bounds body size) |
| SC-410 | Processed deletion leaves no credentials, contacts or aliases | `scripts/test/integration.test.ts` (deletes a player per C-14: nothing left, standings kept) |

## 003 ADIF Parsing and Chronological Imports

Spec: [specs/003-adif-parsing-and-chronological-imports/spec.md](../specs/003-adif-parsing-and-chronological-imports/spec.md). Decisions:
[ADR-0002](decisions/0002-d1-persistence.md), [ADR-0003](decisions/0003-browser-side-adif-parsing.md),
[ADR-0011](decisions/0011-import-batch-protocol.md), [ADR-0014](decisions/0014-configurable-modes.md),
[ADR-0018](decisions/0018-operator-credit-for-other-stations.md), [ADR-0020](decisions/0020-adopt-radio-kit.md),
[ADR-0022](decisions/0022-upload-deadline.md), [ADR-0024](decisions/0024-uploads-only-add.md).

The ADIF parser itself comes from radio-kit (ADR-0020), whose own tests are not in this repository;
the tests below check it through War Machines' fixture and snapshots.

| Requirement | Summary | Tests |
|---|---|---|
| FR-301 | Pick or drop an `.adi`/`.adif` file up to 50 MB | `tests/e2e/member-journey.spec.ts` (first upload: an `.adi` file is read and previewed); the file type filter, 50 MB limit and drag and drop are checked by hand on the upload page |
| FR-302 | Length-delimited structure: header to `<EOH>`, records end at `<EOR>` | `packages/game-engine/test/fixtures.test.ts` (parses 12 complete records and reports the truncated last one); `scripts/test/characterisation.test.ts` (adif-edge-cases is unchanged) |
| FR-303 | Case-insensitive names, ignored text, type indicators | `packages/game-engine/test/fixtures.test.ts` (applies mode, station identity and duplicate rules: the upper-case record with a `:D` type is accepted); `scripts/test/characterisation.test.ts` (adif-edge-cases is unchanged) |
| FR-304 | UTF-8 byte lengths with a character-count fallback; BOM ignored | `packages/game-engine/test/fixtures.test.ts` (parses 12 complete records: "Jürgen" read whole); the warning, invalid UTF-8 and BOM cases are tested in radio-kit and checked by hand here |
| FR-305 | Malformed input handled per record | `packages/game-engine/test/fixtures.test.ts` (reports the truncated last one); `scripts/test/characterisation.test.ts` (adif-edge-cases is unchanged); other malformed cases are tested in radio-kit and checked by hand here |
| FR-306 | Parsing always ends with a result, never throws or hangs | No fuzz test in this repository (the parser is radio-kit's); checked by hand against radio-kit's tests |
| FR-307 | Parse off the main thread, with progress and cancel | Checked by hand: the upload page parses in a web worker and shows a progress bar |
| FR-308 | Extract the ten fields; locator only from `GRIDSQUARE` | `packages/game-engine/test/fixtures.test.ts` (F4XYZ has only `MY_GRIDSQUARE`, so no locator); `scripts/test/characterisation.test.ts` (normalise-edge-cases is unchanged) |
| FR-309 | Browser uses the server's normalisation and station rules | `apps/web/src/web.test.tsx` (import preview: applies mode, station, open-month and earliest-N rules locally); `packages/shared/test/shared.test.ts` (QSO normalisation; station identity and fingerprints) |
| FR-310 | Send only eligible contacts in open games; count the rest by reason | `apps/web/src/web.test.tsx` (import preview: outside open games, STATION_MISMATCH, MODE_NOT_ALLOWED, BAND_NOT_ALLOWED); `packages/game-engine/test/fixtures.test.ts` (station mismatch rejected) |
| FR-311 | Collapse duplicates, then earliest `qsoAllowance` per game | `packages/game-engine/test/fixtures.test.ts` (duplicate OH2XO collapsed; earliestPerMonth); `apps/web/src/web.test.tsx` (import preview: the cap) |
| FR-312 | Preview counts and coverage before an explicit confirmation | `apps/web/src/web.test.tsx` (import preview counts: records, eligible, to send, shots, on board); `tests/e2e/member-journey.spec.ts` (first upload: preview shows records and distinct squares before upload) |
| FR-313 | Merge or replace; replace withdrawn by ADR-0024 | `apps/worker/test/imports.test.ts` (uploads only add: a replace upload is refused and removes nothing); the upload page offering no replace is checked by hand |
| FR-314 | Batches of at most 500 records, with token, index and count | `apps/worker/test/imports.test.ts` (treats a retried batch as idempotent; bounds batch size and validates the envelope); the browser's batch splitting is checked by hand |
| FR-315 | Imports need a session and pass CSRF checks | `apps/worker/test/imports.test.ts` (requires authentication and CSRF protection) |
| FR-316 | Server re-validates every record; ignores client results | `apps/worker/test/imports.test.ts` (ignores client-supplied scoring fields; enforces month boundaries; rejects other stations and accepts approved aliases; stores only bands and modes the month counts) |
| FR-317 | Refuse batches over the allowance, 500 records or 256 KB | `apps/worker/test/imports.test.ts` (bounds batch size and validates the envelope: 501 records refused); `apps/worker/test/auth.test.ts` (requires JSON and bounds body size) |
| FR-318 | Future month, closed game and unlisted game are rejected | `apps/worker/test/imports.test.ts` (enforces month boundaries, grace periods and future timestamps) |
| FR-319 | Idempotent contacts and batches; conflicting reuse refused | `apps/worker/test/imports.test.ts` (never duplicates contacts or awards on repeat uploads; treats a retried batch as idempotent and rejects reuse with different parameters) |
| FR-320 | Each batch atomic; concurrent batches never lose contacts | `apps/worker/test/imports.test.ts` (concurrent first batches of one upload both count) |
| FR-321 | Recompute results from all stored contacts after each batch | `apps/worker/test/imports.test.ts` (scores hits, misses and destruction on the server; processes QSOs chronologically regardless of upload order) |
| FR-322 | Replace deletes missing contacts; withdrawn by ADR-0024 | `apps/worker/test/imports.test.ts` (uploads only add; a merge names no scopes, any replace is refused before anything is stored); `scripts/test/integration.test.ts` (qso: organiser corrections) |
| FR-323 | Batch counts and per-game results; status and history | `apps/worker/test/imports.test.ts` (scores hits, misses and destruction; treats a retried batch as idempotent: status by id and recent imports); `tests/e2e/member-journey.spec.ts` (repeat uploads: new contacts and duplicates reported) |
| FR-324 | No uploaded files or raw records stored or logged | Checked by hand: the `qsos` table holds normalised fields only and the page sends parsed fields only |
| FR-325 | Stable error codes with member-facing messages | `apps/worker/test/auth.test.ts` (CSRF_REJECTED; requires JSON and bounds body size; blocks suspended accounts); `apps/worker/test/imports.test.ts` (UNAUTHENTICATED; IMPORT_CONFLICT; VALIDATION_FAILED for replace; RATE_LIMITED on rebuilds); client-side codes checked by hand |
| FR-326 | Interrupted imports resume safely with the same token | `apps/worker/test/imports.test.ts` (treats a retried batch as idempotent); resuming in the same tab after signing in again is checked by hand |
| FR-327 | Results depend only on the set of contacts received | `apps/worker/test/imports.test.ts` (processes QSOs chronologically regardless of upload order; never duplicates contacts on repeat uploads) |
| FR-328 | Re-sent contact updates stored details only by the set rule | `apps/worker/test/imports.test.ts` (a stored square never moves; a contact sent without a valid square can still be given one, once) |
| FR-329 | Import batches rate limited per member | No automated test of the import limit; checked by hand (61 batches in 10 minutes give `RATE_LIMITED` with a retry delay) |
| SC-304 | Re-uploads and retries add nothing | `apps/worker/test/imports.test.ts` (never duplicates contacts or awards on repeat uploads; treats a retried batch as idempotent); `tests/e2e/member-journey.spec.ts` (repeat uploads never double count) |

## 002 Fleet Generation and Deployment Eligibility

Spec: [specs/002-fleet-generation-and-deployment-eligibility/spec.md](../specs/002-fleet-generation-and-deployment-eligibility/spec.md). Decisions:
[ADR-0007](decisions/0007-eligibility-mask.md), [ADR-0005](decisions/0005-deterministic-game-replay.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-201 | Versioned mask per region, flag and note per square | `packages/game-engine/test/region.test.ts` (eligibility mask validation); `packages/game-engine/test/defaults.test.ts` (default rules use the reviewed land mask); `scripts/test/unit.test.ts` (loads a board with its newest mask) |
| FR-202 | Deployable iff at least 50% land on a 20 x 20 lattice | `packages/game-engine/test/defaults.test.ts` (blocks sea-majority squares); the land sampling in `scripts/mask-generate.ts` and the method recorded in config/masks/*.json checked by hand |
| FR-203 | Activity is review evidence only | Checked by hand: activity appears only in config/masks/*.review.md, never changes a decision |
| FR-204 | Overrides need a reason and a known square | Checked by hand: `config/masks/central-europe-v1.overrides.json` and its handling in `scripts/mask-generate.ts` |
| FR-205 | Visual review report with highlighted borderline squares | Checked by hand: the reports in config/masks/*.review.md |
| FR-206 | Reproducible generation and a check mode | `packages/game-engine/test/defaults.test.ts` (engine default mask is identical to the reviewed config mask); regeneration matching the committed mask checked by hand (rerun `npm run mask:generate` and compare) |
| FR-207 | Used mask versions never change; each game keeps a copy | `apps/worker/test/api.test.ts` (creates the current game with an immutable rules snapshot, mask included); `apps/worker/test/lifecycle.test.ts` (settings changes never alter the finalised game) |
| FR-208 | Generation fails if the default fleet cannot fit | `packages/game-engine/test/fleet.test.ts` (fails clearly when no legal placement exists); the fleet check in `scripts/mask-generate.ts` checked by hand |
| FR-209 | Straight, contiguous runs of the machine's length | `packages/game-engine/test/fleet.test.ts` (always yields straight, contiguous, in-mask, non-overlapping machines, 2,000 seeds; validateFleetLayout rejects tampered layouts) |
| FR-210 | Every occupied square on the board and deployable | `packages/game-engine/test/fleet.test.ts` (always yields straight, contiguous, in-mask, non-overlapping machines) |
| FR-211 | No overlap; optional no-touch rule | `packages/game-engine/test/fleet.test.ts` (non-overlapping machines, 2,000 seeds; respects the optional no-touch rule) |
| FR-212 | Placement deterministic from seed and rules | `packages/game-engine/test/fleet.test.ts` (PRNG: deterministic per seed, pins the reference sequence; fleet generation is deterministic; pins a golden layout); `scripts/test/characterisation.test.ts` (fleet and prng are unchanged) |
| FR-213 | Longest first, seeded order, exhaustive backtracking | `packages/game-engine/test/fleet.test.ts` (finds the only legal layouts in a tight mask via backtracking; keeps machine order and specs from the rules) |
| FR-214 | `FLEET_PLACEMENT_IMPOSSIBLE` with diagnostics, no partial layout | `packages/game-engine/test/fleet.test.ts` (fails clearly when no legal placement exists); the diagnostic details checked by hand |
| FR-215 | 128-bit seed from a secure random source | Checked by hand: `apps/worker/src/services/games.ts` and `scripts/admin.ts` use randomHex(16) |
| FR-216 | All players face one layout | `apps/worker/test/api.test.ts` (creates exactly one fleet under concurrent first access) |
| FR-217 | Regeneration only before the start and with no contacts | Checked by hand: `game regenerate` in `scripts/admin.ts` refuses a started game or one with QSOs (no test) |
| FR-218 | Published commitment = SHA-256 of seed and layout | `packages/game-engine/test/fleet.test.ts` (fleet commitment: deterministic SHA-256 over seed and canonical layout); `apps/worker/test/lifecycle.test.ts` (reveals the fleet and verifies the commitment); `scripts/test/integration.test.ts` (game verify: commitmentOk) |
| FR-219 | No machine squares or seed anywhere before reveal | `apps/worker/test/api.test.ts` (never exposes the fleet seed or machine cells before reveal); `apps/worker/test/end-of-game.test.ts` (unrevealed fleet: no public route names a machine square); `apps/worker/test/certificates.test.ts` (unrevealed fleet: no board, no square); bundles and logs checked by hand |
| FR-220 | Reveal only for completed games with reveal on; verifiable | `apps/worker/test/lifecycle.test.ts` (finalises after the grace period, reveals the fleet and verifies the commitment); `apps/worker/test/api.test.ts` (fleet request refused before reveal); `apps/worker/test/replacement.test.ts` (keeps the new fleet secret); a completed game without reveal refusing the request checked by hand |
| FR-221 | Default region and mask support the default fleet | `packages/game-engine/test/defaults.test.ts` (default rules are valid and use the reviewed land mask); `packages/game-engine/test/fleet.test.ts` (2,000 seeds under the default rules) |

## 001 Game Engine: Maidenhead Mapping, QSO Eligibility and Scoring

Spec: [specs/001-game-engine-maidenhead-and-scoring/spec.md](../specs/001-game-engine-maidenhead-and-scoring/spec.md). Decisions:
[ADR-0005](decisions/0005-deterministic-game-replay.md), [ADR-0006](decisions/0006-game-rule-versioning.md), [ADR-0014](decisions/0014-configurable-modes.md).

| Requirement | Summary | Tests |
|---|---|---|
| FR-101 | Region definition validated, each fault with a reason | `packages/game-engine/test/region.test.ts` (non-default regions: rejects invalid region; handles negative longitudes and latitudes; non-square boards) |
| FR-102 | Default region is central-europe-v1, 10 x 10 | `packages/game-engine/test/region.test.ts` (default region: spans 2°E-22°E and 43°N-53°N as 10x10) |
| FR-103 | Squares labelled column letter then row number | `packages/game-engine/test/region.test.ts` (maps every one of the 100 cells exactly; labels beyond J) |
| FR-104 | Only 4-, 6- or 8-character Maidenhead locators accepted | `packages/shared/test/shared.test.ts` (Maidenhead locator syntax: accepts, rejects); `packages/game-engine/test/region.test.ts` (rejects malformed locators and off-board squares) |
| FR-105 | Locator maps to a square from its first four characters | `packages/game-engine/test/region.test.ts` (maps every one of the 100 cells; half-open edges; field boundaries; uses only the first four characters) |
| FR-106 | Reference table and round-trip of every square | `packages/game-engine/test/region.test.ts` (maps JO20 to B3 etc., master spec examples; maps every one of the 100 cells exactly and round-trips) |
| FR-107 | Square to locator and geographic bounds | `packages/game-engine/test/region.test.ts` (maps every one of the 100 cells: cellSquare and cellBounds) |
| FR-108 | Shot square from the contacted station's locator only | `packages/game-engine/test/fixtures.test.ts` (applies mode, station identity and duplicate rules: F4XYZ with only MY_GRIDSQUARE has no locator) |
| FR-109 | Callsign normalisation, validity and base callsign | `packages/shared/test/shared.test.ts` (callsigns: accepts, rejects, normalises case and whitespace, base callsigns); `scripts/test/characterisation.test.ts` (callsigns is unchanged) |
| FR-110 | UTC date and time; 4-digit time; impossible values rejected | `packages/shared/test/shared.test.ts` (UTC time: parses HHMMSS and HHMM; rejects impossible dates and times) |
| FR-111 | Mode normalisation; rules `modes` decide which count | `packages/shared/test/shared.test.ts` (normalises modes: MFSK takes its submode; decides which modes count from the rules); `apps/worker/test/imports.test.ts` (accepts any mode by default; stores only modes the month counts); `packages/game-engine/test/fixtures.test.ts` (legacy snapshot keeps FT8 only) |
| FR-112 | Supported band from BAND, else from frequency | `packages/shared/test/shared.test.ts` (bands: rejects unknown bands, out-of-band frequencies; derives band from frequency when BAND is missing or invalid) |
| FR-113 | Station identity order; belongs to player or alias | `packages/shared/test/shared.test.ts` (station identity: uses STATION_CALLSIGN, then OPERATOR, then assumed; accepts approved aliases and rejects other stations); `apps/worker/test/imports.test.ts` (rejects other stations and accepts approved aliases) |
| FR-114 | Eligibility rules, one rejection reason each | `packages/shared/test/shared.test.ts` (rejects invalid worked callsigns and datetimes; keeps missing/invalid locators as eligible contacts); `packages/game-engine/test/scoring.test.ts` (ignores QSOs outside the game window); `apps/worker/test/imports.test.ts` (enforces month boundaries, grace periods and future timestamps) |
| FR-115 | Contact identity; equal identities collapse to one | `packages/shared/test/shared.test.ts` (builds stable fingerprints that collapse same-second duplicates only); `packages/game-engine/test/scoring.test.ts` (deduplicates repeated fingerprints; duplicate locator preference is order independent); `apps/worker/test/imports.test.ts` (never duplicates contacts or awards on repeat uploads) |
| FR-116 | Total order of eligible contacts, independent of input | `packages/game-engine/test/scoring.test.ts` (breaks identical timestamps by worked callsign, band, then fingerprint; consumes the earliest N regardless of input order) |
| FR-117 | First `qsoAllowance` contacts consumed; late earlier import re-derives | `packages/game-engine/test/scoring.test.ts` (consumes the earliest N eligible QSOs; recomputes when a late import predates counted contacts); `apps/worker/test/imports.test.ts` (processes QSOs chronologically regardless of upload order) |
| FR-111a | Optional `bands` rule, checked before the allowance | `packages/shared/test/shared.test.ts` (band rule); `packages/game-engine/test/shared-hits.test.ts` (band rule in scoring: ignores contacts on bands the month does not count; validates the band list); `apps/worker/test/imports.test.ts` (stores only bands the month counts) |
| FR-118a | `locatorRequired`: no locator, no allowance used | `packages/game-engine/test/scoring.test.ts` (with locatorRequired, contacts without a valid locator use no allowance and fire no shot); `packages/game-engine/test/fixtures.test.ts` (default rules ignore contacts without a locator) |
| FR-118 | Consumed contact classified as one outcome | `packages/game-engine/test/scoring.test.ts` (one shot per square, repeats consume allowance; counts missing and invalid locators and off-board contacts without shots) |
| FR-119 | Shot on a mask-blocked square is a miss | `packages/game-engine/test/scoring.test.ts` (allows shots on mask-blocked cells, which are always misses) |
| FR-120 | Hit points per square, destroy bonus once | `packages/game-engine/test/scoring.test.ts` (awards hit points and a one-time destruction bonus; honours configurable scoring values) |
| FR-121 | Per-player result fields and counters | `packages/game-engine/test/scoring.test.ts` (consumes the earliest N: consumed, eligible, remaining, outcomes; reports zero-score results with null tie-break keys); `apps/worker/test/imports.test.ts` (scores hits, misses and destruction on the server) |
| FR-122 | Achievements at 1, 3 and all destroyed; no effect on rank | `packages/game-engine/test/scoring.test.ts` (grants achievements for 1, 3 and all machines destroyed); `apps/worker/test/lifecycle.test.ts` (ranks live leaderboards with tie-breakers) |
| FR-123 | Shots and allowance scoped to one player in one game | `packages/game-engine/test/scoring.test.ts` (ignores QSOs outside the game window); `apps/worker/test/imports.test.ts` (keeps players isolated) |
| FR-124 | Ranking keys and order | `packages/game-engine/test/scoring.test.ts` (ranking: orders by score, destroyed, hits, fewer QSOs, earlier last score); `apps/worker/test/lifecycle.test.ts` (ranks live leaderboards with tie-breakers) |
| FR-125 | Competition ranking for ties; zero-eligible players left out | `packages/game-engine/test/scoring.test.ts` (shares ranks for exact ties, competition ranking 1,1,3); leaving out players with no eligible contacts and callsign order within a rank checked by hand |
| FR-126 | Byte-identical results whatever the input order | `packages/game-engine/test/scoring.test.ts` (every permutation gives byte-identical results; reproducible from a frozen JSON rules snapshot); `packages/game-engine/test/shared-hits.test.ts` (identical results for any order of players and contacts); `apps/worker/test/imports.test.ts` (rebuilds a player result deterministically) |
| FR-127 | Rule set validated, all faults reported | `packages/game-engine/test/defaults.test.ts` (default rules are valid); `packages/game-engine/test/region.test.ts` (rejects invalid region; eligibility mask validation); `scripts/test/unit.test.ts` (validates settings: qsoAllowance 0 refused); not every range has a test |
| FR-128 | Rules fingerprint is SHA-256 of canonical form | `apps/worker/test/api.test.ts` (immutable rules snapshot: rulesHash unchanged); `apps/worker/test/lifecycle.test.ts` (settings changes never alter the finalised game's rulesHash); key-order invariance checked by hand |
| FR-129 | Engine version recorded; unsupported major refused | `apps/worker/test/api.test.ts` (reports health, version: engineVersion); `packages/game-engine/test/fog.test.ts` (a rules change, not an engine change); the `UNSUPPORTED_ENGINE_VERSION` refusal checked by hand (no test) |
| FR-130 | Golden games replayed byte-for-byte on every release | `packages/game-engine/test/fleet.test.ts` (pins a golden layout for the default rules); `scripts/test/characterisation.test.ts` (outputs unchanged against 048f1ea); no golden game results set, checked by hand |
| FR-131 | No clock, network, randomness or platform service | Checked by hand: a search of `packages/game-engine/src` for Date.now, Math.random and fetch finds none |
| FR-132 | No input path for scores, hits, ranks or positions | `apps/worker/test/imports.test.ts` (ignores client-supplied scoring fields) |
| SC-101 | All default squares, examples and 4/6/8 variants map | `packages/game-engine/test/region.test.ts` (maps every one of the 100 cells; master spec examples; uses only the first four characters of 6- and 8-character locators) |
| SC-108 | Same contacts fed 1, 2 or 10 times give the same result | `apps/worker/test/imports.test.ts` (never duplicates contacts or awards on repeat uploads); `packages/game-engine/test/scoring.test.ts` (deduplicates repeated fingerprints defensively) |
