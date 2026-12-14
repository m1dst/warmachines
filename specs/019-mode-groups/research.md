# Research: Mode groups

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-14

## R1. Where a group is resolved: expand when the rules are written

**Decision**: a group is turned into its member modes when a month's rules are written (month creation, `game prepare`, `game replace` options, `game set-modes`, and `settings set game.defaultRules`). `rules.modes` holds the expanded list of exact normalised modes, as today. A new field, `rules.modeChoice`, keeps what the organiser chose (for example `["phone", "FT8"]`), for wording only.

**Rationale**:
- FR-1905 (membership fixed per month) comes for free: the members are in the month's rules snapshot, so they are covered by the rules hash, and rebuild, replay and verify read them from the snapshot. A later radio-kit version cannot change an existing month.
- Every place that decides whether a contact counts already calls `isModeAllowed(rules, mode)` on `rules.modes`: engine scoring (`packages/game-engine/src/scoring.ts:154`), the Worker upload check (`apps/worker/src/routes/imports.ts:73`), the browser preview (`apps/web/src/features/upload/importer.ts:128`), admin `game load` (`scripts/admin.ts:1538`), the live spots filter (`apps/web/src/lib/live-spots.ts:176`) and the deletion in `game set-modes`. None of them change, so FR-1906 (one rule everywhere) holds by construction, and the engine stays untouched.
- Months without groups have no `modeChoice` and the same `modes` as today, so FR-1904 holds byte for byte.

**Alternatives considered**:
- *Store group tokens in `modes` and call `modeGroup()` when checking.* Every check site changes, and a kit upgrade would silently change replays of old months, against Constitution III and FR-1905.
- *Group tokens in `modes` plus a War Machines table of members per version.* Meets FR-1905, but keeps a second copy of the kit's lists, which the no-duplicates rule (constitution VI for the kit) forbids, and still changes every check site.

## R2. Getting each group's members from radio-kit

**Decision**: radio-kit gains an export of each group's members, `modeGroupMembers(group: ModeGroup): readonly string[]`, in a kit release v0.10.0 (owner step, like every kit release). War Machines pins v0.10.0. The expansion keeps only names that `modeGroup(name)` puts in that group, which also checks that the export and the classifier agree.

**Rationale**: v0.9.0 exports only `modeGroup()`; its lists (`PHONE`, `KNOWN_DIGITAL`) are private. Enumerating members needs the lists, and they belong in the kit.

**Alternatives considered**: a War Machines list of ADIF 3.1 modes and submodes, filtered through `modeGroup()`. It works without a kit release, but it is a second list to keep up to date and would miss names the kit adds. Kept as the fallback if the kit release is refused.

## R3. Which names a group expands to

**Decision**: a group expands to every member name the kit lists for it, as a normalised mode. CW is not a group: `cw` given to the admin tools means the mode `CW`.

**Rationale**: a stored contact's mode is `normalizeMode(MODE, SUBMODE)`, which uses the submode only for `MFSK`. So `DIGITALVOICE/DMR` is stored as `DIGITALVOICE`, and `PSK/PSK31` as `PSK`, both members. Submode names in the lists (USB, DMR, PSK31) are harmless extras that also match loggers that write them as the mode. The only CW member that is not `CW` is `PCW`, which the kit recognises only as a submode and storage never keeps, so a CW group would count exactly what `CW` counts (spec, Edge Cases).

## R4. How the choice is written: `modeChoice`

**Decision**: `modeChoice` is present only when at least one group was chosen. Its entries are the group tokens `phone` and `digital` (lower case) and named modes (upper-case normalised), in the order the organiser gave them, without repeats. When writing it, named modes that a chosen group already covers are dropped (FR-1909). `modes` is then the members of the chosen groups followed by the remaining named modes, sorted, without repeats.

**Rationale**: lower case cannot clash with a normalised mode, which is always upper case. ADIF has no mode called PHONE or DIGITAL, so the admin tools can read the words in any case. A sorted `modes` gives one rules hash for one choice, whatever order it was typed in.

## R5. Rules validation and version

**Decision**: `validateRules` raises the cap on `modes` from 30 to 200 entries (Digital alone has 58 names in radio-kit v0.10.0, Phone 12), and checks `modeChoice`: only with a `modes` list (not `"all"`), at least one group token, every entry a group token or a valid mode, no repeats, every named entry in `modes`. `RULES_VERSION` goes from 1.6.0 to 1.7.0. `ENGINE_VERSION` is unchanged, because scoring does not change.

**Rationale**: Constitution IV asks for a rules version bump when what rules can say changes. Old snapshots still validate, since they meet the old, stricter limits.

## R6. Default rules and month creation

**Decision**: `game.defaultRules` may hold a `modeChoice`. `settings set` expands it and stores both fields. When the Worker (`buildGameCreation`) or the admin tool (`buildGameCreationSql`) creates a month from the template, it expands `modeChoice` again with the installed kit, so a new month gets the current membership, which is then frozen in that month. `game replace` copies the old game's rules, including its expanded `modes`, unless `--modes` is given.

**Rationale**: membership is fixed when a month is created (FR-1905), not when the template was saved, so an upgraded kit reaches the next month. A replacement continues the same month, so it keeps that month's membership.

## R7. Wording

**Decision**: `describeModes(rules)` reads `modeChoice` when present, else `modes`, and writes `phone` and `digital modes` for the group tokens, joined in the existing style ("phone and FT8", "digital modes and CW"). A new `modesLabel(rules)` gives the sentence form used where a description starts a line ("Any mode", "Phone only", "FT8 and FT4 only"). Places that currently join `modes` themselves (certificate `layout.ts:142`, battle report `moments.ts:503`) switch to `modesLabel` only when `modeChoice` is present, so other months read exactly as today. The full wording per page is in [contracts/ui-wording.md](contracts/ui-wording.md).

## R8. Rule change history and audit

**Decision**: a `game.set_modes` audit entry records `from` and `to` as the choice (`modeChoice` when present, else `modes`), and adds `fromModes` and `toModes` with the expanded lists when either side has groups. `RulesChange.from` and `.to` keep their type (`'all' | string[] | null`), and their lists may now contain group tokens. The rules panel's "Modes changed from ... to ..." line uses `describeModes` on them, so it reads "from SSB only to phone only".

**Rationale**: the history must read as the organiser chose, not as dozens of mode names. The expanded lists stay in the audit log for checking.

## R9. Widening and narrowing during a month

**Decision**: `game set-modes` keeps its ADR-0014 behaviour, which already works on expanded `modes` (delete stored contacts whose mode is no longer in `modes`, recompute everything). The "upload again" line is printed whenever the new `modes` contains a mode the old one did not (today it is printed only for `all` or a first list), which covers widening into or out of groups.

## R10. Live spots

**Decision**: no code change. The filter passes `rules.modes` to `isModeAllowed`, and the expanded list contains the names PSK Reporter uses (FT8, FT4, JS8, CW, RTTY, PSK31). One-way beacon modes stay excluded by `isOneWayMode`, whatever the month counts.

## R11. Documentation

**Decision**: ADR-0029 (mode groups, expand when written), README "Optional rules", Help, Options page, OPERATIONS (admin syntax), api-v1 change log, ARCHITECTURE (rules snapshot), TRACEABILITY (FR-19xx). No constitution amendment: `modes` is already the field Principle IV lets organisers change.
