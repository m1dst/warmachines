# Contract: API changes (`/api/v1`)

All changes are additive; existing clients keep working.

## Game ids in paths and queries

`/api/v1/games/{id}`, `/api/v1/games/{id}/...`, `/api/v1/me/games/{id}` and `?game=` accept `YYYY-MM` or `YYYY-MM[b-i]`. Other values: `400 VALIDATION_FAILED` "Game id must look like YYYY-MM or YYYY-MMb".

## `GameSummary` (every game listing and detail)

| Field | Type | New | Meaning |
|---|---|---|---|
| `name` | string | changed | "December 2026" or "December 2026 (game 2)" |
| `sequence` | number | yes | 1 for the month's first game |
| `replacesGameId` | string or null | yes | The game this one replaced |
| `replacedByGameId` | string or null | yes | The game that replaced this one |
| `endedEarly` | boolean | yes | Ended before its month did |

## `GET /api/v1/config`

| Field | Change |
|---|---|
| `currentGameId` | The game whose window contains now (was: `monthIdOf(now)`) |
| `previousGameId` | **new**: the game before the current one (the replaced game, or the previous month's last game), or null |
| `openGames[]` | Unfinalised games accepting uploads now, from their stored windows; unchanged shape |

## `GET /api/v1/games/current`

Returns the game whose window contains now.

## Imports (`POST /api/v1/imports/...`)

Each contact is attributed to the open game whose `[startsAt, endsAt)` contains its time. A contact in the current month but before the current game's start is rejected with the existing `OUTSIDE_OPEN_GAMES` reason. No request shape changes.

## Hidden information (Principle V)

No change: the replacement's fleet, seed and machines are never returned until it completes; the replaced game follows its own `revealFleetOnCompletion`.
