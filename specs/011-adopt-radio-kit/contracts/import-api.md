# Contract: War Machines import API on the kit's protocol (`/api/v1`)

Copied to `WarMachines/specs/011-adopt-radio-kit/contracts/import-api.md` in stage 0. That copy
supersedes the wire format in `WarMachines/specs/003-.../contracts/import-api.md`. The 003 file is
already behind War Machines' code: it says `gameIds`, where the code says `replaceGames`. It gains a
note pointing here.

**Normative types:** `@sdarc/radio-kit/imports` (`ImportBatchRequest`, `ImportBatchResponse`,
`ImportStatus`). War Machines adds only the limits, scope rule, record codes and game errors below.

**Unchanged:**
- the session cookie and same-origin checks (004);
- the error envelope;
- idempotency per (player, `importToken`, `batchIndex`);
- each batch is atomic;
- a replace takes effect when the last batch arrives.

## POST /api/v1/imports

**Request** (body ≤ 256 KiB):

| Field | Rule (War Machines) | Was |
|---|---|---|
| `importToken` | 8–64 letters, digits or hyphens; the page sends `imp-…` | unchanged rule |
| `batchIndex`, `batchCount` | `0 ≤ index < count ≤ 40` (`MAX_IMPORT_BATCHES`) | unchanged |
| `mode` | `merge` or `replace` | unchanged |
| `scopes` | replace only: 1–3 distinct month ids `YYYY-MM` (`isMonthId`); merge: none. A bad month id is `400 VALIDATION_FAILED`, `details.field = "scopes"` | `replaceGames` |
| `source` | optional file name, cleaned and at most 120 characters | new, optional |
| `records` | 1–500 (`MAX_IMPORT_RECORDS_PER_BATCH`) `QsoInput` objects, as today | unchanged |

**Response** `200`:

```ts
interface ImportBatchResponse {        // @sdarc/radio-kit/imports
  import: ImportStatus;
  batch: { index: number; accepted: number; duplicate: number; rejected: number; alreadyReceived: boolean };
  rejections: { index: number; code: string }[];   // code: a QsoRejectReason, or MALFORMED_RECORD
}
```

- **No per-game results.** The batch response no longer carries each game's new score; this was
  `results[]`. The upload page reads them after the last batch from `GET /api/v1/me/games/:id`,
  for each id in `import.affectedScopes`.
- **Refusals carry a `code`.** `rejections[].code` takes the values `reason` took: War Machines'
  `QsoRejectReason` values plus `MALFORMED_RECORD`.

**Errors** (codes unchanged):

| Code | Status | When |
|---|---|---|
| `VALIDATION_FAILED` | 400 | schema; `details.field` |
| `UNAUTHENTICATED` | 401 | (004) |
| `CSRF_REJECTED` | 403 | (004) |
| `ACCOUNT_SUSPENDED` | 403 | the player is suspended |
| `IMPORT_CONFLICT` | 409 | the token is reused with a different count, mode or scopes |
| `GAME_NOT_OPEN` | 409 | a replace names a month that isn't open |
| `PAYLOAD_TOO_LARGE` | 413 | the body is over 256 KiB. The hint uses the kit's generic wording (owner decision). |
| `RATE_LIMITED` | 429 | War Machines' 300 imports an hour per player; `Retry-After` |
| `QUOTA_EXCEEDED` | 503 | the platform's daily quota is exhausted. The hint uses the kit's generic wording. |
| `INTERNAL_ERROR` | 500 | unexpected |

Any War Machines error the code raises today and this table misses keeps its code and status. The
stage 2 tests list them from the code.

## GET /api/v1/imports/:id and GET /api/v1/me/imports

These return the kit's `ImportStatus` (one, or a list). It names the replaced months `scopes`, and
the months touched `affectedScopes`. They are stored, as today, in `replace_games_json` and
`affected_games_json`. Other players' imports are `404 NOT_FOUND`, as today.

## The upload page

- It sends through the kit's `sendImport`:
  - batch size 500;
  - retries as today (3 attempts; `Retry-After` capped at 60 s; otherwise 2ⁿ s);
  - resuming with `knownImportId`.
- After the last batch, it fetches `GET /me/games/:id` for each affected month. It shows the same
  results panel as today: score, unique shots, hits, Machines destroyed, consumed, remaining.
- Refusals are shown from `rejections[].code`, using the same messages as today's `reason` values.
