# API changes: End-of-game moments

Delta to [006 api-v1](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md). Types live in `packages/shared/src/api.ts`; both are updated together, and the api-v1 change log gets one entry. All changes are additive, so the API stays `v1`.

## New: GET `/games/:id/summary`

The month in numbers for a finalised month. See `MonthSummary` in [data-model.md](../data-model.md).

| Case | Response |
|---|---|
| Month finalised | `200` with `MonthSummary`. `Cache-Control: public, max-age=3600` (or `private, max-age=30` when the leaderboard is members-only) |
| Month not finalised | `403 FORBIDDEN` "The month in numbers is available once results are final." |
| Leaderboard members-only and not signed in | `401 UNAUTHENTICATED`, same message as the leaderboard |
| Bad or unknown id | `400 VALIDATION_FAILED` / `404 NOT_FOUND`, as other game routes |

The summary is built and stored when the month is finalised; requests only read it. For a month finalised before this feature, the first request builds a summary with only `players` and `averageScore` (other fields null).

Hidden-information rules (added to api-v1 section 8):
- With the fleet unrevealed, the body holds no square: `mostShot` and `longestSurvivor` are null and `firstHit.square` is absent.
- The body never holds a worked station's callsign.
- A player who deleted their account after the month was finalised appears as "Deleted player", as in the standings.

## Changed: GET `/games/:id`, `/games/current`

`GameDetail` gains `committedAt` (ISO string): when the fleet commitment was published.

## Changed: GET `/me/games/:id`

`PlayerGameState` gains:

```ts
bestContact: { workedCallsign: string; square: string; at: string; machineName?: string } | null;
lastUploadAt: string | null;
fleetDestroyedAt: string | null;
```

Each entry of `destroyed` gains `destroyedBy?: string` in shared and team months.

## Unchanged on purpose

- `GET /games/:id/players/:callsign` (`PublicPlayerBoard`) gains nothing. The debrief on another player's board is built from its counters, its rank and the month summary's `averageScore`; it has no best contact.
- `GET /games/:id/leaderboard`: the podium is built in the browser from the existing entries.
