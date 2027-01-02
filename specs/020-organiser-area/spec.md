# Feature Specification: Organiser area on the website (stage 1)

**Feature Branch**: `020-organiser-area`

**Created**: 2027-01-01

**Status**: Built, not released. Waiting for the walk-through and timings in task T066

**Input**: Product owner: "What admin features could we add to the website similar to Worked All?" Offered an organiser role, a dashboard, accounts and recovery codes as a first stage, with the hidden fleet and high-impact jobs kept on the command line, the owner said yes to writing this spec (2027-01-01).

Builds on: [004 player identity, credentials and sessions](../004-player-identity-credentials-and-sessions/spec.md) (sign-in, recovery, claiming), [007 organiser operations](../007-organiser-operations-and-data-recovery/spec.md) (what each account command does, the audit log), [017 fog of war](../017-fog-of-war/spec.md) and [018 fog handicap](../018-player-fog-handicap/spec.md) (what must stay hidden). The design is adapted from Worked All's organiser pages (its specs 024 and 038).

**Supersedes**: FR-702 (no administrative web interface or endpoint) and the matching part of [ADR-0004](../../docs/decisions/0004-authentication-and-recovery.md). A new ADR MUST record this (FR-2031).

## Overview

Today every organiser job needs the command line and the club's hosting account, so in practice one person does them all. This feature lets a club give named members the **organiser role**. Organisers sign in with their usual callsign and access key and get an extra area on the website, where they can see what needs attention, look after accounts and issue recovery codes.

The command line stays. It makes the first organiser, can always put things right, and keeps the jobs that are too powerful or too revealing for the site.

| Job | Organiser area | Command line |
|---|---|---|
| Make the first organiser; remove the last one | No | Yes |
| Add and remove other organisers | Yes | Yes |
| List, search and view accounts | Yes | Yes |
| Suspend, restore and delete accounts; sign a player out | Yes | Yes |
| Set and remove fog handicaps | Yes | Yes |
| Issue recovery codes | Yes | Yes |
| See the hidden fleet, or results hidden by fog | **Never** | Yes |
| Replace, rebuild, load, verify or finalise a game; remove contacts; backups and restores | No | Yes |
| Game setup, club settings, allowlist, aliases | Later stage | Yes |

### Three things that shape this feature

- **Organisers also play.** The area must never give an organiser an advantage in the game. They see accounts and activity, never where machines are or what a hidden shot hit.
- **An organiser's access key becomes much more powerful.** Someone who gets hold of an organiser's open browser or key must not be able to take over the club's site quietly.
- **The site stores no contact details and sends no email.** Organisers hand recovery codes over themselves, and learn about each other's actions from the organiser area.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - The club makes its first organiser, who adds others (Priority: P1)

The person who runs the installation makes a registered member an organiser with one command. The next time that member opens the site they see an Organiser link. They add a second committee member by callsign, with a reason, re-entering their own access key. Later they remove someone who has left the committee.

**Why this priority**: nothing else in the area can be reached without the role, and its safety rests on who holds it.

**Independent Test**: on an installation with no organisers, check that no one can reach the area. Add one from the command line, then add and remove a second on the site. Check that access starts and stops on the next request, and that each change is audited.

**Acceptance Scenarios**:

1. **Given** an installation with no organisers, **When** anyone opens an organiser address, **Then** they get the same "not found" as any unknown address, and nothing else on the site has changed.
2. **Given** a registered, active member, **When** the operator grants the role from the command line, **Then** the member sees the Organiser link the next time they load the site, without signing in again.
3. **Given** an organiser, **When** they add another registered, active member, giving a reason and their own access key, **Then** that member is an organiser and the change is audited.
4. **Given** an unregistered, suspended or deleted callsign, or a member who has no access key yet, **When** an organiser tries to add it, **Then** the site refuses, says why and changes nothing.
5. **Given** two organisers, **When** one removes the other with a reason, **Then** the removed person's very next organiser request is refused, and they stay signed in as an ordinary player.
6. **Given** only one active organiser, **When** they try to remove their own role on the site, **Then** it is refused; the command line can still do it.

---

### User Story 2 - An organiser finds and checks an account (Priority: P1)

A member asks "am I registered?" The organiser opens Accounts, types part of the callsign and sees the account with its status, when it was created, when it was last seen, and whether it has an access key yet. Opening it shows aliases, uploads, signed-in devices, any fog handicap and the history of organiser actions.

**Why this priority**: every action starts from finding the right account and seeing what it holds.

**Independent Test**: with active, suspended and deleted accounts, and some loaded accounts with no key, compare the list and one account's page with what the command line shows for the same accounts.

**Acceptance Scenarios**:

1. **Given** accounts in every status, **When** an organiser opens Accounts, **Then** they see each account's callsign, status, created date, last seen date, number of contacts counted, and labels for "organiser", "no access key yet", "deletion requested" and any fog handicap.
2. **Given** the list, **When** the organiser types part of a callsign or chooses a status or label, **Then** only matching accounts are shown, and an approved alias finds its account.
3. **Given** an account with no key, **When** the organiser opens it, **Then** the page says that the next person to register the callsign gets the account, and offers a recovery code as the safer way.
4. **Given** any account page, **Then** it shows no access key, recovery code, session token or stored form of any of them, no contact's square or locator, and no results from a month that is not finalised.

---

### User Story 3 - An organiser issues a recovery code (Priority: P1)

A member has lost their key, or has never had one. The organiser opens the account, chooses Issue recovery code, gives a reason and re-enters their own access key. The code appears once, with its expiry and how to pass it on. The member redeems it and gets a new key.

**Why this priority**: this is the most common reason members need an organiser, and today it waits for one person at a command line.

**Independent Test**: issue a code for an account with a key and for a loaded account without one. Redeem each, and check that the result is the same as for a code issued by the command line.

**Acceptance Scenarios**:

1. **Given** an active account that is not an organiser, **When** an organiser issues a code, **Then** the code is shown once, lasts 72 hours, replaces earlier unused codes and signs the member out everywhere, exactly as the command line does.
2. **Given** a loaded account with no key, **When** a code is issued, **Then** the callsign can no longer be claimed by registering.
3. **Given** a code has been shown, **When** the organiser leaves or reloads the page, **Then** it cannot be shown again; they can only issue a new one.
4. **Given** a suspended or deleted account, **When** an organiser asks for a code, **Then** it is refused with the reason; a suspended account must be restored first.
5. **Given** their own account or another organiser's, **When** an organiser asks for a code, **Then** it is refused and the page says that the command line can do it.

---

### User Story 4 - An organiser suspends, restores or signs out an account (Priority: P1)

The wrong person claims a loaded callsign. The organiser suspends the account straight away with a reason. Once the real member is in touch, the organiser restores the account and issues a recovery code. In a smaller case, a member left themselves signed in on a shared computer, and the organiser signs them out everywhere.

**Why this priority**: since claiming was added (ADR-0032), acting quickly on a wrong claim matters, and the person at the command line may not be available.

**Independent Test**: suspend, restore and sign out accounts on the site. Check sessions, sign-in, the leaderboard and the audit log against the same commands on the command line.

**Acceptance Scenarios**:

1. **Given** an active account that is not an organiser, **When** it is suspended with a reason, **Then** every session ends at once, the player cannot sign in, and they disappear from the live leaderboard as they do today.
2. **Given** a suspended account, **When** it is restored with a reason, **Then** the player can sign in again with their existing key, and no old session comes back.
3. **Given** a signed-in player, **When** an organiser signs them out everywhere with a reason, **Then** every session ends and their key still works.
4. **Given** an account already in the requested state, **When** an organiser repeats the action, **Then** the site says so, changes nothing and records nothing.

---

### User Story 5 - The dashboard shows what needs attention (Priority: P2)

An organiser opens the area and sees at a glance that one member has asked to be deleted, eight loaded members have no key yet, and one callsign was claimed yesterday. They also see how the current month is going and what other organisers have done recently.

**Why this priority**: it turns the area from a tool into a routine, but every action works without it.

**Independent Test**: create each kind of item, check it is listed and links to the right account, then deal with it and check it goes.

**Acceptance Scenarios**:

1. **Given** deletion requests, accounts with no key, and callsigns claimed in the last 14 days, **When** an organiser opens the dashboard, **Then** each group is shown with its count and links to the accounts.
2. **Given** nothing is waiting, **Then** the dashboard says so in words.
3. **Given** a current month, **Then** the dashboard shows its dates, status, options, number of players and number of contacts, and nothing that is not already public about its machines or hidden results.
4. **Given** recent organiser actions from the site or the command line, **Then** the dashboard lists the newest 20 with who did it, what, to which account, when and why.

---

### User Story 6 - An organiser deletes an account (Priority: P2)

A member has asked for their account to be deleted. The organiser opens it from the dashboard, and the site explains what will go, what stays, and that the callsign becomes free to register again. The organiser types the callsign, gives a reason and confirms.

**Why this priority**: deletion requests are a privacy duty and should not wait for one person, but they are rare and can't be undone.

**Independent Test**: delete one of two identical accounts on the site and the other from the command line, each with contacts in a finalised and an unfinished month. Compare everything that is left.

**Acceptance Scenarios**:

1. **Given** an account that is not an organiser, **When** an organiser chooses Delete, **Then** the site lists what will be removed (sign-in, aliases, uploads, contacts and results in unfinished months), what stays (final standings, shown as "Deleted player"), and that it can't be undone on the site.
2. **Given** no deletion request from the member, **Then** the confirmation says so clearly before the organiser can go on.
3. **Given** the typed callsign does not match or there is no reason, **Then** the account cannot be deleted.
4. **Given** a confirmed deletion, **Then** the result is exactly that of the command line, and neither the audit log entry nor the dashboard's list of actions contains the deleted callsign.

---

### User Story 7 - An organiser sets a fog handicap (Priority: P3)

An organiser opens a strong player's account, sets a thick fog handicap with a reason, and later removes it.

**Why this priority**: it already works from the command line and is used rarely.

**Independent Test**: set, change and remove a handicap on the site, and check the player's board, the leaderboard and the audit log as in spec 018.

**Acceptance Scenarios**:

1. **Given** an account that is not their own, **When** an organiser sets, changes or removes a handicap with a reason, **Then** it takes effect and is shown openly exactly as in spec 018.
2. **Given** their own account, **When** an organiser tries to change their handicap, **Then** it is refused: another organiser or the command line must do it.
3. **Given** removing a thick fog handicap during a month will reveal that player's results to everyone, **When** an organiser removes it, **Then** the site says so before they confirm.

---

### Edge Cases

- **Two organisers act at once**: the first change wins. The second is told the account's current state and nothing else changes.
- **The page is out of date**: every action checks the account as it is when the request arrives, not as it was when the page loaded.
- **Two organisers remove each other at the same moment**: at least one organiser always remains.
- **An organiser is suspended or deleted from the command line**: they lose access at once. Deleting also removes the role. A suspended organiser does not count as an active organiser when protecting the last one.
- **An organiser asks for their own account to be deleted**: the request is listed as usual, with a note that their role must be removed first.
- **An organiser under a thick fog handicap, or in a thick-fog month**: the area shows them no more about their own or anyone else's results than the rest of the site does.
- **A locator, square or result inside a reason**: reasons are free text written by organisers and shown to organisers only. The form asks them not to include personal details.
- **A deletion reason that contains the callsign**: it is refused, because the deleted callsign must not stay in the audit log.
- **The installation uses a daily allowance**: if the club's free hosting allowance runs out, organiser actions fail with the site's usual message and nothing is half done.
- **Restoring a backup**: the organiser list comes back as it was at the time of the backup.
- **A club that wants no organiser area**: it grants the role to no one, and nothing changes.

## Requirements *(mandatory)*

### Functional Requirements

**The organiser role**

- **FR-2001**: A registered, active player with an access key MAY hold the organiser role. With no organisers, every page and response MUST be as before.
- **FR-2002**: The command line MUST be able to grant, remove and list organisers. It MUST be the only way to make the first organiser and the only way to remove the last active one.
- **FR-2003**: Organisers MUST be able to list, add and remove other organisers on the site, and give up their own role. The site MUST refuse any change that would leave no active organiser, even when changes arrive at the same moment.
- **FR-2004**: The role MUST be checked afresh on every organiser request, so that removing it or suspending the player takes effect on the next request.
- **FR-2005**: To anyone who is not an active organiser, signed in or not, every organiser address and action MUST answer exactly as an unknown address does.
- **FR-2006**: The Organiser link MUST be shown only to organisers, and the public site MUST NOT reveal who the organisers are.

**Protecting the role**

- **FR-2007**: Adding an organiser, issuing a recovery code and deleting an account MUST each require the organiser to re-enter their own access key at the time. Wrong keys MUST count towards the existing sign-in limits. The form MUST NOT fill the key in from the browser's remembered key.
- **FR-2008**: On the site an organiser MUST NOT suspend, restore, delete, sign out, change the handicap of, or issue a recovery code for their own account; their own profile keeps its existing options.
- **FR-2009**: On the site an organiser MUST NOT suspend, delete, sign out or issue a recovery code for another organiser. The role must be removed first, and the page MUST say so. Viewing another organiser's account, restoring it after a suspension and changing its handicap are allowed.
- **FR-2010**: Changing an access key MUST require the current key, as FR-417 already says. Until PR #37 (2027-01-02) the site did not ask for it, so a stolen session could take an account over. That fix MUST be live before the first organiser is granted.
- **FR-2011**: Every organiser change MUST pass the same-site request check used elsewhere and a limit on changes per organiser per hour.

**Accounts**

- **FR-2012**: Organisers MUST be able to list all accounts in pages, search by part of a callsign or approved alias, and filter by status, organiser, no access key, deletion requested and handicap.
- **FR-2013**: An account page MUST show: status; created and last seen dates; whether it has an access key and since when; unused recovery codes' expiry; number of signed-in devices; aliases; handicap; deletion request; uploads (date, and contacts received, accepted, duplicate and rejected); results of finalised months only; and the organiser actions on the account that are still in the audit log.
- **FR-2014**: An account that has never had a credential MUST be labelled as having no access key yet, with the explanation in User Story 2, scenario 3.
- **FR-2015**: Suspend, restore, sign out everywhere, handicap, recovery code and delete MUST have exactly the same effect on stored data as the matching command, and both MUST follow one shared set of rules.
- **FR-2016**: Every action MUST be all or nothing, and MUST be refused with a clear reason if the account is no longer in the state the action needs.
- **FR-2017**: Deleting an account MUST need its callsign typed in, MUST state the consequences in User Story 6, scenarios 1 and 2, and MUST NOT leave the deleted callsign in any new audit entry.
- **FR-2018**: A recovery code MUST be shown once, to the organiser who issued it, and MUST NOT be stored in readable form, logged, kept by the browser or shown again.

**Dashboard**

- **FR-2019**: The dashboard MUST list deletion requests, accounts with no access key yet, and callsigns claimed in the last 14 days (ADR-0032), each with a count and links.
- **FR-2020**: The dashboard MUST show the current month as in User Story 5, scenario 3, and the newest 20 organiser actions, whether made on the site or the command line.

**What stays hidden**

- **FR-2021**: No organiser page or response MUST contain, or let an organiser work out, the position of any machine that the site does not already show them as a player, a fleet seed, or any result that is hidden by fog, a handicap or an unfinished month.
- **FR-2022**: No organiser page or response MUST contain a member's individual contacts, squares or locators, an access key, a session token, or the stored form of a key, code or token.
- **FR-2023**: Jobs marked "No" for the organiser area in the Overview table MUST have no address on the site.

**Records and privacy**

- **FR-2024**: Every organiser change MUST need a reason of 1 to 300 characters and MUST write exactly one audit entry, together with the change, naming the organiser, the action, the account (subject to FR-2017), the time and the reason.
- **FR-2025**: Viewing accounts MUST NOT be audited, and existing audit retention (180 days, ADR-0031) MUST apply to organiser entries.
- **FR-2026**: The role MUST be included in the player's own data export, in backups and in restores, and MUST be removed when the account is deleted.
- **FR-2027**: The privacy page MUST say what organisers can see and do, in plain words, and that their actions are recorded.

**Look, access and documentation**

- **FR-2028**: The area MUST use the site's gunmetal and camo theme and existing components, work on a phone, be fully usable by keyboard, meet the site's accessibility checks, and never rely on colour alone. Dangerous actions MUST look different from safe ones and say so in text.
- **FR-2029**: All website text for this feature MUST use a normal dash (-) and never an em dash.
- **FR-2030**: The operations guide MUST explain how to make the first organiser, what each page does, what stays on the command line, and what to do if an organiser's key is lost or stolen.
- **FR-2031**: A new ADR MUST record this decision and mark the superseded part of ADR-0004, and spec 007 (FR-702) and the architecture document MUST point to it.

### Key Entities

- **Organiser role**: belongs to one player. Holds when it was granted and by whom (an organiser or the command line). Goes when it is removed or the account is deleted.
- **Organiser action**: an entry in the existing audit log: who, what, which account, when and why. The dashboard and account pages read it; there is no second record.
- **Attention item**: something the dashboard lists (a deletion request, an account with no key yet, a recent claim). Worked out from existing records each time, never stored.
- **Account with no access key yet**: an active player who has never had a credential, normally created by an organiser's bulk load. Claimable by registering (ADR-0032).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-2001**: An organiser can find an account and issue a recovery code in under one minute, on a phone, without the command line.
- **SC-2002**: An organiser can suspend a wrongly claimed account within 30 seconds of opening the dashboard.
- **SC-2003**: For each account action, the stored data after doing it on the site is identical to doing it from the command line, apart from who is recorded as having done it.
- **SC-2004**: Automated tests that collect every organiser response during normal, fog, thick-fog, hidden-fleet, team and shared-hit months, and with handicapped players, find no hidden machine position, seed or withheld result.
- **SC-2005**: Every organiser address and action, requested by a visitor, a player, a suspended organiser and a former organiser, answers the same as an unknown address.
- **SC-2006**: With only an organiser's open session and not their access key, no one can add an organiser, issue a recovery code, delete an account or change that organiser's key.
- **SC-2007**: No sequence of actions on the site, including at the same moment, leaves the club with no active organiser.
- **SC-2008**: For a club of 250 accounts, every organiser page appears within 2 seconds, and a month of normal organiser use takes less than 1% of any daily free hosting allowance on any day, not counting account deletions, whose cost depends on how many contacts are removed and is the same from the command line.
- **SC-2009**: All existing tests pass unchanged on an installation with no organisers, except those for changing an access key (FR-2010).

## Assumptions

- There is one organiser role with no levels. A club should give it to a few trusted people.
- Organisers are ordinary players who also play, so they are protected from seeing anything that would help them, even though the person at the command line can see it.
- Organisers can delete an account without a request from the member, as the command line can (FR-711). The site warns them, and it is audited.
- Organisers pass recovery codes on themselves, in person or by a channel they trust. The site has no email.
- Deleting frees the callsign, unlike Worked All, where it stays reserved. This is existing behaviour (spec 004, C-14) and is not changed here.
- The organiser pages have one language, English, like the rest of the site.

## Out of scope

- Later stages: game setup, club settings, the allowlist, aliases, an activity report, members' requests for aliases.
- Email, newsletters and alerts, which would mean storing contact details.
- Everything the Overview table keeps on the command line.
- Changing what any existing account command does, or who may claim a loaded account (ADR-0032).
- Moving Worked All's organiser code into radio-kit. It is adapted here first.
