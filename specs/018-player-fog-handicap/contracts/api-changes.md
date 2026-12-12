# API changes: Fog handicap

Delta to the api-v1 contract ([006 contracts/api-v1.md](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md)), after spec 017's ([017 api-changes.md](../../017-fog-of-war/contracts/api-changes.md)). Add an entry to its change log. Types are in [data-model.md](../data-model.md). No new endpoint, and no change at all when no player is handicapped.

"Effective fog" is the stronger of the month's fog and the viewer's handicap, while the month is not finalised (research R3).

## Changed: `GET /me/games/:id`

- `game.fog`, `game.rules.mask` and `game.rulesHash` follow the **effective** fog: under any effective fog, `rules.mask` and `rulesHash` are `null`.
- The rest of the response is fogged exactly as 017 describes for the effective strength (cells, counters, destroyed, fleet status, achievements, rank, best contact).
- New `handicap`: the player's handicap for this month (current while open, at finalisation afterwards), or `null`.
- Unhandicapped players: `rank` is their rank among players without a thick fog handicap (research R5).

## Changed: `GET /auth/me`

`principal` gains `fogHandicap` (`'fog'`, `'thick'` or `null`): the signed-in player's current handicap, and `fogHandicapSince` (ISO UTC, or `null` without a handicap): when it was set, so the banner can show again after a change (added after release). The Worker wraps radio-kit's handler and adds it with one primary-key read; `principal: null` responses are unchanged.

## Changed: `POST /me/games/:id/rebuild`, `GET /me/export`

As 017 describes for thick fog, when the **effective** fog is thick.

## Changed: `GET /games/:id/leaderboard`

- New `entries[].handicap` (`'fog'`, `'thick'` or `null`).
- Live month, not in thick fog: entries with `handicap: 'thick'` have `rank`, `score`, `uniqueShots`, `hits`, `machinesDestroyed`, `qsosToFinalScore` and `lastScoringAt` `null` and `achievements: []`. The other entries are ranked among themselves. Ranked entries come first, then withheld entries by callsign.
- `fogged` is unchanged: true only while the month itself is in thick fog.
- Finalised month: every player ranked together as today; `handicap` is the one in force at finalisation.

## Changed: `GET /games/:id/players/:callsign`, `GET /games/:id/certificates/:callsign`

New `handicap` (at finalisation). These routes are served only for finalised months, so nothing else changes.

## Unchanged

`/games/current`, `/games/:id`, `/games/:id/rules` (public and cached for everyone, research R3), `/games/:id/summary`, `/games/:id/fleet`, `/activity/:square`, import endpoints. Team and shared-hit boards of other players keep naming the handicapped player's hits (FR-1808).

## Errors

No new API error codes.

## Test obligations (Constitution V)

`apps/worker/test/handicap.test.ts` (research R10): every route above, including `/auth/me`, as a thick-handicapped player, a fog-handicapped player, an unhandicapped player and anonymously, in a normal, a team and a shared-hit month.
