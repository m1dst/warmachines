# Contract: API changes (delta to api-v1, after 018)

No new route and no new error code.

## Rules in responses

Wherever a month's rules are returned (`PublicGameRules` in game detail, `/me/games/:id`, history, certificate), they may carry:

- `modeChoice?: string[]`: present only when the month counts at least one group. Entries are `phone`, `digital` and upper-case named modes.
- `modes`: unchanged meaning. With groups it is the expanded list (up to 200 entries).

Clients decide whether a contact counts from `modes` alone, as today. `modeChoice` is for wording only.

## Rules change history

`GameDetail.rulesChanges[]` entries with `rule: "modes"`: `from` and `to` are the organiser's choice, so a list may contain `phone` and `digital` ("Modes changed from SSB only to phone only"). When either side involves a group, the entry also carries `fromModes` and `toModes`: the exact modes before and after, so a page can tell whether the change widened what counts (ask for a new upload) or narrowed it (contacts removed). *Changed during implementation*: the plan first kept these lists in the audit log only, but the rules notice needs them, since group words cannot be compared with mode names.

## Upload check

`POST` imports: `MODE_NOT_ALLOWED` exactly as today, decided by `isModeAllowed(rules, mode)` on the expanded `modes`.

## Change log entry (api-v1.md)

> 2026-12-14 (spec 019): rules may carry `modeChoice` (mode groups `phone` and `digital`); `modes` lists may hold up to 200 modes; a modes entry in `rulesChanges` may contain group tokens and, with a group, `fromModes`/`toModes`. Rules version 1.7.0.
