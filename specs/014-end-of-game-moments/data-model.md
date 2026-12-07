# Data model: End-of-game moments

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

One new server table, one new column on `game_results`, a few new fields on existing responses, and one browser-only store. Scores, rules and fleets are unchanged, so no engine or rules version bump.

## Server

### New column `game_results.shots_json` (migration `0004_game_summaries.sql`)

`TEXT`, nullable. Written by every result upsert while the month is open (the Worker's and the admin tool's copy); NULL on rows written before this feature.

Kept only while the month is open: the step that finalises the month sets it to NULL for every row of the month, straight after writing the summary, so a finalised month never holds shot records. Account deletion and QSO retention therefore work as before (ADR-0013). After this release is deployed, `game rebuild` is run for each open month so rows saved earlier get shot records; a summary built from rows that still lack them counts those players only in `players` and `averageScore`.

Value: `{ "s": [[cell, hit (0 or 1), qsoAt], ...], "d": [[ordinal, at], ...] }`: the player's shots in firing order (cell index, hit flag, contact time in Unix seconds) and the machines they destroyed with the time. It holds no worked callsign and is never sent to any client.

### New table `game_summaries` (same migration)

| Column | Type | Notes |
|---|---|---|
| `game_id` | TEXT PRIMARY KEY, references `games(id)` | One row per finalised month |
| `summary_json` | TEXT NOT NULL | The `MonthSummary` below, serialised |
| `engine_version` | TEXT NOT NULL | Engine version of the month, for audit |
| `created_at` | INTEGER NOT NULL | Unix seconds |

Rules:
- Written when the month is finalised, in the same batch that freezes the standings (`maybeFinalise` in the Worker and the admin `game finalise` command), from the `game_results` rows of the players who are ranked. `INSERT OR IGNORE`, so two finalisations racing cannot write two versions.
- Never updated. No organiser command changes a finalised month's results, and a backup restore brings the rows back with the rest of the database.
- Months finalised before this feature have no row; the first summary request builds one from `game_results` with only `players` and `averageScore` filled, the other fields null.
- Not affected by the deletion of old contacts (QSO retention), because it is built from `game_results`.

### `MonthSummary` (stored JSON and the body of `GET /games/:id/summary`)

| Field | Type | Rule |
|---|---|---|
| `gameId` | string | `YYYY-MM` |
| `players` | number | Players in the final standings |
| `averageScore` | number | Mean points over `players`, one decimal place (the club average) |
| `squaresNeverPlayed` | number | Eligible squares no player shot |
| `mostShot` | `{ square, players }` or null | null when the fleet is not revealed (R3) or nobody shot |
| `firstHit` | `{ callsign, at, square? }` or null | `square` only when the fleet is revealed. `callsign` is the player, never the station worked |
| `longestSurvivor` | `{ type, name, squares[], destroyedAt? , neverFound }` or null | Revealed fleets only. The machine destroyed last by anyone, or one nobody destroyed (`neverFound: true`; the first such by ordinal) |
| `fleetDestroyed` | `{ at, by[] }` or null | Shared and team months only: when the last machine fell, and every callsign credited with a hit (the honour roll on a finalised month) |

Validation: no field may hold a worked station's callsign; with `fleetRevealed = false`, no field may hold a square.

Stored form: `summary_json` holds player ids where the response has callsigns (`firstHit.playerId`, `fleetDestroyed.by` as ids). The endpoint turns them into callsigns on each request with the standings' rule (`display_callsign`, or "Deleted player" for a deleted account), so a later account deletion leaves no callsign behind.

### Changes to existing responses

| Shape | New field | Type | When present |
|---|---|---|---|
| `GameDetail` | `committedAt` | ISO string | Always: when the fleet commitment was published (`games.created_at`) |
| `PlayerGameState` | `bestContact` | `BestContact` or null | Always on `/me/games/:id` only; null with no hits |
| `PlayerGameState` | `lastUploadAt` | ISO string or null | Latest completed import by this player, any month |
| `PlayerGameState` | `fleetDestroyedAt` | ISO string or null | When every machine on the player's board (shared board in shared and team months) was destroyed |
| `DestroyedMachine` | `destroyedBy` | string | Shared and team months only: callsign credited with the destroying hit |

`BestContact`: `{ workedCallsign, square, at, machineName? }`. It is the contact that destroyed the player's first machine, otherwise their first hit. It is never added to `PublicPlayerBoard` (spec clarification 2).

## Browser

### Seen moments (`localStorage`)

Key `wm.seenMoments.v1.<callsign or "public">.<gameId>`, value `{ "seen": MomentId[] }`.

`MomentId` is one of `fleetDestroyed`, `badge`, `outOfAmmo`, `ceaseFire`, `reveal`, `debrief`, `verify`, `podium`, `honourRoll`.

Rules:
- A moment is added once it has played, been skipped, or been shown at rest because reduced motion is on.
- Unknown ids are ignored and unreadable values count as empty, so a broken entry only means moments play again.
- Separate from `wm.seenBoard.v1.*`; neither changes the other.
- Never sent to the server.

### Ammunition counter (derived)

`used = counters.consumedQsos`, `allowance = rules.qsoAllowance`, `spent = used >= allowance`. The value last shown is kept alongside the seen moments (`lastUsed`) so a replay counts up from it.

### Moment states

```text
due ──play──▶ playing ──end / skip──▶ seen (at rest)
 │                                       ▲
 └──reduced motion──────────────────────▶┘
seen ──"Show again" (not with reduced motion)──▶ playing
```

A moment is due when its condition holds (table below) and its id is not in the seen set.

| Moment | Condition |
|---|---|
| `fleetDestroyed` | `fleetDestroyedAt` set and the month not finalised |
| `badge` | `achievements` includes `fleet_destroyed` (individual months) |
| `honourRoll` | Shared or team month with `fleetDestroyedAt` set |
| `outOfAmmo` | `spent` and the month not finalised |
| `ceaseFire` | Game state `closed` |
| `reveal`, `debrief` | Game finalised, viewer signed in and has a result for the month |
| `verify` | Game finalised and fleet revealed |
| `podium` | Standings not provisional, at least one entry |
