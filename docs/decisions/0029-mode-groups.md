# ADR-0029: Mode groups, expanded when the rules are written

- **Status:** Accepted
- **Date:** 2026-12-14
- **Features:** [019](../../specs/019-mode-groups/spec.md), and ADR-0014 (configurable modes)

## Context
A month's modes that count are "all" or a list of named modes (ADR-0014). A phone month written as
"SSB only" refuses FM, AM and digital voice contacts, and a digital month written as "FT8 and FT4"
refuses JS8, RTTY and PSK31. Players lose shots without meaning to, and organisers must know every
mode name. radio-kit already sorts a mode into CW, phone, digital or other (`modeGroup`, v0.7.0).
Constitution III and IV require that a month's results depend only on its stored contacts, rules
and fleet, and never change after a later code or dependency upgrade.

## Decision
- **Groups.** A month may count the groups `phone` and `digital`, alone, together or with named
  modes. CW stays a mode (a CW group would count exactly the contacts the CW mode counts, because a
  CW submode is not kept in the stored mode). The kit's "other" group is never offered, and the
  words `other` and `picture` are refused.
- **Expand when written.** When rules are written (month creation from the default rules,
  `game prepare --modes`, `game set-modes`, `settings set game.defaultRules`), each group is
  expanded with radio-kit's `modeGroupMembers` (v0.10.0) into `rules.modes`, which keeps its
  meaning: the exact modes that count. The new field `rules.modeChoice` keeps the organiser's choice
  (for example `["phone", "FT8"]`), for wording only. A named mode a chosen group covers is dropped
  from the choice. A replacement game keeps the members of the month it continues.
- **Nothing that checks a contact changes.** Engine scoring, the Worker upload check, the browser
  preview, `game load`, the `set-modes` deletion and the live spots filter all keep calling
  `isModeAllowed` on `rules.modes`.
- **Wording.** `describeModes` reads `modeChoice` first ("phone and FT8"); `modesLabel` gives the
  line form ("Phone and FT8 only"). Months without groups read exactly as before.
- **History.** A `game.set_modes` audit entry records the choice as `from`/`to`, and the expanded
  lists as `fromModes`/`toModes` when either side has groups. The API passes both on, so the rules
  notice can tell a widening change from a narrowing one.
- `RULES_VERSION` 1.7.0 (`modeChoice`, and `modes` lists of up to 200 entries, was 30).
  `ENGINE_VERSION` unchanged: scoring is unchanged.

## Alternatives
- **Group tokens in `modes`, resolved with `modeGroup` when checking.** Every check site changes,
  and a kit upgrade that moved a mode between groups would silently change replays of old months.
- **Group tokens in `modes` plus a War Machines table of members per version.** Deterministic, but a
  second copy of the kit's lists, which the no-duplicates rule forbids, and every check site still
  changes.
- **A War Machines list of ADIF modes filtered through `modeGroup`.** Works without a kit release,
  but is a list to keep up to date beside the kit's. Chosen instead: a small kit release exporting
  each group's members.

## Consequences
- Each month's group members are frozen in its rules snapshot and covered by its rules hash. A
  later kit version reaches only months created after it.
- Rules for a digital month are about 1 KB longer (58 modes in radio-kit v0.10.0).
- Widening a running month into a group needs players to upload again, as for any widening
  (ADR-0014); the admin tool says so whenever the new list counts a mode the old one did not.
- A mode the kit does not recognise (a new or misspelt mode) belongs to no group: organisers name it
  alongside the group to count it.
