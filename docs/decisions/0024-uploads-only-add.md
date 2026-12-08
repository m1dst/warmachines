# ADR-0024: Uploads only add: no self-service replace, fixed squares, organiser corrections

- **Status:** Accepted
- **Date:** 2026-12-08
- **Features:** [003](../../specs/003-adif-parsing-and-chronological-imports/spec.md), [011](../../specs/011-adopt-radio-kit/spec.md)

## Context
A security review (2026-12-08) found that a player could map the hidden fleet and keep only the
hits. Results are on the honour system, but the spec also promises that the server never exposes
hidden fleet locations, and these two routes gave a perfect game to anyone willing to probe:

- **Replace uploads.** A "Correct" upload deleted the month's contacts that the file did not
  contain. Upload one made-up contact, read the board, then replace without it: a miss is taken
  back. Tested: 95 squares probed, 14 hits kept, 0 misses on record, all 5 machines destroyed
  with 14 contacts of the 250 allowed.
- **Re-sent contacts.** A contact is identified by station, worked callsign, time, band and mode;
  the locator is not part of it. Re-sending a contact with another square replaced the stored
  square when the new one sorted lower, so one contact could be walked across the board. Tested
  with merge uploads only: 14 hits, 1 miss on record, all 5 machines destroyed with 15 contacts.

## Decision
- **Uploads only add.** The Worker refuses `mode: replace` with `VALIDATION_FAILED`
  (`details.field: "mode"`) before anything is stored, and the upload page no longer offers it.
  Past corrections stay in players' upload history.
- **A valid stored square never changes.** When a contact is sent again, a valid stored locator
  is kept. A missing or invalid one may be filled once with a valid one: that is the contact's
  first shot, not a re-aim. The organiser's `game load` follows the same rule.
- **Organisers correct logs.** `admin qso list <CALL> <YYYY-MM>` shows a member's contacts with
  ids; `admin qso remove <CALL> <YYYY-MM> [--ids ...]` removes all or some of them in a month that
  is not completed, recomputes the month and writes `qso.removed` to the audit log. The member then
  uploads the corrected log.

## Alternatives
- **Keep replace, but keep a removed contact's shot and allowance.** Keeps self-service
  corrections, but a "removed" contact that still counts is confusing, and it does nothing about
  re-sent contacts.
- **Replace only for contacts never shown.** Every upload shows its result at once, so this is the
  same as no replace.
- **Lowest square wins (the old rule).** Deterministic whatever the upload order, which is why it
  existed, but it is exactly the re-aim route.

## Consequences
- A member who uploads the wrong file cannot fix it alone; they ask the organiser. With a small
  club trial this is rare, and the audit log shows every correction.
- If two of a member's logs disagree on a contact's square, the first one uploaded wins instead of
  the lowest. Results stay replayable from stored data (Principle III): the stored square is what
  counts.
- **Known remaining route (not closed here).** The allowance counts a month's *earliest* contacts
  by QSO time. Once a player has filled the whole allowance, a made-up contact dated earlier
  pushes their latest one out, so a player who arranges misses last could keep probing. It needs
  the full allowance (250 by default) first, and the upload deadline rule (`uploadWithinHours`,
  ADR-0022) stops it. Closing it would mean counting the allowance in upload order, a change to
  the game's rules, left for a later decision.
