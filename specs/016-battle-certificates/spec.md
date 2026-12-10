# Feature Specification: Battle certificates

**Feature Branch**: `016-battle-certificates`

**Created**: 2026-12-10

**Status**: Implemented

**Input**: Product owner: "Certificates. Users should be able to download a certificate for any of the battles. Certificates should be downloadable. They should have our theme. If we can get people to download in PDF and PNG, that would be great. They should also be able to view the certificate. Include any badges or medals they won during the battle. Make it look really nice and add as much detail/content as you feel makes sense."

Builds on: [005 game board and member experience](../005-game-board-and-member-experience/spec.md) (theme, achievement badges), [006 leaderboards, history and game lifecycle](../006-leaderboards-history-and-game-lifecycle/spec.md) (final standings, fleet reveal), [012 armour, team games and hidden fleet](../012-armour-team-hidden-fleet/spec.md), [014 end-of-game moments](../014-end-of-game-moments/spec.md) (debrief, podium, honour roll, fleet check), [015 replacement games](../015-replacement-games/spec.md).

## Overview

Every finalised battle (a game: usually one calendar month, or part of one when it was replaced) gives each operator in its final standings a certificate: a single landscape page in the War Machines gunmetal and camo style that records what they did in that battle. A player can open it in the browser, then download it as a PDF to print or as a PNG image to post or send.

The certificate is a keepsake and a record. It carries:

- the club's name and logo, and the battle's name, dates and board;
- the operator's callsign, set large, with their final rank out of the number of operators;
- their numbers: points, hits out of shots with accuracy, machines destroyed out of the fleet, and the contacts it took;
- their honours: a podium medal for first, second or third place, the "VICTORY" stamp for first, and every achievement badge they earned in that battle;
- details of the battle: the machines they destroyed and when, their best shot, how they compare with the club average, and, in shared-board months, their part in destroying the fleet;
- the proof: a certificate number, the date the results were finalised, the fleet-check result, and a link (also as a scannable code) to the certificate's page on the club's site, where anyone can check it.

Certificates are built from the final standings, which never change once a battle is finalised (Constitution IV), so the same certificate always shows the same facts.

## Clarifications

### Session 2026-12-10

- Q: Should battles still in progress (provisional results) have certificates? → A: No. Certificates are only for finalised battles, so a certificate is a fixed record.
- Q: Who can see a player's certificate? → A: Anyone who can see the battle's final standings, following the club's leaderboard visibility setting (public or members only).
- Q: Can the best contact appear on a certificate others can see? → A: Only as a "best shot": the machine and the UTC time, never the station worked, and never the square while the fleet is unrevealed.
- Q: Do podium medals change scoring or achievements? → A: No. Gold, silver and bronze medals are new honours for display only; scoring, ranking and achievements are unchanged.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - View my certificate for a finished battle (Priority: P1)

A signed-in player opens a finalised battle they played (from History, the battle's page or their profile) and selects "View certificate". The certificate appears full width in the page: themed border and camo, the club name and logo, "Certificate of Service", their callsign, "placed 3rd of 24 operators", their numbers, their medal and badges, and the verification block at the foot.

**Why this priority**: Seeing the certificate is the heart of the feature, and every other story (downloads, sharing) uses the same certificate.

**Independent Test**: Finalise a test battle with several players; sign in as one, open the battle and view the certificate; check every value against the final standings and the player's board.

**Acceptance Scenarios**:

1. **Given** a finalised battle the player is ranked in, **When** they open the battle page, **Then** a "View certificate" action is shown.
2. **Given** the certificate is shown, **Then** it gives the callsign, battle name, battle dates (UTC), board name, final rank and number of ranked operators, points, hits and shots with accuracy as a whole-number percentage, machines destroyed out of the fleet size, and the contacts used to reach the final score out of the allowance.
3. **Given** a battle still in progress or in its grace period, **Then** there is no certificate; the battle page says certificates are issued once the results are final.
4. **Given** a player who is not in the final standings of that battle (they did not play it), **Then** they get no certificate for it.
5. **Given** the certificate is viewed on a phone, **Then** it scales down to fit the screen width with no sideways scrolling, and the same facts are available as text below it.

---

### User Story 2 - Download the certificate as PDF or PNG (Priority: P1)

From the certificate view, the player selects "Download PDF" or "Download PNG". The PDF is a single A4 landscape page ready to print; the PNG is a sharp image of the same design, suitable for printing or posting online.

**Why this priority**: The product owner asked for downloads in both formats; a certificate people cannot keep is of little use.

**Independent Test**: Download both formats for one certificate; open each and compare it with the on-screen certificate; print the PDF on A4.

**Acceptance Scenarios**:

1. **Given** the certificate view, **When** the player selects "Download PDF", **Then** a one-page A4 landscape PDF is saved whose content matches the on-screen certificate.
2. **Given** the certificate view, **When** the player selects "Download PNG", **Then** a PNG image of the same certificate is saved, at least 3508 by 2480 pixels (A4 at 300 dots per inch).
3. **Given** either download, **Then** the file is named from the callsign and battle (for example `G4ABC-war-machines-2026-12.pdf`, with a replacement battle's sequence added, for example `2026-12b`).
4. **Given** the PDF, **Then** its text (callsign, battle, rank, numbers, certificate number) can be selected and searched, not only seen as a picture.
5. **Given** a download is in progress, **Then** the button shows that it is working and cannot start a second download; if it fails, a clear message says so and the player can try again.

---

### User Story 3 - Medals and badges on the certificate (Priority: P1)

The certificate shows the honours won in that battle: a gold, silver or bronze medal for first, second or third place (shared by tied players), the "VICTORY" stamp for every player ranked first, and each achievement badge earned that battle ("First machine destroyed", "Three machines destroyed", "Entire fleet destroyed"), each drawn as an insignia with its name in text.

**Why this priority**: The product owner asked for this specifically; honours are what make the certificate worth keeping.

**Independent Test**: In a test battle with a winner, a tie for second and a player with all three badges, check each player's certificate shows exactly the medals and badges they earned.

**Acceptance Scenarios**:

1. **Given** a player ranked first, **Then** the certificate shows the gold medal and the "VICTORY" stamp; tied first-place players each get both.
2. **Given** a player ranked second or third, **Then** the certificate shows the silver or bronze medal, shared by tied players.
3. **Given** a player ranked fourth or lower, **Then** no medal or stamp is shown, and the honours area shows their badges, or "Served with distinction in [battle]" when they earned none.
4. **Given** each achievement badge the player earned in that battle, **Then** it is shown with its name; badges from other battles are not.
5. **Given** a shared-board month (team or first-come) in which the fleet was destroyed, **Then** a player credited with a hit gets a "Fleet destroyed together" honour naming the date the last machine fell, and a player who destroyed a machine is credited with it by name.

---

### User Story 4 - Battle details that make the certificate personal (Priority: P2)

Below the numbers, the certificate tells the player's battle: the machines they destroyed in the order they fell, each with its name and UTC date; their best shot (the machine their best contact destroyed, or their first hit, with its date and time, never the station worked); a small picture of their final board showing hits, misses and destroyed machines; their score against the club average; and the playing options of the battle (for example "Team game", "Armour 2", "Hidden fleet").

**Why this priority**: These details turn a generic certificate into a record of the player's own battle; they are wanted but the certificate is still useful without them.

**Independent Test**: For a player who destroyed two machines in an armoured team month, check the machine list, best shot, board picture, club average line and options against the stored results.

**Acceptance Scenarios**:

1. **Given** a player who destroyed machines, **Then** each is listed by name with the UTC date it was destroyed, oldest first, up to the size of the fleet.
2. **Given** a player with a best contact, **Then** the best shot line gives the machine it destroyed (if any) and the UTC date and time, and never the worked callsign or (while the fleet is not revealed) the square.
3. **Given** a player with no hits, **Then** the best shot line is replaced with "No hits this battle", and the certificate still shows their contacts and rank.
4. **Given** a battle whose fleet was revealed, **Then** the board picture uses distinct symbols for hit, miss and destroyed squares (not colour alone) and outlines the machines never found; **given** the fleet was not revealed, **Then** there is no board picture.
5. **Given** the club average is known, **Then** the certificate states it next to the player's points (for example "23 points, club average 14.2").
6. **Given** the battle ended early or replaced another, **Then** the certificate says so with the date, as History does.

---

### User Story 5 - Share and check a certificate online (Priority: P2)

Each certificate has its own page on the club's site. The certificate's verification block shows its link and a scannable code. Anyone with the link (subject to the club's leaderboard setting) can open the page and see the certificate with a "Verified: matches the final standings" note, and can download it themselves.

**Why this priority**: A certificate that can be checked is worth more, and a link is the easiest way to share it on club pages and social media. It builds on Stories 1 and 2.

**Independent Test**: Open a certificate's link while signed out; check it matches the signed-in view (apart from the personal-only items) and shows the verification note; scan the code from a printed PDF and check it opens the same page.

**Acceptance Scenarios**:

1. **Given** a certificate's link, **When** anyone opens it and the club's leaderboard is public, **Then** they see the certificate and a note that it matches the final standings of that battle.
2. **Given** the club has made the leaderboard visible to members only, **Then** only signed-in members can open certificate links; others are asked to sign in.
3. **Given** a link with a callsign that is not in that battle's final standings, or a battle that is not final, **Then** the page says no such certificate exists.
4. **Given** any viewer, **Then** the certificate shows only what the final standings and the revealed fleet already make public, plus the best shot line (which names no station). When the fleet was never revealed, the certificate has no board picture, because hit squares would show where machines were.
5. **Given** the printed certificate's scannable code, **When** it is scanned, **Then** it opens the certificate's page.
6. **Given** a player in the final standings selects another player's callsign, **Then** they can open that player's certificate from there.

---

### User Story 6 - All my certificates in one place (Priority: P3)

The player's profile lists every finalised battle they took part in, newest first, each with their rank, points, any medal, and links to view and download its certificate.

**Why this priority**: Convenient for long-standing players and for printing a set, but each certificate is already reachable from its battle.

**Independent Test**: Give a player results in three finalised battles and one battle in progress; check the profile lists the three, in order, with the right rank and medal, and not the one in progress.

**Acceptance Scenarios**:

1. **Given** a player with finalised battles, **Then** the profile lists each with battle name, rank of operators, points, medal (if any) and "View certificate".
2. **Given** a player with no finalised battles, **Then** the list says certificates appear once a battle they played is final.

### Edge Cases

- A player renamed or added callsign aliases after the battle: the certificate shows the callsign recorded in that battle's final standings.
- A player deleted their account: no certificate is issued or shown for them, and their certificate links say no such certificate exists, as their final standings entry is anonymised.
- A long battle name (such as "December 2026 (game 2)") or a long callsign (such as "DL/G4ABC/P"): the layout fits them without overlapping or cutting off text.
- Battles finalised before this feature: certificates work for them; statistics that were not kept for older months (such as the club average) are left out rather than shown as zero.
- Ties: tied players share the rank shown ("Joint 2nd of 24 operators").
- A battle with a single operator: they are first of one and receive the gold medal and "VICTORY".
- The fleet check could not run or failed: the verification block says "Fleet check: could not verify" with the reason, never a success mark.
- Light and dark site themes: the certificate itself always uses the same design, so the downloaded file does not depend on the viewer's theme.
- The club has no logo set: the "Issued by" panel shows the club name without a seal.
- Slow or old devices: creating a download may take a few seconds; the page stays usable and shows progress.
- A browser that cannot create one of the formats: that button explains it is not available in this browser, and the other format and the on-screen view still work.

## Requirements *(mandatory)*

### Functional Requirements

**Who gets a certificate**

- **FR-1601**: A certificate MUST exist for every player in the final standings of every finalised battle, including battles that ended early or replaced another, and for no other player or battle.
- **FR-1602**: Battles that are in progress, in their grace period or not yet finalised MUST NOT offer certificates, and MUST say that certificates are issued once results are final.
- **FR-1603**: A player who has deleted their account MUST NOT have a certificate shown or issued.

**Content**

- **FR-1610**: Each certificate MUST show the club name and, when one is set, the club logo (as a seal in the "Issued by" panel), the title "Certificate of Service", the battle name, its start and end dates in UTC, its board name, and the callsign recorded in the final standings.
- **FR-1611**: Each certificate MUST show the final rank as an ordinal of the number of ranked operators ("3rd of 24 operators", "Joint 2nd" for ties), points, hits and unique shots with accuracy as a whole-number percentage, machines destroyed out of the fleet size, and contacts used to reach the final score out of the battle's allowance.
- **FR-1612**: Each certificate MUST show a gold, silver or bronze medal for ranks 1, 2 and 3 (shared by ties), the "VICTORY" stamp for every player ranked first, and every achievement badge the player earned in that battle with its name in text.
- **FR-1613**: In a shared-board month whose fleet was destroyed, every player credited with a hit MUST receive the "Fleet destroyed together" honour with the date the last machine fell, and each machine a player destroyed MUST be credited to them by name.
- **FR-1614**: Each certificate MUST list the machines the player destroyed, oldest first, with each machine's name and UTC date.
- **FR-1615**: Each certificate MUST show the player's best shot (the machine their best contact destroyed, else their first hit) with its UTC date and time, or "No hits this battle". It MUST NOT name the station worked, and MUST NOT name the square unless the fleet has been revealed.
- **FR-1616**: When the battle's fleet was revealed, each certificate MUST include a picture of the player's final board using distinct symbols for hit, miss and destroyed squares, with outlines of the machines never found. When the fleet was not revealed, the certificate MUST NOT include the board picture.
- **FR-1617a**: A certificate's details MUST remain available after the battle's contacts are removed under the retention policy. For a battle finalised before this feature whose contacts are no longer kept, the certificate MUST still show the numbers and honours, and say that the battle details are no longer available.
- **FR-1617**: Each certificate MUST show the club average points when known, and the battle's playing options that differ from the defaults, using the names on the Game options page.
- **FR-1618**: A battle that ended early or replaced another MUST say so on its certificates with the date.

**Proof**

- **FR-1620**: Each certificate MUST carry a certificate number that is the same every time it is produced for that player and battle, is unique within the installation, and reveals nothing hidden.
- **FR-1621**: Each certificate MUST show the date the results were finalised, the date it was produced, the fleet-check result (verified with the commitment's publication date, or could not verify with the reason), and the certificate's link, also as a scannable code.
- **FR-1622**: Each certificate MUST have its own page, reachable from its link, that shows the certificate and a note confirming it matches the final standings of that battle.

**Viewing and downloading**

- **FR-1630**: A player MUST be able to view their certificate from the battle's page and from their profile; anyone allowed to see a battle's final standings MUST be able to open any ranked player's certificate from those standings.
- **FR-1631**: Certificate pages MUST follow the club's leaderboard visibility setting: public, or signed-in members only.
- **FR-1632**: The certificate view MUST offer "Download PDF" (one A4 landscape page with selectable, searchable text) and "Download PNG" (at least 3508 by 2480 pixels), each matching the on-screen certificate.
- **FR-1633**: Downloaded files MUST be named `<callsign>-war-machines-<battle id>.<pdf|png>`, with characters that are not allowed in file names replaced.
- **FR-1634**: While a download is being made, its button MUST show progress and MUST NOT start a second one; on failure the player MUST get a clear message and be able to retry.
- **FR-1635**: The profile MUST list the player's finalised battles, newest first, with rank, points, medal and links to view and download each certificate.

**Design and accessibility**

- **FR-1640**: Certificates MUST use the gunmetal and camo palette, the site's display and body fonts, and military motifs (stencilled headings, insignia, stamps, a riveted or engraved border); confetti and party effects MUST NOT be used.
- **FR-1641**: The certificate MUST look the same in the site's light and dark themes and on every device, so downloads do not depend on how it was viewed.
- **FR-1642**: The certificate view MUST fit screens down to 360 pixels wide with no sideways scrolling, and MUST give every fact on the certificate as text for assistive technology; medals and badges MUST be named in text, not by colour or picture alone.
- **FR-1643**: The download buttons and certificate links MUST be keyboard operable with visible focus, and the text on the certificate MUST meet WCAG 2.2 AA contrast.

**Hidden information and privacy**

- **FR-1650**: A certificate MUST NOT reveal any machine position, fleet layout or other hidden information that the final standings and revealed fleet do not already make public (Constitution V).
- **FR-1651**: A certificate MUST NOT show any station the player worked, their contacts' details, or any personal data other than the callsign in the final standings.

**Options page**

- **FR-1660**: The Game options page MUST say how certificates differ for team, first-come, hidden-fleet, armoured, upload-deadline and other-board battles.

### Key Entities

- **Certificate**: one player's record of one finalised battle. Derived entirely from the battle's final standings, its revealed fleet (when revealed), the month in numbers and the player's achievements; it is produced when viewed and does not need to be stored.
- **Certificate number**: a short, stable reference for one player and battle, printed on the certificate and part of its link.
- **Honour**: something shown in the certificate's honours area: a podium medal (gold, silver, bronze), the "VICTORY" stamp, an achievement badge, or "Fleet destroyed together".

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-1601**: Every player in the final standings of every finalised test battle can view their certificate and download it in both formats, and every value on it matches the stored final results.
- **SC-1602**: A player can go from a finalised battle's page to a downloaded certificate in no more than 3 selections and within 10 seconds on a typical phone.
- **SC-1603**: The PDF prints on one A4 page with nothing cut off, and the PNG is at least 3508 by 2480 pixels; both match the on-screen certificate.
- **SC-1604**: Each player sees exactly the medals and badges they earned in that battle, checked for a winner, tied places, a player outside the top three and a player with every badge.
- **SC-1605**: Tests of every certificate view and download find no hidden machine position, no worked station and no square named while the fleet is unrevealed.
- **SC-1606**: An automated accessibility check of the certificate page reports no serious or critical violations, and the view fits a 360-pixel-wide screen with no sideways scrolling.
- **SC-1607**: Producing a certificate adds no meaningful load to the club's free hosting allowance: viewing or downloading one costs no more server work than viewing the battle's final standings.
- **SC-1608**: Scanning the code on a printed certificate opens that certificate's page.

## Assumptions

- Certificates are only for finalised battles: provisional results can change, and a certificate should be a fixed record.
- Anyone who can see a battle's final standings can see its certificates (callsigns, ranks and points are already public there); personal-only items are left out (the worked station of the best contact) rather than hidden behind sign-in.
- The best shot names the machine and time but never the station worked, so it can appear on public certificates; the player's own debrief still shows the full best contact.
- Certificates are produced on the viewer's device from data the site already serves, so they cost the club nothing extra in hosting (Constitution I); the server's only new work is a small, cacheable summary for one player and battle.
- Certificates are not stored; producing one again gives the same facts, with only the "produced on" date changing.
- A4 landscape is the paper size; clubs that use US Letter can still print the PDF scaled to fit.
- The certificate text is in English, like the rest of the site.
- Medals for podium places are new honours shown on certificates (and may be reused elsewhere later); they do not change scoring, ranking or achievements.
- No new organiser settings: certificates are always on and follow the club's existing leaderboard visibility.
