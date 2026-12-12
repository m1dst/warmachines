# Admin CLI: Fog handicap

New and changed commands in `npm run admin` (research R9). All support `--env` and `--json` like every other command, and every change is written to the audit log.

## `player handicap <callsign> fog|thick|none [--note "..."]`

| Input | Result |
|---|---|
| `player handicap M0ABC thick --note "won Nov and Dec"` | `M0ABC: thick fog handicap set (was none).` Audit `player.handicap_set` `{ playerId, from: null, to: "thick", note }` |
| `player handicap M0ABC fog` | `M0ABC: fog handicap set (was thick fog).` Audit `player.handicap_set` `{ from: "thick", to: "fog" }` |
| `player handicap M0ABC none` | `M0ABC: handicap removed (was fog).` Audit `player.handicap_removed` |
| The same value again | `M0ABC already has a fog handicap; nothing changed.` No audit entry |
| Unknown callsign | Refused (exit 3): `PLAYER_NOT_FOUND`, `No player with callsign M0XYZ.` |
| Deleted callsign | Refused (exit 3): `PLAYER_DELETED`, `M0XYZ has been deleted.`, as `player suspend` does |
| Any other strength, or none given | Usage error (exit 2): `A handicap is "fog", "thick" or "none", e.g. player handicap M0ABC thick.` |

The callsign is the player's base callsign, as for the other `player` commands (aliases are not resolved).

## `player list --handicapped`

Lists players with a handicap: callsign, strength, set at (UTC). Combines with `--status`.

## `player show <callsign>`

Adds a line: `Handicap: thick fog (since 2026-12-12 14:05 UTC)` or `Handicap: none`. With `--json`, the player object gains `fogHandicap` (`"fog"`, `"thick"` or `null`) and `fogHandicapSetAt` (ISO 8601 UTC or `null`).

## `player delete`

Also clears `fog_handicap` and `fog_handicap_set_at`. A suspended player keeps their handicap.
