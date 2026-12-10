# API changes: Battle certificates

Delta to the api-v1 contract ([006 contracts/api-v1.md](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md)); add an entry to its change log. Types are in [data-model.md](../data-model.md).

## New: `GET /api/v1/games/:id/certificates/:callsign`

One player's certificate for one finalised battle.

- `:id`: battle id (`YYYY-MM` or `YYYY-MMb`), validated as today.
- `:callsign`: URL-encoded (`DL%2FG4ABC%2FP`), matched case-insensitively against the callsign in the final standings.
- **Visibility**: as the leaderboard (`leaderboardCache`): public, or signed-in members only.
- **Cache**: `public, max-age=3600` when public, otherwise as the leaderboard.
- **Work**: resolve the battle (as today), one standings query, one `certificate_json` read, the stored summary (club average and fleet-destroyed credit). No replay, except the one-off backfill for battles finalised before this feature (research R2).

| Case | Response |
|---|---|
| Battle final, player ranked and not deleted | `200 CertificateResponse` |
| Battle not final | `403 FORBIDDEN` "Certificates are issued once the results are final." |
| Callsign not in the final standings, or a deleted player | `404 NOT_FOUND` "No certificate for <callsign> in <battle>." |
| Leaderboard is members only and the viewer is not signed in | `401 UNAUTHENTICATED` (as the leaderboard) |
| Bad battle id | `400 VALIDATION_FAILED` (as today) |

**Hidden information (Constitution V)**: for a battle whose fleet was not revealed, `details.board` is `null` and `details.bestShot.square` is absent. The response never contains a worked callsign or a cell index of an unrevealed fleet. Tests assert both (research R3).

## New: `GET /api/v1/me/certificates`

The signed-in player's certificates, newest battle first.

- **Auth**: signed in (`401 UNAUTHENTICATED` otherwise).
- **Cache**: `private, no-store`.
- **Work**: one query over the player's ranked rows in finalised battles, joined to games, with each battle's operator count.
- **Response**: `200 MyCertificatesResponse`; an empty list when the player has no finalised battles.

## Changed: finalisation (no API shape change)

The finalise batch (`summaryStatements` in the Worker, and `game finalise` in `scripts/admin.ts`) adds one statement that stores every ranked player's certificate record, before the statement that clears shot records. Ordering in the batch is significant and covered by a worker test.

## Changed: account deletion (admin CLI)

`player delete` also runs `UPDATE game_results SET certificate_json = NULL WHERE player_id = ?`.

## Unchanged

Leaderboard, summary, public board and fleet responses are unchanged. The web app links to certificates using data it already has (`LeaderboardResponse.provisional`, entry callsigns).
