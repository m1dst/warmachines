# Contract: `game replace` (organiser CLI)

```text
npm run admin -- [--env local|remote] game replace <GAME_ID>
    [--region ID] [--fleet PRESET] [--hit-mode individual|shared|team] [--armour N]
    [--hide-fleet] [--upload-within HOURS] [--modes LIST] [--bands LIST]
    [--note TEXT] [--dry-run] [--confirm <GAME_ID>] [--json]
```

`<GAME_ID>` must name the game that is active now (`2026-12`, or `2026-12b` to replace a replacement). Naming it guards against replacing the wrong game.

## Behaviour

1. Loads the game; refuses unless it is not finalised and `starts_at <= now < ends_at`.
2. Rules = the game's rules, changed only by the flags given (same parsing and `validateRules` as `game prepare`; armour above 1 with `--hit-mode shared` is refused with the existing message). Engine and rules versions are re-stamped.
3. Draws a new seed and fleet; refuses with `FLEET_PLACEMENT_IMPOSSIBLE` if it cannot be placed.
4. Prints the plan: old game, players and contacts, the moment it ends, that it will accept no more uploads, the new id and name, its window and submission close, its rules summary, rules hash and fleet commitment. Warns when less than 24 hours of the month remain.
5. `--dry-run`: stops here, exit 0, nothing written.
6. Typed confirmation of `<GAME_ID>` (or `--confirm <GAME_ID>`).
7. Writes one guarded batch (research R3). If the guard fails, prints `GAME_CHANGED: contacts arrived while preparing; run the command again` and exits 1 with nothing changed.
8. Prints the old game's top 10 and the new game's id, name and commitment.

## Exit codes and errors

| Code | Exit | When |
|---|---|---|
| `GAME_NOT_FOUND` | 3 | No such game |
| `GAME_NOT_ACTIVE` | 3 | Not started, already ended or completed |
| `TOO_MANY_REPLACEMENTS` | 3 | The month already has game 9 |
| `INVALID_RULES` | 2 | A flag value is invalid or the combination is not allowed |
| `FLEET_PLACEMENT_IMPOSSIBLE` | 3 | The fleet does not fit the board |
| `GAME_CHANGED` | 1 | The guard failed; retry |

(Exit numbers follow `scripts/lib/cli.ts` `EXIT`; the table names the intent.)

## JSON output (`--json`)

```json
{
  "dryRun": false,
  "replaced": { "id": "2026-12", "endedAt": "2026-12-10T14:00:00Z", "players": 2, "top": [{ "rank": 1, "callsign": "DL1ABC", "score": 12 }] },
  "replacement": { "id": "2026-12b", "name": "December 2026 (game 2)", "startsAt": "2026-12-10T14:00:00Z", "endsAt": "2027-01-01T00:00:00Z", "submissionClosesAt": "2027-01-04T00:00:00Z", "rulesHash": "...", "fleetCommitment": "..." }
}
```

Other admin commands (`inspect`, `verify`, `rebuild`, `finalise`, `dispute`, `load`, `qso list/remove`, `set-modes`, `require-locator`, `set-bands`, `regenerate`) accept either id form wherever they accept a month id today. `game prepare` still takes month ids only.
