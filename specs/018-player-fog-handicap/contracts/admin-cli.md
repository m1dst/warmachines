# Admin CLI: Fog handicap

New and changed commands in `npm run admin` (research R9). All support `--env` and `--json` like every other command, and every change is written to the audit log.

## `player handicap <callsign> fog|thick|none [--note "..."]`

| Input | Result |
|---|---|
| `player handicap M0ABC thick --note "won Nov and Dec"` | `M0ABC: thick fog handicap set (was none).` Audit `player.handicap_set` `{ playerId, from: null, to: "thick", note }` |
| `player handicap M0ABC fog` | `M0ABC: fog handicap set (was thick fog).` Audit `player.handicap_set` `{ from: "thick", to: "fog" }` |
| `player handicap M0ABC none` | `M0ABC: handicap removed (was fog).` Audit `player.handicap_removed` |
| The same value again | `M0ABC already has a fog handicap; nothing changed.` No audit entry |
| Unknown or deleted callsign | Refused: `PLAYER_NOT_FOUND`, `No player with callsign M0XYZ.` |
| Any other strength | Refused: `A handicap is "fog", "thick" or "none", e.g. player handicap M0ABC thick.` |

An alias resolves to its player, as for the other `player` commands.

## `player list --handicapped`

Lists players with a handicap: callsign, strength, set at (UTC). Combines with `--status`.

## `player show <callsign>`

Adds a line: `Handicap: thick fog (since 2026-12-12 14:05 UTC)` or `Handicap: none`. With `--json`, the player object gains `fogHandicap` (`"fog"`, `"thick"` or `null`) and `fogHandicapSetAt` (ISO 8601 UTC or `null`).

## `player delete`

Also clears `fog_handicap` and `fog_handicap_set_at`. A suspended player keeps their handicap.
