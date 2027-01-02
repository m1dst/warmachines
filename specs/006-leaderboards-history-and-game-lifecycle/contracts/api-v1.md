# War Machines API v1 — Contract

**Owner**: 006-leaderboards-history-and-game-lifecycle | **Status**: Draft | **Date**: 2026-11-27
**Types**: `packages/shared/src/api.ts` (must match this document) · **Errors**: `packages/shared/src/errors.ts`
**Excerpts**: [004 auth-api.md](../../004-player-identity-credentials-and-sessions/contracts/auth-api.md) (identical shapes; this file wins on conflict) · Cookie/CSRF/rate limits: [004 cookie-and-csrf.md](../../004-player-identity-credentials-and-sessions/contracts/cookie-and-csrf.md)

## 1. Conventions

- Base path `/api/v1`. Same origin as the SPA. JSON (`application/json; charset=utf-8`) for all bodies.
- Timestamps: `YYYY-MM-DDTHH:MM:SSZ` (UTC). Game ids: `YYYY-MM` matching `^\d{4}-(0[1-9]|1[0-2])$` (malformed ⇒ `400 VALIDATION_FAILED`; well-formed but absent ⇒ `404 NOT_FOUND`).
- Every response carries `X-Request-Id`; errors repeat it as `requestId`.
- State-changing requests are `POST` only and must satisfy the CSRF contract (`Content-Type: application/json`, same `Origin`).
- Auth levels: **public** (no session needed); **optional** (session used if present); **session** (`401 UNAUTHENTICATED` without a valid session); **visibility** (public when `leaderboard_visibility = "public"`, else session).
- Unknown fields in requests are rejected (`VALIDATION_FAILED`, `details.fields`). Responses may gain new optional fields within v1; fields are never removed or retyped within v1.

## 2. Error envelope

```json
{ "error": { "code": "RATE_LIMITED", "message": "Too many attempts. Try again in 9 minutes.",
             "details": { "retryAfterSeconds": 540 } },
  "requestId": "01JDXK3Q9M7Z2V8B4N6C5T1RAW" }
```
`message` is human-readable English and may change; clients switch on `code`. `details` is optional and code-specific (below). Internal errors never include stack traces, SQL or configuration.

## 3. Error codes

| Code | HTTP | Meaning | `details` |
|---|---|---|---|
| `VALIDATION_FAILED` | 400 | Malformed JSON, unknown/missing/invalid field, malformed id or cursor | `fields: {name: reason}` |
| `UNAUTHENTICATED` | 401 | No valid session for a session/visibility route | `reason: "missing"\|"expired"\|"revoked"`, `requirement?: "members_only"` |
| `INVALID_CREDENTIALS` | 401 | Callsign/key pair not accepted (login, rotate-key current key) | — |
| `RECOVERY_INVALID` | 401 | Recovery code/callsign not accepted | — |
| `FORBIDDEN` | 403 | Not permitted: a month not yet finalised on `/games/:id/summary` (spec 014) and `/games/:id/certificates/:callsign` (spec 016); otherwise reserved for future organiser-only routes | - |
| `CSRF_REJECTED` | 403 | Content type or `Origin` check failed; preflight | `reason: "content_type"\|"origin"\|"preflight"` |
| `REGISTRATION_CLOSED` | 403 | Registration mode `closed` | — |
| `NOT_ALLOWLISTED` | 403 | Mode `allowlist` and callsign not listed | — |
| `TURNSTILE_FAILED` | 403 | Human verification missing/failed/unreachable | — |
| `ACCOUNT_SUSPENDED` | 403 | Player suspended (valid credentials) | — |
| `NOT_FOUND` | 404 | Route, game, import or revealed fleet not found / not visible | — |
| `CALLSIGN_TAKEN` | 409 | Callsign already a player or approved alias | — |
| `IMPORT_CONFLICT` | 409 | Same `importToken` with different `batchCount`/`mode`/`gameIds`, or same batch index with different payload | `importId`, `field` |
| `GAME_NOT_OPEN` | 409 | Game not accepting submissions (scheduled, past deadline or completed) | `gameId`, `state`, `submissionClosesAt` |
| `GAME_COMPLETED` | 409 | Operation not allowed on a completed game (rebuild) | `gameId` |
| `ORGANISER_REFUSED` | 409 | An organiser action that the account's state or the role does not allow (spec 020) | `reason` |
| `PAYLOAD_TOO_LARGE` | 413 | Body over route limit or batch > 500 records | `limitBytes` or `limitRecords` |
| `RATE_LIMITED` | 429 | Rate limit exceeded (`Retry-After` header set) | `retryAfterSeconds`, `scope` |
| `INTERNAL_ERROR` | 500 | Unexpected failure | — |
| `QUOTA_EXCEEDED` | 503 | Platform daily quota (D1/Workers) exhausted | `retryAfter: "next UTC day"` |
The list has 20 codes and is closed for v1: adding a code is an additive contract change recorded in the change log. Per-record import rejections (§7.2) are not API errors.

## 4. Shared shapes

```ts
type GameState = 'scheduled' | 'active' | 'closed' | 'completed';
type AchievementId = 'first_destroyed' | 'three_destroyed' | 'fleet_destroyed';
interface RegionDto { id: string; name: string; west: number; north: number; cols: number; rows: number }
interface MaskDto { id: string; regionId: string; version: string; cells: string /* rows×cols '1'|'0', row-major from NW */ }
interface FleetSpecDto { type: string; name: string; length: number }
interface RulesDto {                     // verbatim immutable snapshot (ARCHITECTURE §3.3)
  rulesVersion: string; engineVersion: string; qsoAllowance: number; fleet: FleetSpecDto[];
  scoring: { hitPoints: number; destroyBonus: number }; placement: { noTouch: boolean };
  submissionGraceDays: number; revealFleetOnCompletion: boolean; region: RegionDto; mask: MaskDto }
interface GameDto {
  id: string; state: GameState; startsAt: string; endsAt: string; submissionClosesAt: string;
  finalisedAt: string | null; rulesVersion: string; engineVersion: string; rulesHash: string;
  fleetCommitment: string; committedAt: string /* spec 014 */; fleetRevealed: boolean; rules: RulesDto; playerCount: number }
interface PlayerSummary { id: number; callsign: string; displayName: string | null }
```

## 5. Routes overview

| Method | Route | Auth | Success | Cache-Control | Lazy lifecycle |
|---|---|---|---|---|---|
| GET | `/config` | public | 200 | `public, max-age=60` | — |
| GET | `/health` | public | 200 / 503 | `no-store` | — |
| GET | `/version` | public | 200 | `public, max-age=300` | — |
| GET | `/games/current` | public | 200 | `public, max-age=60` | create current; finalise previous |
| GET | `/games/history` | public (winners: visibility) | 200 | `public, max-age=60` · members: `private, no-store` | finalise due |
| GET | `/games/:id` | public | 200 | `public, max-age=60` | finalise if due |
| GET | `/games/:id/rules` | public | 200 | `public, max-age=86400, immutable` + `ETag` | — |
| GET | `/games/:id/leaderboard` | visibility | 200 | completed `public, max-age=3600`; else `public, max-age=30`; members `private, no-store` | finalise if due |
| GET | `/games/:id/summary` | visibility | 200 | `public, max-age=3600` · members `private, max-age=30` | finalise if due |
| GET | `/games/:id/fleet` | public | 200 | `public, max-age=86400, immutable` + `ETag` | finalise if due |
| GET | `/games/:id/certificates/:callsign` | visibility | 200 | `public, max-age=3600` · members `private, max-age=30` | finalise if due |
| POST | `/auth/register` | public | 201 | `no-store` | — |
| POST | `/auth/login` | public | 200 | `no-store` | — |
| POST | `/auth/recover` | public | 200 | `no-store` | — |
| POST | `/auth/logout` | session | 200 | `no-store` | — |
| POST | `/auth/rotate-key` | session | 200 | `no-store` | — |
| GET | `/auth/me` | optional | 200 | `no-store` | — |
| POST | `/imports` | session | 200 | `no-store` | create current game |
| GET | `/imports/:id` | session (owner) | 200 | `no-store` | — |
| GET | `/me/imports` | session | 200 | `no-store` | — |
| GET | `/me/games/:id` | session | 200 | `no-store` | finalise if due |
| GET | `/me/qsos` | session | 200 | `no-store` | — |
| GET | `/me/certificates` | session | 200 | `private, no-store` | - |
| POST | `/me/games/:id/rebuild` | session | 200 | `no-store` | — |
| GET | `/me/export` | session | 200 | `no-store` | — |
| POST | `/me/deletion-request` | session | 202 | `no-store` | — |
| GET | `/me/deletion-request` | session | 200 | `no-store` | — |

Public variable responses include `Vary: Cookie`. Security headers per 004 cookie-and-csrf.md §5 on every response.

**Errors common to all routes** (not repeated per route): any route may return `500 INTERNAL_ERROR` or `503 QUOTA_EXCEEDED`; every `session`/`visibility` route may return `401 UNAUTHENTICATED`; every `POST` route may return `403 CSRF_REJECTED`, `413 PAYLOAD_TOO_LARGE` and `400 VALIDATION_FAILED`. All error responses carry `Cache-Control: no-store`.

## 6. Public routes

### GET `/config`
```json
{ "apiVersion": "v1", "clubName": "Example ARC", "registrationMode": "open",
  "leaderboardVisibility": "public", "turnstileSiteKey": null, "currentGameId": "2026-11",
  "limits": { "maxBatchRecords": 500, "maxBatchBytes": 262144, "maxAuthBodyBytes": 4096, "maxBatchesPerImport": 200 },
  "privacy": { "leaderboardVisibility": "public",
               "retention": { "sessionPurgeDays": 30, "auditRetentionDays": 180, "qsoRetentionMonths": null },
               "contact": "secretary@example.org" } }
```

### GET `/health`
`200 {"status":"ok","checks":{"db":"ok"}}` or `503 {"status":"degraded","checks":{"db":"error"}}` (`SELECT 1`). No versions, counts or config.

### GET `/version`
`200 {"version":"1.0.0","commit":"abc1234","builtAt":"2026-11-27T10:00:00Z","engineVersion":"1.0.0","apiVersion":"v1"}`

### GET `/games/current`
Creates the current month's game if absent (race-safe) and finalises the previous month if due. `200`: `GameDto` + `"openGames": [{"id":"2026-10","startsAt":"…","endsAt":"…","submissionClosesAt":"…","qsoAllowance":250}, …]` (games currently accepting imports, oldest first; consumed by 003's client-side selection). Errors: `503 QUOTA_EXCEEDED`, `500`.

### GET `/games/history`
Query: `before` (game id, exclusive, optional), `limit` (1–24, default 12).
```json
{ "games": [ { "id": "2026-10", "state": "completed", "startsAt": "…", "endsAt": "…",
               "submissionClosesAt": "…", "finalisedAt": "…", "final": true, "playerCount": 23,
               "winners": [ { "callsign": "G4ABC", "deleted": false, "points": 31 } ],
               "fleetRevealed": true } ],
  "nextBefore": "2026-10" }
```
Scheduled games excluded; newest first. `winners` = rank-1 rows (`callsign: null, deleted: true` for deleted players); `null` when visibility is `members` and the request has no session; `[]` when no listed players. `nextBefore` null on the last page. Errors: `400 VALIDATION_FAILED`.

### GET `/games/:id`
`200 GameDto`. Never creates a game. Errors: `400`, `404`.

### GET `/games/:id/rules`
`200 {"gameId":"2026-11","rulesHash":"sha256:…","rules":RulesDto}`; `ETag: "<rulesHash>"`; `If-None-Match` ⇒ `304`. Errors: `400`, `404`.

### GET `/games/:id/leaderboard`
Query: `limit` (1–500, default 500), `offset` (≥ 0, default 0).
```json
{ "gameId": "2026-11", "state": "active", "final": false, "visibility": "public",
  "generatedAt": "2026-11-20T08:00:00Z", "total": 23,
  "entries": [ { "rank": 1, "callsign": "G4ABC", "displayName": "Alan", "deleted": false,
                 "points": 31, "shots": 58, "hits": 11, "destroyed": 4, "qsoCount": 250,
                 "achievements": ["first_destroyed","three_destroyed"] } ] }
```
Rules: ordering and ranks per spec FR-612; inclusion per FR-613 (non-completed: active players with `eligible_total > 0`; completed: `final_rank IS NOT NULL`); deleted ⇒ `callsign: null, displayName: null, deleted: true`. `shots` = unique shots; `qsoCount` = consumed. No listed players ⇒ `entries: []`, `total: 0`. Scheduled game ⇒ `404`. Errors: `400`, `401 UNAUTHENTICATED` (`requirement:"members_only"`), `404`.

### GET `/games/:id/summary` (spec 014)
The month in numbers for a finalised month, built and stored when the month is finalised (ADR-0023). `200 MonthSummary` (see `packages/shared/src/api.ts` and specs/014-end-of-game-moments/contracts/api-changes.md). Not finalised ⇒ `403 FORBIDDEN`. Same visibility as the leaderboard. A player who deleted their account appears as "Deleted player". Errors: `400`, `401`, `403`, `404`.

### GET `/games/:id/fleet`
Only when the game is completed and `fleetRevealed`:
```json
{ "gameId": "2026-10", "seed": "3f9a…(32 hex)", "rulesHash": "sha256:…", "maskId": "central-europe-v1-mask-3",
  "canonicalLayout": "<002 canonical layout string>", "fleetCommitment": "sha256:…",
  "machines": [ { "ordinal": 0, "type": "command", "name": "Command Vehicle", "length": 4,
                  "cells": [33,34,35,36], "labels": ["D4","E4","F4","G4"] } ],
  "verification": { "commitment": "sha256(seed + canonicalLayout)",
                    "layout": "placeFleet(seed, rules, mask) from packages/game-engine" } }
```
Otherwise `404 NOT_FOUND`. `ETag: "<fleetCommitment>"`; `If-None-Match` ⇒ `304`.

### GET `/games/:id/certificates/:callsign` (spec 016)
One ranked player's certificate for a finalised battle. `:callsign` is URL-encoded (`DL%2FG4ABC%2FP`) and matched case-insensitively against the callsign in the final standings. `200 CertificateResponse` (see `packages/shared/src/api.ts` and specs/016-battle-certificates/contracts/api-changes.md): certificate number (`WM-<battle id>-<code>`), path, battle, callsign, rank, operators, tie, numbers, achievements, medal, victory, fleet destroyed together, club average and `details` (machines destroyed, best shot, board; `null` when the battle's contacts were purged before a record was kept). Not finalised ⇒ `403 FORBIDDEN` "Certificates are issued once the results are final.". Callsign not ranked in the final standings, or a deleted player ⇒ `404 NOT_FOUND`. Same visibility as the leaderboard. Errors: `400`, `401`, `403`, `404`.

## 7. Authentication, imports and player routes

### 7.1 Auth and privacy
Exactly as [004 auth-api.md](../../004-player-identity-credentials-and-sessions/contracts/auth-api.md): `POST /auth/register` (201 `{player, accessKey, session}`), `POST /auth/login` (200 `{player, session}`), `POST /auth/recover` (200 `{player, accessKey, session}`), `POST /auth/logout` (`{all?: boolean}` → `{ok, sessionsRevoked}`), `POST /auth/rotate-key` (`{currentAccessKey}` → `{accessKey, sessionsRevoked, session}`), `GET /auth/me`, `GET /me/export`, `POST|GET /me/deletion-request`.

### 7.2 POST `/imports` (protocol semantics owned by 003, ADR-0011)
Body ≤ 256 KB, ≤ 500 records. Every batch repeats the header fields.
```json
{ "importToken": "6f1c2a4e-…-uuid", "batchIndex": 0, "batchCount": 3, "mode": "merge",
  "gameIds": ["2026-11"],
  "records": [ { "call": "DL1ABC", "qsoAt": "2026-11-03T12:34:56Z", "band": "20m", "freq": 14.074,
                 "mode": "FT8", "submode": null, "gridsquare": "JO62QM",
                 "stationCallsign": "G4ABC", "operator": null } ] }
```
- `mode`: `"merge"` | `"replace"`; `gameIds`: 1–2 open game ids covered by this import; `batchIndex` 0…`batchCount`−1; `batchCount` 1–200.
- Each `gameId` must be open (`GAME_NOT_OPEN` otherwise). The current game is created if absent.
- Retrying an identical batch returns the stored response; differing payload ⇒ `IMPORT_CONFLICT`.

`200 OK`:
```json
{ "importId": "b7e0…", "batchIndex": 0, "batchCount": 3, "status": "in_progress",
  "batch": { "received": 500, "inserted": 480, "duplicates": 18,
             "rejected": [ { "index": 7, "code": "NOT_FT8" } ] },
  "totals": { "received": 500, "inserted": 480, "duplicates": 18, "rejected": 2, "deleted": 0 },
  "results": [ { "gameId": "2026-11", "score": 12, "hits": 7, "machinesDestroyed": 1,
                 "uniqueShots": 40, "consumed": 180, "remaining": 70 } ] }
```
`status` becomes `"completed"` after the last batch (replace-mode deletions are applied then; `totals.deleted`). Per-record rejection codes (owned by 003, `packages/shared/src/importCodes.ts`): `INVALID_RECORD`, `NOT_FT8`, `INVALID_CALLSIGN`, `INVALID_TIME`, `INVALID_BAND`, `OUTSIDE_IMPORT_GAMES`, `STATION_MISMATCH`.
Errors: `400 VALIDATION_FAILED`, `401 UNAUTHENTICATED`, `403 CSRF_REJECTED`, `409 IMPORT_CONFLICT`, `409 GAME_NOT_OPEN`, `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMITED` (`scope:"import"`, 60/10 min), `503 QUOTA_EXCEEDED`.

### 7.3 GET `/imports/:id`
Owner only (others ⇒ `404`).
```json
{ "importId": "b7e0…", "importToken": "6f1c…", "mode": "merge", "gameIds": ["2026-11"],
  "status": "in_progress", "batchCount": 3, "batchesReceived": [0, 1],
  "totals": { "received": 1000, "inserted": 950, "duplicates": 40, "rejected": 10, "deleted": 0 },
  "errors": [ { "batchIndex": 0, "index": 7, "code": "NOT_FT8" } ],
  "createdAt": "…", "completedAt": null }
```

### 7.4 GET `/me/imports`
Query `limit` (1–50, default 20), `before` (ISO timestamp, exclusive).
`200 {"imports":[{importId, mode, gameIds, status, batchCount, totals, createdAt, completedAt}], "nextBefore": "…" | null}`.

### 7.5 GET `/me/games/:id`
```json
{ "gameId": "2026-11", "state": "active", "final": false,
  "score": 12, "hits": 7, "machinesDestroyed": 1, "rank": 3,
  "counters": { "allowance": 250, "eligibleTotal": 180, "consumed": 180, "remaining": 70,
                "onBoardValid": 95, "uniqueShots": 40, "duplicateSquare": 55,
                "missingLocator": 60, "outOfBoard": 25 },
  "qsosToFinalScore": 150, "lastScoringAt": "2026-11-18T19:02:11Z",
  "achievements": ["first_destroyed"],
  "shots": [ { "cell": 21, "label": "B3", "outcome": "hit", "at": "2026-11-03T12:34:56Z", "workedCallsign": "ON4XYZ" } ],
  "destroyedMachines": [ { "ordinal": 0, "type": "tank", "name": "Tank", "length": 2, "cells": [21, 22] } ],
  "fleet": [ { "ordinal": 0, "type": "tank", "name": "Tank", "length": 2, "destroyed": true } ],
  "computedAt": "…", "engineVersion": "1.0.0", "rulesHash": "sha256:…" }
```
Spec 014 adds `bestContact` (the caller's own; never on public boards), `lastUploadAt`, `fleetDestroyedAt` and, in shared and team months, `destroyed[].destroyedBy`. No results yet ⇒ all counters 0 except `allowance`/`remaining`, empty arrays, `rank: null`. `rank`: provisional (non-completed, null if not listed) or `final_rank`. `destroyedMachines[].cells` only for machines this player destroyed; `fleet` never includes cells. Errors: `400`, `401`, `404` (game absent or scheduled).

### 7.5a GET `/me/certificates` (spec 016)
`200 MyCertificatesResponse`: `{"certificates":[{gameId, name, startsAt, endsAt, rank, operators, score, medal, path}]}`, one entry per finalised battle the caller is ranked in, newest first (`startsAt` descending, then id). One query. Empty list when there are none. Errors: `401`.

### 7.6 GET `/me/qsos`
Query `game` (required id), `cursor` (opaque), `limit` (1–500, default 200).
```json
{ "gameId": "2026-11",
  "qsos": [ { "id": 991, "qsoAt": "…", "workedCallsign": "DL1ABC", "band": "20m", "mode": "FT8",
              "locator": "JO62QM", "locatorStatus": "valid", "stationCallsign": "G4ABC",
              "stationSource": "station_callsign", "consumedIndex": 12,
              "outcome": "hit", "cell": 25 } ],
  "nextCursor": null }
```
`outcome`: `hit` | `miss` | `duplicate_square` | `missing_locator` | `out_of_board` | `not_consumed`; ordered by the engine's total order. Errors: `400`, `401`, `404`.

### 7.7 POST `/me/games/:id/rebuild`
Body `{}` (≤ 1 KB). Recomputes the caller's results deterministically. `200` = `/me/games/:id` shape. Errors: `401`, `403 CSRF_REJECTED`, `404`, `409 GAME_COMPLETED`, `429 RATE_LIMITED` (`scope:"rebuild"`, 10/h).

## 8. Hidden-information rules

- `games.fleet_seed` appears only in `/games/:id/fleet` after reveal. `machines.cells_json` appears only there and, filtered to destroyed machines of the caller, in `/me/games/:id` and `/me/games/:id/rebuild`.
- No error message or `details` ever contains seeds, cells, verifiers, tokens or SQL.
- `/games/:id/summary` with the fleet unrevealed holds no square (`mostShot` and `longestSurvivor` null, `firstHit.square` absent), and never holds a worked station's callsign (spec 014).
- `/games/:id/certificates/:callsign` with the fleet unrevealed has `details.board: null` and no `details.bestShot.square`, so it holds no square or cell index; it never holds a worked station's callsign (spec 016).
- While a month's fog is in force (spec 017), no response holds its mask: `rules.mask` and `rulesHash` are null and every `cells[].blocked` is false. In thick fog no response reveals a hit, a score, a rank or a machine square: shot squares are `fired`, hit-dependent counters and leaderboard fields are null, and the month is left out of `/me/export`.
- A player's fog handicap (spec 018) applies the same rules to that player's own routes (`/me/*`, `/auth/me`) while the month is not finalised. Under a thick fog handicap their leaderboard entry withholds every result and rank for every viewer. Public game routes are unchanged.

## 9. Versioning

Breaking changes require `/api/v2` alongside v1; additive optional fields are allowed in v1 and recorded in this file's change log.

## Change log

- 2026-11-27 — initial v1 contract.
- 2026-12-07: spec 014 (end-of-game moments): `GET /games/:id/summary`; `committedAt` on games; `bestContact`, `lastUploadAt`, `fleetDestroyedAt`, `destroyedBy` on `/me/games/:id`. See specs/014-end-of-game-moments/contracts/api-changes.md.
- 2026-12-10: spec 016 (battle certificates): `GET /games/:id/certificates/:callsign` and `GET /me/certificates`; hidden-information rule for certificates. See specs/016-battle-certificates/contracts/api-changes.md.
- 2026-12-11: spec 017 (fog): `GameDetail.rules` is a `PublicGameRules` (`mask` null while fogged); new `GameDetail.fog`; `rules.fog`; cell state `fired`; nullable `PlayerCounters` fields; `LeaderboardResponse.fogged` and `entries[].shotsFired`, with nullable leaderboard fields; `rebuild` `score` may be null; `/me/export` leaves out thick-fog months. See specs/017-fog-of-war/contracts/api-changes.md.
- 2026-12-12: spec 018 (fog handicaps): `/me/games/:id`, its rebuild and `/me/export` follow the player's effective fog (the stronger of the month's fog and their handicap, until finalisation), and `/me/games/:id` gains `handicap`; `/auth/me` `principal` gains `fogHandicap` (optional in the shared type, since radio-kit builds the principal); leaderboard `entries[].handicap`, and in a live month thick-handicapped players' entries have `rank` and every result null, after the ranked entries, which are ranked without them; `/games/:id/players/:callsign` and `/games/:id/certificates/:callsign` gain `handicap` (the snapshot at finalisation). No new error code. See specs/018-player-fog-handicap/contracts/api-changes.md.
- 2026-12-12: spec 018 follow-up: `/auth/me` `principal` gains `fogHandicapSince` (ISO UTC or null), when the current handicap was set.
- 2026-12-14: spec 019 (mode groups): rules may carry `modeChoice` (the mode groups `phone` and `digital` and named modes); `modes` lists may hold up to 200 modes; in `rulesChanges`, a modes entry's `from`/`to` may contain group tokens and, when a group is involved, `fromModes`/`toModes` give the exact modes before and after. Rules version 1.7.0. No new error code. See specs/019-mode-groups/contracts/api-changes.md.
- 2027-01-02: spec 020 (organiser area): routes under `/organiser`, which answer 404 to everyone but active organisers; `ORGANISER_REFUSED` (409); `/auth/me` `principal.organiser` and `/me/export` `player.organiser`, both for organisers only. See specs/020-organiser-area/contracts/api.md.
