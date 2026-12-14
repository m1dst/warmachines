# Feature Specification: Mode groups

**Feature Branch**: `019-mode-groups`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: Product owner: "Mode groups as a mode rule. Organisers can make a month count a whole group of modes instead of listing exact modes: CW, Phone or Digital, using radio-kit's modeGroup to classify each contact's mode. Groups can be combined with each other and with named modes (e.g. Phone + FT8). The 'other' group (SSTV, unrecognised modes) is not offered. Games whose saved rules list modes or 'all' keep behaving exactly as before." Motivation: today an "SSB only" month refuses FM, AM and digital voice contacts, and an "FT8 and FT4" month refuses JS8, RTTY and PSK31. Players lose shots without meaning to, and organisers must list every mode name.

Builds on: [003 ADIF parsing and chronological imports](../003-adif-parsing-and-chronological-imports/spec.md) (normalised modes, the upload preview), [006 leaderboards, history and game lifecycle](../006-leaderboards-history-and-game-lifecycle/spec.md) (rules shown with a month), [007 organiser operations](../007-organiser-operations-and-data-recovery/spec.md) (admin tools, audit log), [011 adopt radio-kit](../011-adopt-radio-kit/spec.md), [016 battle certificates](../016-battle-certificates/spec.md), and ADR-0014 (configurable modes, changing them in a running month).

## Overview

A month's **modes that count** is today either "any mode" or a list of named modes, such as FT8 and FT4. This feature lets the list also name a **mode group**:

| Choice | Counts | Example months |
|---|---|---|
| **Phone** | Every voice mode: SSB (including USB and LSB), AM, FM and digital voice (D-STAR, DMR, C4FM, FreeDV, M17) | Phone challenge |
| **Digital** | Every recognised data mode and its submodes: FT8, FT4, JS8, RTTY, PSK31, Olivia, MSK144, Q65 and the rest of the ADIF data modes | Digital sprint |
| **CW** | CW, as today | CW month |

Groups and named modes combine freely: "Phone and FT8" counts every voice contact and FT8 contacts too. "Any mode" stays a choice of its own.

Picture modes (SSTV, ATV, fax) and modes the grouping does not recognise belong to no group. They count only in a month with "any mode", or when named in the list.

Months whose saved rules name only modes, or "any mode", work exactly as before.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A phone month counts every phone contact (Priority: P1)

An organiser sets up a phone month with the Phone group. A player uploads a log with SSB, FM and DMR contacts, and some FT8 contacts. The upload preview counts the SSB, FM and DMR contacts as shots, and reports the FT8 contacts under "Mode or band not counted". On the server the same contacts are stored and scored.

**Why this priority**: This is the problem the feature exists for. Without it, a phone month refuses FM and digital voice contacts.

**Independent Test**: Create a month whose modes are the Phone group. Upload a log with contacts in SSB, USB, LSB, AM, FM, `DIGITALVOICE` with each digital voice submode, CW, FT8, SSTV and a made-up mode. Check that the preview and the server agree, contact by contact: the voice contacts count and the rest do not.

**Acceptance Scenarios**:

1. **Given** a month counting the Phone group, **When** a player uploads SSB, USB, LSB, AM, FM and digital voice contacts, **Then** all of them can be shots, subject to the month's other rules (band, locator, allowance).
2. **Given** the same month, **When** a player uploads CW, FT8 or SSTV contacts, **Then** none of them count, and the preview reports them under "Mode or band not counted".
3. **Given** the same contacts, **Then** the upload preview and the server count exactly the same contacts. A contact the preview counts is never refused by the server as `MODE_NOT_ALLOWED`, and the reverse.
4. **Given** the month is rebuilt, replayed or verified, **Then** the results equal those computed at upload.

---

### User Story 2 - Groups combine with named modes (Priority: P1)

An organiser runs a digital month but wants a new mode that the grouping does not recognise yet. They count the Digital group and name the new mode as well. Another organiser counts Phone and CW together for a "no computers" month.

**Why this priority**: Combining is what makes groups safe to use. Without it, a mode the grouping misses could not count in a group month at all.

**Independent Test**: Set modes to Digital plus a named unrecognised mode, then to Phone plus CW, and upload the same mixed log each time. Check that each contact counts under exactly the choices that match it.

**Acceptance Scenarios**:

1. **Given** a month counting Digital and a named mode the grouping does not recognise, **Then** contacts in any data mode and in the named mode count, and others do not.
2. **Given** a month counting Phone and CW, **Then** voice and CW contacts count, and data mode contacts do not.
3. **Given** an organiser tries to combine "any mode" with a group or a named mode, **Then** the admin tool refuses with a clear message and nothing changes.
4. **Given** an organiser names `other` or `picture` as a group, **Then** the admin tool refuses with a message listing the groups it offers. Any other word is read as a mode name, as today.

---

### User Story 3 - Everyone can read which modes count (Priority: P1)

A player opens the month's rules and reads "Phone only", with a short note of what phone covers. The certificate, the rules change history, the game options page and the live spots filter all describe groups in the same plain words.

**Why this priority**: A rule players cannot read is a rule they cannot follow. A wrong or raw description (such as a group's internal name) would cost players shots as surely as the old rule did.

**Independent Test**: For months counting each group, each pair of groups, a group with named modes, a named list and "any mode", check every place a month's modes are written: rules panel, game options page, rules change history, certificate and the live spots filter.

**Acceptance Scenarios**:

1. **Given** a month counting the Phone group, **Then** its rules read "Phone only", and the rules panel says what phone covers (SSB, AM, FM and digital voice).
2. **Given** a month counting Digital and CW, **Then** its rules read "Digital modes and CW only".
3. **Given** a month counting Phone and FT8, **Then** its rules read "Phone and FT8 only".
4. **Given** an organiser changes a running month from "SSB only" to the Phone group, **Then** the rules change history reads "Modes changed from SSB only to phone only".
5. **Given** a finalised month that counted a group, **Then** its certificate names the modes in the same words.
6. **Given** a month counting a group, **Then** the live spots map shows only spots whose mode the month counts.

---

### User Story 4 - An organiser chooses and changes groups (Priority: P2)

An organiser prepares next month with the Phone group, using the same admin options as a named mode list. Halfway through a month that counted only SSB, they widen it to the Phone group. The tool explains that players must upload again for their FM and digital voice contacts to count. The change is recorded in the audit log.

**Why this priority**: Needed to use the feature. It follows the existing admin commands, so it adds little that is new.

**Independent Test**: Prepare a month with groups, change a running month between named modes, groups and "any mode" in both directions, and check the stored contacts, the recomputed results, the audit entries and what the tool tells the organiser.

**Acceptance Scenarios**:

1. **Given** an organiser preparing or replacing a month, or editing the default rules, **When** they give groups and named modes for the modes that count, **Then** the month counts exactly those.
2. **Given** a running month, **When** an organiser changes its modes to or from groups, **Then** the change follows the existing rules for changing modes (ADR-0014): typed confirmation, a new rules snapshot and hash, stored contacts that no longer count are removed, every result is recomputed, and an audit entry records the old and new modes.
3. **Given** a change that widens the modes, **Then** the tool tells the organiser that players must upload again for newly counted contacts to count.
4. **Given** a completed month, **Then** its modes cannot be changed, as today.

---

### Edge Cases

- **CW as a group**: a contact logged as CW with a CW submode is stored as CW, so a CW group would count exactly what the CW mode counts. CW is offered alongside Phone and Digital so the choices read naturally, and it means the CW mode. Both ways of writing it give the same rule and the same description.
- **Digital voice**: D-STAR, DMR, C4FM, FreeDV and M17 are voice, so they belong to Phone, not Digital.
- **Beacon modes**: WSPR and FST4W are data modes, so a contact logged in them counts under Digital. The live spots map already leaves one-way beacon spots out whatever the month's modes.
- **Unrecognised modes**: a new or misspelt mode belongs to no group. It counts only with "any mode" or when named. The rules panel and options page say so, so an organiser who wants a new mode knows to name it.
- **A mode named and also in a group** (for example Digital and FT8): allowed and harmless. The contact counts once, and the description leaves the named mode out ("Digital modes only"), since the group covers it.
- **Every group chosen**: Phone, Digital and CW together still leave out picture and unrecognised modes, so it is not the same as "any mode" and is described as "Phone, digital modes and CW only".
- **The grouping changes later**: a newer radio-kit could move a mode into or out of a group. A month's results must not change because of it (FR-1905).
- **Narrowing during a month**: changing from "any mode" to Phone removes stored contacts in other modes, and the earliest-N allowance can then take later contacts that were left out before, as for any narrowing today (ADR-0014).
- **Phone logs often have no locator**: in a month whose locator rule says contacts without a locator do not count, many phone contacts will not fire shots. The options page points this combination out.
- **Duplicates across modes**: a contact's mode is part of what makes it a duplicate. Groups do not change that: an SSB and an FM contact with the same station at the same time are still two contacts.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-1901**: A month's modes that count MAY name the groups Phone and Digital, and CW (which means the CW mode), alone, together, or with named modes. "Any mode" MUST stay a choice of its own and MUST NOT be combined with groups or named modes.
- **FR-1902**: A contact MUST count under a group when its normalised mode belongs to that group. Phone covers SSB, USB, LSB, AM, FM and digital voice (including D-STAR, DMR, C4FM, FreeDV and M17). Digital covers the ADIF data modes and their submodes, as radio-kit's mode grouping lists them. CW covers CW.
- **FR-1903**: Picture modes (SSTV, ATV, fax) and modes the grouping does not recognise MUST NOT belong to any offered group. No group for them MUST be offered. They count only under "any mode" or when named.
- **FR-1904**: A month whose saved rules name only modes, or "any mode", or have no modes at all (FT8 only, ADR-0014), MUST produce exactly the same results, responses and pages as before this feature.
- **FR-1905**: Which modes belong to each group MUST be fixed for a month once it has been created, so that rebuild, replay and verification give the same results whatever later version of the grouping is installed. A change to the grouping MUST apply only to months created after it.
- **FR-1906**: The same rule MUST decide whether a contact counts in the browser's upload preview, in the server's upload check (`MODE_NOT_ALLOWED`), and in scoring, rebuild, replay and verification.
- **FR-1907**: Organisers MUST be able to choose groups wherever they can choose modes today: preparing or replacing a month, the default rules for new months, and changing a running month's modes. A change to or from groups MUST follow ADR-0014: typed confirmation, a new rules snapshot and hash, removal of stored contacts that no longer count, recomputed results and an audit entry with the old and new modes. When a change widens the modes, the tool MUST tell the organiser that players must upload again.
- **FR-1908**: The admin tools MUST refuse, with a clear message and no change, the words `other` and `picture` (groups that are not offered), "any mode" combined with anything else, and an empty list.
- **FR-1909**: Every place a month's modes are described MUST describe groups in plain words: Phone as "phone" and Digital as "digital modes", combined with named modes in the existing style ("Phone only", "Digital modes and CW only", "Phone and FT8 only"). This covers the rules panel, the game options page's current settings, the rules change history, certificates and the upload preview. A named mode a chosen group already covers MUST be left out of the description. The rules panel MUST also say what each chosen group covers.
- **FR-1910**: The live spots map MUST apply a month's groups when it filters spots by mode.
- **FR-1911**: The game options page MUST list the groups among the choices for modes that count, say what each covers and that unrecognised modes need naming, and explain how groups combine with the other options. That includes the locator rule (phone logs often lack locators), bands, the allowance, fog and the player fog handicap. Its example months MUST use groups where they fit (Phone challenge counts the Phone group rather than SSB only). The help page, README and operations guide MUST describe groups and the admin options, and an ADR MUST record the decision.
- **FR-1912**: Groups change what a rule can say, so the rules version MUST be raised.
- **FR-1913**: All website text for this feature MUST use a normal dash (-) and never an em dash.

### Key Entities

- **Mode group**: a named set of normalised modes (Phone, Digital, CW) that a month can count as a whole. Its members come from radio-kit's mode grouping and are fixed for each month (FR-1905).
- **Modes that count** (existing, part of a month's rules and its rules hash): "any mode", or a list whose entries are named modes or groups.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-1901**: In a month counting the Phone group, 100% of SSB, USB, LSB, AM, FM and digital voice contacts in a test log can be shots, where the same log in an "SSB only" month counts only the SSB, USB and LSB ones.
- **SC-1902**: For a test log covering every mode the grouping knows, plus picture and unrecognised modes, the upload preview and the server agree on every contact for each group, each pair of groups and a group with named modes.
- **SC-1903**: Every existing month, test and fixture gives byte-identical results with no change to its saved rules.
- **SC-1904**: Replaying a month that counted a group gives the same results after the grouping is changed in a later version.
- **SC-1905**: An organiser can set a month to count a group with one admin command, in under a minute.
- **SC-1906**: In a review of every page that describes a month's modes, no description shows a group's internal name, an empty list or a mode twice.

## Assumptions

- The grouping is radio-kit's: `modeGroup` (v0.7.0 and later) and `modeGroupMembers` (v0.10.0, released 2026-12-14 for this feature). War Machines moves its pin from v0.9.0 to v0.10.0; no new package is needed. The kit's "other" group is never offered.
- A contact's group is decided from its stored, normalised mode, which is enough. `MFSK` contacts are already stored under their submode, and a CW submode adds nothing a group needs.
- Groups apply to the modes rule only. Band groups (such as "HF" or "VHF") are out of scope.
- Players cannot choose groups. Like every month rule, they are set by organisers.
- Contacts refused before this feature are not counted again automatically. When a running month's modes are widened, players upload again, as for any widening today (ADR-0014).

## Changes during implementation

Recorded on 2026-12-14; each is noted as "*changed during implementation*" on its task in [tasks.md](tasks.md).

- The rules history in the API now carries `fromModes` and `toModes` (the expanded lists) beside `from` and `to` (what the organiser chose). Without them, the "rules changed" notice compared group names with mode names and could tell players contacts were removed when the month was widened. See [contracts/api-changes.md](contracts/api-changes.md).
- A month's default rules template is expanded again only for a new month. `game replace` keeps the replaced month's saved list, so a replacement month counts exactly what the original did. This applies to the Worker and the admin tool alike.
- The rules panel's `modesText` now takes the month's rules rather than its modes list, so it can read `modeChoice`. The group notes under it use a new `rules-note` style.
- The Worker test for `rulesChanges` with groups sits in `apps/worker/test/logo.test.ts`, with the other rules history tests, rather than `api.test.ts`.
- The admin integration test checks `game verify` on a grouped month; a separate `game load` mixed-file case was not written.
- The welcome and help wording is tested through the shared `describeModes` tests and the end-to-end check, not with direct page tests.
- The end-to-end check (`tests/e2e/mode-groups.spec.ts`) uses a fixed phone and FT8 month. It checks the rules panel on the help page, with the accessibility scan, and the mode groups entry on the options page. Counting an uploaded mixed log is covered by the Worker and web tests.
- For the wording on pages (user story 3), the page code was written before its tests, so those tests were not seen to fail first.
- The quickstart hand checks against `npm run dev` were not run by hand. Each one is covered by an automated test.
