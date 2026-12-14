# Contract: admin tools

Applies to every option that takes modes today: `game prepare --modes`, `game replace --modes`, `game set-modes <ID> <modes>`, and `modes` inside `settings set game.defaultRules`.

## Syntax

`<modes>` is `all`, or a comma-separated list whose entries are:

- `phone` or `digital`, in any case: a group;
- `cw`, in any case: the mode CW (the same as writing `CW`);
- `other` or `picture`, in any case: refused (see below);
- any other entry: a mode, upper-cased and checked as today.

Examples: `phone`, `digital,CW`, `phone,FT8`, `Phone,cw`, `FT8,FT4` (no group: exactly as today).

In `game.defaultRules` JSON, groups go in `modeChoice`: `{"modeChoice": ["phone", "FT8"], ...}`. `settings set` fills in `modes` itself; a `modes` value given alongside `modeChoice` is replaced.

## Refusals (exit 2, nothing changes)

| Input | Code | Message |
|---|---|---|
| `all` with anything else, e.g. `all,phone` | `INVALID_MODES` | `"all" cannot be combined with groups or modes; use "all" on its own.` |
| `other` or `picture`, in any case | `INVALID_MODES` | `Unknown group "other"; the groups are phone and digital (CW is a mode). Name other modes one by one, e.g. SSTV.` (with the word given) |
| Empty list | `INVALID_MODES` | As today |
| A malformed mode | `INVALID_MODES` | As today |

Only `other` and `picture` are reserved: they are the obvious names for groups that are not offered, and read as modes they would count nothing. Any other word is a mode name, as today, so `SSTV` and similar are valid named modes.

## Output

`game prepare` / `game set-modes` describe the rule with `describeModes`:

```text
✔ Game 2027-02 prepared on UK & Europe: phone and FT8, all bands, fleet 5/4/3/3/2. Rules hash …
```

`game set-modes` warning before the typed confirmation (existing text, with group wording):

```text
This changes 2027-01 from counting SSB to counting phone.
The rules hash changes (…); the fleet and its commitment do not.
All results for 2027-01 are recomputed from stored QSOs; scores can go up or down. Contacts in newly counted modes only appear after players upload their logs again.
```

After a change whose new `modes` contains a mode the old one did not:

```text
  Ask players to upload their logs again so contacts in the newly counted modes are added.
```

## Audit

`game.set_modes`: `from` and `to` hold the choice, plus `fromModes` / `toModes` with the expanded lists when either side has groups ([data-model.md](../data-model.md#audit-entry-gameset_modes-existing)).
