# UI contract: Battle certificates

What the player sees, where, and what each part says. The look is fixed in [research.md R11](../research.md#r11-look-and-feel).

## Certificate page: `/certificates/:gameId/:callsign`

Page heading (h1): "Certificate: G4ABC, December 2026". Below it, in order:

1. **Actions bar**: "Download PDF", "Download PNG", "Print", and "Copy link". While a download is being made, its button reads "Making PDF…", is disabled and has `aria-busy="true"`; the other button stays usable. On failure a message in a polite live region says "Could not make the PDF in this browser. Try again, or download the PNG." (FR-1634).
2. **Verification note** (role `note`): "Verified: this certificate matches the final standings of December 2026 on this site." with the certificate number.
3. **The certificate**: the inline SVG (`role="img"`, `aria-labelledby` the heading and `aria-describedby` the details list), at most 1100 px wide, scaling down to the page width with no sideways scrolling at 360 px (FR-1642).
4. **Certificate details** (h2), a definition list with every fact the certificate shows, as text: callsign, battle, dates, board, placing, points, accuracy, machines destroyed, contacts used, medal, badges (each named), honours, machines destroyed with dates, best shot, club average, playing options, finalised date, fleet check, certificate number, link.

States:

| State | Shown |
|---|---|
| Loading | "Loading certificate…" |
| Battle not final (`403`) | "Certificates are issued once the results are final." with a link to the battle |
| Not found (`404`) | "There is no certificate for G4ABC in December 2026." with a link to the final standings |
| Members only, signed out (`401`) | the existing sign-in prompt |
| `details` is null | the certificate without the battle log and board panels, and the line "Battle details are no longer kept for this month; the numbers and honours are from the final standings." |

## The certificate (A4 landscape)

| Area | Content | Notes |
|---|---|---|
| Header | War Machines emblem on both sides, club name, "WAR MACHINES", "CERTIFICATE OF SERVICE" | The club logo is in the footer (below) |
| Citation | "This certifies that" / **G4ABC** / "served in the battle of December 2026 (1 to 31 Dec 2026 UTC) on the Central Europe board and placed 3rd of 24 operators" | Ended-early or replacement line under it (FR-1618) |
| Stat strip | Points (with "club average 14.2"), Accuracy ("38 hits from 112 shots, 34%"), Machines destroyed ("4 of 6"), Contacts used ("87 of 250") | Contacts: `qsosToFinalScore` when set, else `consumedQsos` |
| Honours | Medal (name and place in text: "Bronze: 3rd place"), "VICTORY" stamp (rank 1), achievement insignia each with its name, "Fleet destroyed together, 14 Dec 2026" | Nothing earned: "Served with distinction in December 2026" |
| Battle log | Machines destroyed (name, date), best shot ("Destroyed the Command vehicle, 3 Dec 2026 14:32 UTC" or "First hit, …" or "No hits this battle"), playing options (names as on the Game options page) | Hidden when `details` is null |
| Board | Mini board: miss `•`, hit `✕`, destroyed filled square with `✕`, blocked hatched, unfound machines dashed outline; caption with first and last squares; legend with symbols | Only when `details.board` |
| Verification | Certificate number, "Results final: 4 Jan 2027", fleet check ("Fleet verified against the commitment published 1 Dec 2026" / "Fleet not revealed by the organiser" / "Could not verify: reason"), QR code, link text | QR at least 25 mm square, quiet zone 4 modules |
| Footer | The club logo as a seal on a light plate (when the club has one), then "Issued by [club name]" over an engraved rule; "Produced on 10 Dec 2026 UTC" | The light plate keeps colour logos readable on the dark footer |

## Entry points

| Where | Shown to | Link |
|---|---|---|
| Battle history page, finalised, signed-in player is ranked | that player | Button "View my certificate" beside the debrief |
| Battle history page, final standings table | anyone who can see it | "Certificate" link in each ranked row (not for "Deleted player") |
| Battle history page, not final | anyone | Line: "Certificates are issued once the results are final." |
| Player board page (`/history/:id/:callsign`) | anyone who can see it | "View certificate" |
| Profile, new section "My certificates" (h2) | the player | One row per finalised battle: name, placing, points, medal name, "View" and "PDF" / "PNG" links |
| Profile, no finalised battles | the player | "Your certificates appear here once a battle you played is final." |

## Game options page

New subsection "Certificates" in "When the month ends" (FR-1660): what a certificate shows, and how it differs for team and first-come months (fleet destroyed together, credited machines), hidden-fleet and unrevealed months (no board picture, no squares), armoured months (machines count when fully destroyed), upload-deadline months (contacts used counts only contacts in time), and other boards (squares and board name from that board).
