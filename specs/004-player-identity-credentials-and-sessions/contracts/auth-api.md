# Contract Excerpt: Authentication and Personal-Data API

**Feature**: 004-player-identity-credentials-and-sessions
**Canonical contract**: [`specs/006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md`](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md) (this file is an excerpt; if they differ, api-v1.md wins and this file must be corrected).
**TypeScript types**: `packages/shared/src/api.ts` (section `// auth` and `// me`). Error codes: `packages/shared/src/errors.ts`.

All routes are under `/api/v1`. All `POST` routes require the [cookie and CSRF contract](cookie-and-csrf.md). All responses here carry `Cache-Control: no-store`. Errors use the envelope `{ "error": { "code", "message", "details"? }, "requestId" }`.

## Shared shapes

```ts
type PlayerStatus = 'active' | 'suspended' | 'deleted';
interface PlayerSummary { id: number; callsign: string; displayName: string | null }
interface SessionInfo { expiresAt: string /* ISO-8601 UTC */ }
type AccessKey = string; // "WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
```

## POST `/auth/register` — public, rate-limited (`register`)

Request (≤ 4 KB):
```json
{ "callsign": "G4ABC", "displayName": "Alan", "turnstileToken": "…" }
```
`displayName` optional (1–40 printable chars); `turnstileToken` required iff Turnstile is configured (`GET /config` → `turnstileSiteKey` non-null).

`201 Created` + `Set-Cookie: __Host-wm_session=…`:
```json
{ "player": { "id": 17, "callsign": "G4ABC", "displayName": "Alan" },
  "accessKey": "WM-7K3Q-9XDM-2HFA-QW8R-T4NC-1ZPB-6V",
  "session": { "expiresAt": "2026-12-27T10:15:00Z" } }
```
Errors: `400 VALIDATION_FAILED` (`details.fields`), `403 REGISTRATION_CLOSED`, `403 NOT_ALLOWLISTED`, `403 TURNSTILE_FAILED`, `409 CALLSIGN_TAKEN`, `413 PAYLOAD_TOO_LARGE`, `403 CSRF_REJECTED`, `429 RATE_LIMITED`, `503 QUOTA_EXCEEDED`, `500 INTERNAL_ERROR`.

## POST `/auth/login` — public, rate-limited (`login-ip`, `login-call`, failures only)

Request: `{ "callsign": "g4abc", "accessKey": "wm 7k3q 9xdm 2hfa qw8r t4nc 1zpb 6v" }` (`callsign` may be an approved alias).

`200 OK` + `Set-Cookie`:
```json
{ "player": { "id": 17, "callsign": "G4ABC", "displayName": "Alan" },
  "session": { "expiresAt": "2026-12-27T10:15:00Z" } }
```
Errors: `400 VALIDATION_FAILED` (missing/oversized fields only), `401 INVALID_CREDENTIALS` (unknown callsign, deleted player, wrong or malformed key — identical body), `403 ACCOUNT_SUSPENDED` (correct key, suspended player), `403 CSRF_REJECTED`, `413 PAYLOAD_TOO_LARGE`, `429 RATE_LIMITED`, `503 QUOTA_EXCEEDED`.
Never issues a key; never creates a player.

## POST `/auth/recover` — public, rate-limited (`recover-ip`, `recover-call`)

Request: `{ "callsign": "G4ABC", "recoveryCode": "WR-…", "turnstileToken": "…" }`

`200 OK` + `Set-Cookie`:
```json
{ "player": { "id": 17, "callsign": "G4ABC", "displayName": "Alan" },
  "accessKey": "WM-…", "session": { "expiresAt": "…" } }
```
Errors: `401 RECOVERY_INVALID` (wrong/expired/used/superseded code or callsign mismatch — identical body), `403 ACCOUNT_SUSPENDED`, `403 TURNSTILE_FAILED`, `400 VALIDATION_FAILED`, `403 CSRF_REJECTED`, `429 RATE_LIMITED`, `503 QUOTA_EXCEEDED`.

## POST `/auth/logout` — session required

Request: `{}` or `{ "all": true }`.
`200 OK` + `Set-Cookie: __Host-wm_session=; Max-Age=0; …`:
```json
{ "ok": true, "sessionsRevoked": 3 }
```
Without a valid session: `401 UNAUTHENTICATED` (`details.reason`), and the response still carries the clearing `Set-Cookie` so a stale cookie is removed. Errors: `401 UNAUTHENTICATED`, `403 CSRF_REJECTED`.

## POST `/auth/rotate-key` — session required, rate-limited (`rotate`)

Request: `{ "currentAccessKey": "WM-…" }`
`200 OK`:
```json
{ "accessKey": "WM-…", "sessionsRevoked": 2, "session": { "expiresAt": "…" } }
```
The current session continues (same cookie). Errors: `401 UNAUTHENTICATED`, `401 INVALID_CREDENTIALS` (wrong current key), `403 CSRF_REJECTED`, `429 RATE_LIMITED`.

## GET `/auth/me` — session optional

`200 OK` always:
```json
{ "authenticated": true,
  "player": { "id": 17, "callsign": "G4ABC", "displayName": "Alan", "status": "active",
              "aliases": ["GB4WM"], "createdAt": "2026-11-27T10:15:00Z",
              "deletionRequestedAt": null },
  "session": { "expiresAt": "2026-12-27T10:15:00Z" } }
```
or `{ "authenticated": false, "reason": "missing" | "expired" | "revoked" }`.

## GET `/me/export` — session required

Query: `qsoCursor` (optional opaque string). `200 OK`, `Content-Disposition: attachment; filename="war-machines-G4ABC-2026-11-27.json"`:
```json
{ "format": "war-machines-export/v1", "exportedAt": "…",
  "player": { "id": 17, "callsign": "G4ABC", "displayName": "Alan", "status": "active",
              "createdAt": "…", "deletionRequestedAt": null },
  "aliases": [ { "callsign": "GB4WM", "status": "approved", "createdAt": "…", "revokedAt": null } ],
  "sessions": [ { "createdAt": "…", "expiresAt": "…", "lastSeenAt": "…", "revokedAt": null, "current": true } ],
  "imports": [ { "id": "…", "mode": "merge", "status": "completed", "createdAt": "…", "recordsInserted": 212 } ],
  "results": [ { "gameId": "2026-11", "score": 12, "hits": 7, "machinesDestroyed": 1, "consumed": 180, "finalRank": null } ],
  "qsos": [ { "gameId": "2026-11", "qsoAt": "…", "workedCallsign": "DL1ABC", "band": "20m", "mode": "FT8",
              "locator": "JO62", "stationCallsign": "G4ABC", "stationSource": "station_callsign" } ],
  "nextQsoCursor": null }
```
At most 5,000 QSOs per response; follow `nextQsoCursor`. Never contains verifiers, token hashes, ip hashes or other players' data. Errors: `401 UNAUTHENTICATED`, `400 VALIDATION_FAILED` (bad cursor).

## POST `/me/deletion-request` — session required

Request: `{ "confirmCallsign": "G4ABC" }` (must equal the player's callsign).
`202 Accepted`: `{ "deletionRequestedAt": "2026-11-27T11:00:00Z", "status": "pending" }` (idempotent: repeating returns the original timestamp).
Errors: `400 VALIDATION_FAILED` (confirmation mismatch), `401 UNAUTHENTICATED`, `403 CSRF_REJECTED`.

## GET `/me/deletion-request` — session required

`200 OK`: `{ "deletionRequestedAt": "…" | null, "status": "none" | "pending" }`.
