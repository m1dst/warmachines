# Data model: Mode groups

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

No database migration. Everything lives in the month's rules snapshot (`games.rules_json`, covered by `games.rules_hash`) and the `game.defaultRules` setting, both JSON.

## GameRules (packages/shared/src/api.ts)

| Field | Type | Change |
|---|---|---|
| `modes` | `'all' \| string[]` (absent: FT8 only) | Meaning unchanged: the exact normalised modes that count. With groups it holds the chosen groups' members plus the named modes, sorted, up to 200 entries (was 30) |
| `modeChoice` | `string[]`, optional | **New.** What the organiser chose, for wording: group tokens `phone`, `digital` and named modes. Present only when at least one group was chosen |
| `rulesVersion` | semver | New months get 1.7.0 |

### Validation (`validateRules`, packages/game-engine/src/rules.ts)

- `modes` as today, with the list cap raised to 200.
- `modeChoice`, when present:
  - `modes` is a list, not `"all"`;
  - 1 to 32 entries, no repeats;
  - each entry is `phone`, `digital` or a valid normalised mode (`/^[A-Z0-9][A-Z0-9-]{0,19}$/`);
  - at least one entry is a group token;
  - every named entry is in `modes`.
- The members of a group are not checked against the kit, because the kit may have changed since the month was created (FR-1905).

### Example

Organiser input `phone,FT8`:

```json
{
  "modeChoice": ["phone", "FT8"],
  "modes": ["AM", "C4FM", "DIGITALVOICE", "DMR", "DSTAR", "FM", "FREEDV", "FT8", "LSB", "M17", "SSB", "USB", "VOI"]
}
```

Organiser input `digital,FT8`: FT8 is in Digital, so `modeChoice` is `["digital"]` and `modes` is Digital's members.

## Mode group (packages/shared/src/mode-groups.ts, new)

| Token | Words | Members |
|---|---|---|
| `phone` | phone | radio-kit `modeGroupMembers('phone')` |
| `digital` | digital modes | radio-kit `modeGroupMembers('digital')` |

`cw`, `other` and `picture` are never tokens: `cw` given to the admin tools is the mode `CW`, and `other` and `picture` are refused (FR-1903, FR-1908).

Functions (pure, used by the Worker, the admin tool and the web):

- `parseModeChoice(input: string): 'all' | string[]`: reads the admin syntax into a choice list (group tokens and named modes), throwing `ModeChoiceError` on a refusal (see [contracts/admin-cli.md](contracts/admin-cli.md)).
- `expandModeChoice(choice: string[]): { modes: string[]; modeChoice?: string[] }`: drops covered named modes, expands groups, sorts. No group gives `{ modes: named }` in the given order, exactly as today.
- `describeModes(rules)`: as today, reading `modeChoice` first.
- `modesLabel(rules)`: the sentence form ("Any mode", "Phone only").
- `groupCoverage(token)`: the short note of what a group covers, for the rules panel and options page.

## Audit entry `game.set_modes` (existing)

| Field | Change |
|---|---|
| `from`, `to` | The choice: `modeChoice` when present, else `modes` (or `null` / `"all"`) |
| `fromModes`, `toModes` | **New**, only when either side has groups: the expanded lists |

## RulesChange (API, existing)

Unchanged type. For a modes change, `from` and `to` are the choice lists as recorded above, so they may contain `phone` and `digital`.

## State over a month's life

| Moment | `modes` | `modeChoice` |
|---|---|---|
| `settings set game.defaultRules` with groups | Expanded with the installed kit | Stored |
| Month created from the template (Worker or admin) | Expanded again with the installed kit, then frozen | Copied |
| `game prepare --modes` | Expanded with the installed kit | Set or removed |
| `game set-modes` during the month | Re-expanded with the installed kit; stored contacts outside it are deleted | Set or removed |
| `game replace` without `--modes` | Copied from the old game | Copied |
| Finalised | Frozen for good | Frozen |
