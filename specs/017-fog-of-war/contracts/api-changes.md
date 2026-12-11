# API changes: Fog and thick fog

Delta to the api-v1 contract ([006 contracts/api-v1.md](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md)); add an entry to its change log. Types are in [data-model.md](../data-model.md). No new endpoint, and no change at all for a month without fog.

"Fogged" below means the month's fog is in force: `rules.fog` is set and the month is not finalised (research R3).

## Changed: `GET /games/current`, `GET /games/:id`, `GET /games/:id/rules`

| | No fog, or cleared | Fog or thick fog, in force |
|---|---|---|
| `rules.mask` | the mask | `null` |
| `rules.fog` | the month's setting (or absent) | the month's setting |
| `rulesHash` | as today (null while a hidden fleet is secret) | `null` |
| `fog` (new, not on `/rules`) | `null` | `'fog'` or `'thick'` |

## Changed: `GET /me/games/:id`

- **Fog**: `game` as above, and every `cells[].blocked` is `false`. Everything else as today.
- **Thick fog**: as fog, and also:
  - `cells[].state` is `'fired'` or `'unplayed'`, with no `machineType`, `machineName`, `claimedBy`, `claimedAt`, `hitBy` or `damage`;
  - `counters.uniqueShots`, `duplicateSquareContacts`, `takenSquares`, `hits`, `machinesDestroyed` and `score` are `null`;
  - `destroyed: []`, `achievements: []`, `fleetStatus[].destroyed: false`, and `rank`, `qsosToFinalScore`, `lastScoringAt`, `bestContact` and `fleetDestroyedAt` are `null`.

## Changed: `GET /games/:id/leaderboard`

- New `fogged: boolean` (true only while thick fog is in force) and new `entries[].shotsFired` (contacts that landed on the board, always present).
- **Thick fog**: `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `qsosToFinalScore` and `lastScoringAt` are `null`, `achievements` is `[]`, and the entries are sorted by callsign. Fog: unchanged.

## Changed: `POST /me/games/:id/rebuild`

Thick fog: `score` is `null`. The rebuild still runs and is stored as today.

## Changed: `GET /me/export`

Thick fog: `results[]` leaves out the rows of games whose thick fog is in force, and `note` adds: "Results of months in thick fog are included once their fog clears."

## Unchanged, already safe

`/games/:id/players/:callsign`, `/games/:id/summary`, `/games/:id/certificates/:callsign`, `/games/:id/fleet` and `/me/certificates` are served only for finalised months, when the fog has cleared. `/activity/:square` accepts every on-board square and never used the mask. Import endpoints carry record counts only.

## Errors

No new error codes. `validateRules` (CLI and `settings set game.defaultRules`) refuses `fog` values other than `"fog"` or `"thick"` with `INVALID_RULES`.

## Test obligations (Constitution V)

`apps/worker/test/fog.test.ts` calls every route above, as the player, as another player and anonymously, and asserts the absences listed here. For thick fog it also asserts that the responses for two fleets that differ only in where the machines are are byte-identical (research R9).
