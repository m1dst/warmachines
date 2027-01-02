# API contract: `/api/v1/organiser`

Delta to the [api-v1 contract](../../006-leaderboards-history-and-game-lifecycle/contracts/api-v1.md). All responses are JSON with `Cache-Control: no-store`.

## Who gets an answer

Anyone who is not a signed-in, active organiser gets, for **every** path and method at or below `/organiser`, the answer an unknown address gives: `404 NOT_FOUND`, "No such API endpoint", no cookie change. Organisers get the same 404 for wrong methods and unknown paths (research R6).

## Reading

### GET `/organiser/dashboard`

```json
{
  "attention": {
    "deletionRequests": { "count": 1, "accounts": [{ "id": 17, "callsign": "M0ABC", "at": "2027-01-01T10:00:00Z", "organiser": false }] },
    "noKey": { "count": 8, "accounts": [{ "id": 5, "callsign": "G0XYZ", "at": "2026-12-30T09:00:00Z" }] },
    "claims": { "count": 1, "accounts": [{ "id": 9, "callsign": "G1XYZ", "at": "2027-01-01T18:00:00Z" }] }
  },
  "currentGame": { "game": { }, "players": 11, "contacts": 840 },
  "actions": [{ "at": "...", "by": "M1ABC", "action": "player.suspended", "account": { "id": 9, "callsign": "G1XYZ" }, "gameId": null, "reason": "..." }]
}
```

Each attention group lists at most 50 accounts; `count` is the full number. `currentGame.game` is the public `GameDetail`. `by` is a callsign, `"Command line"` or `"Deleted player"`. `reason` is null when none was given or when it is withheld (research R5). `actions` has at most 20 entries.

### GET `/organiser/accounts?q=&status=&label=&page=`

| Parameter | Values |
|---|---|
| `q` | up to 12 of `A-Z 0-9 /`, any case; part of a callsign or approved alias |
| `status` | `active`, `suspended`, `deleted` |
| `label` | `organiser`, `no-key`, `deletion-requested`, `handicap` |
| `page` | from 1; 25 accounts a page, by callsign |

```json
{ "page": 1, "pageSize": 25, "total": 11,
  "accounts": [{ "id": 17, "callsign": "M0ABC", "status": "active", "createdAt": "...", "lastSeenAt": null,
                 "contactsCounted": 212, "organiser": false, "noKey": false, "deletionRequestedAt": null, "handicap": null }] }
```

A deleted account's `callsign` is `null`. Bad parameters: `400 VALIDATION_FAILED`.

### GET `/organiser/accounts/:id`

The summary fields, plus:

```json
{ "isSelf": false,
  "aliases": ["GB0ABC"],
  "accessKeySince": "...", "recoveryCodeExpiresAt": null, "signedInDevices": 2, "handicapSetAt": null,
  "stored": { "contacts": 230, "uploads": 6, "finalStandings": 1, "unfinishedResults": 1 },
  "uploads": [{ "at": "...", "received": 40, "accepted": 38, "duplicate": 2, "rejected": 0 }],
  "results": [{ "gameId": "2026-12", "rank": 3, "operators": 11, "score": 14 }],
  "history": [ ],
  "allowed": { "suspend": true, "restore": false, "signOut": true, "handicap": true, "recoveryCode": true, "delete": true, "makeOrganiser": true, "removeOrganiser": false },
  "handicapRemovalReveals": false }
```

`results` holds finalised months only. `uploads` and `history` hold the newest 50. `unfinishedResults` is a count only. `handicapRemovalReveals` is true when a thick handicap is hiding results in an open month. `allowed` is for display; the server checks again. Unknown id: 404.

### GET `/organiser/organisers`

```json
{ "organisers": [{ "id": 1, "callsign": "M1ABC", "status": "active", "grantedAt": "...", "grantedBy": "Command line", "isSelf": true }], "canStepDown": false }
```

## Changing

JSON bodies up to 16 KB. Checks run in this order: organiser (404), same origin (403 `CSRF_REJECTED`), body (400, 413, 415), 60 changes an hour (429), reason and other fields (400), the action's rules (409), own key (401 `INVALID_CREDENTIALS`, or 429).

| POST | Body (all need `reason`) | 200 |
|---|---|---|
| `/organiser/accounts/:id/suspend` | | `{ "account": { } }` |
| `/organiser/accounts/:id/restore` | | `{ "account": { } }` |
| `/organiser/accounts/:id/sign-out` | | `{ "account": { } }` |
| `/organiser/accounts/:id/handicap` | `handicap`: `fog`, `thick` or `null` | `{ "account": { } }` |
| `/organiser/accounts/:id/recovery-code` | `currentAccessKey` | `{ "account": { }, "recoveryCode": "WM-...", "expiresAt": "..." }` |
| `/organiser/accounts/:id/delete` | `currentAccessKey`, `confirm` (the callsign) | `{ "account": { } }` |
| `/organiser/organisers` | `currentAccessKey`, `callsign` | `{ "organisers": [ ] }` |
| `/organiser/organisers/:id/remove` | | `{ "organisers": [ ] }`, or `{ "organisers": null }` after giving up your own role |

`account` is the account as it is after the change.

### `409 ORGANISER_REFUSED`

`details.reason` names the case, and `message` says it in plain words:

| Reason | When |
|---|---|
| `self` | not allowed on your own account |
| `target_organiser` | remove the organiser role first |
| `unchanged` | already in that state (already suspended, same handicap, nobody signed in) |
| `not_active`, `not_suspended`, `deleted` | the account is not in the state the action needs |
| `not_registered`, `no_key`, `already_organiser`, `not_organiser` | adding or removing an organiser |
| `last_organiser` | use the command line |

## Changed elsewhere

- `GET /auth/me`: `principal.organiser: true` for active organisers. Absent for everyone else, so their response is unchanged.
- `GET /me/export`: `player.organiser` for organisers only.
