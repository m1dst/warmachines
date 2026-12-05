# Contract: Import API (`/api/v1`)

> **Superseded wire format.** Since spec 011 (ADR-0020) the import API is radio-kit's protocol: see
> [011-adopt-radio-kit/contracts/import-api.md](../../011-adopt-radio-kit/contracts/import-api.md).
> This file already differed from the code before then (`gameIds` here, `replaceGames` in the code).

Types live in `packages/shared/src/api.ts`; error codes in `packages/shared/src/errors.ts`.
All routes require a member session cookie (`__Host-wm_session`); `POST` additionally requires
`Content-Type: application/json` and a same-origin `Origin` header (`004-player-identity-credentials-and-sessions`).
Error envelope (ARCHITECTURE §8): `{ "error": { "code": "UPPER_SNAKE", "message": "…", "details"?: {} }, "requestId": "…" }`.

## POST /api/v1/imports

Submit one batch. Body ≤ 256 KB.

```ts
interface ImportBatchRequest {
  importToken: string;            // UUID v4, constant for all batches of one import
  batchIndex: number;             // 0 ≤ batchIndex < batchCount
  batchCount: number;             // 1–10
  mode: 'merge' | 'replace';
  gameIds: string[];              // 1–2 distinct "YYYY-MM"; scope of replace; records outside → GAME_NOT_LISTED
  client?: { parserVersion: string; app: string }; // diagnostics only, ≤ 64 chars each
  records: ImportRecord[];        // 1–500 (see adif-fields.md)
}
interface ImportRecord {
  call: string; qsoDate: string; timeOn: string; mode: string;
  stationCallsign?: string; operator?: string; submode?: string;
  band?: string; freq?: string; gridsquare?: string;   // every string ≤ 64 chars
}
```

`200 OK`:

```ts
interface ImportBatchResponse {
  importId: number;
  batchIndex: number;
  replayed: boolean;                       // true when a recorded batch was re-sent
  importStatus: 'in_progress' | 'completed';
  batchesReceived: number; batchCount: number;
  received: number; inserted: number; duplicates: number;
  rejected: Partial<Record<RecordRejection, number>>;
  rejectedExamples: { index: number; reason: RecordRejection }[];   // ≤ 20, index into records[]
  deleted?: number;                         // replace mode, on completion
  games: {
    gameId: string; score: number; uniqueShots: number; hits: number; machinesDestroyed: number;
    consumed: number; remaining: number; eligibleTotal: number;
  }[];
}
type RecordRejection = 'NOT_FT8' | 'INVALID_CALL' | 'INVALID_DATETIME' | 'INVALID_BAND'
  | 'STATION_MISMATCH' | 'FUTURE_MONTH' | 'GAME_CLOSED' | 'GAME_NOT_LISTED';
```

Errors:

| Code | HTTP | When |
|---|---|---|
| VALIDATION_FAILED | 400 | schema violation; `details.path` |
| UNAUTHENTICATED | 401 | no/expired/revoked session; `details.reason` = `missing`\|`expired`\|`revoked` (defined by 004) |
| CSRF_REJECTED | 403 | content-type/origin check failed (defined by 004) |
| ACCOUNT_SUSPENDED | 403 | player suspended |
| IMPORT_TOKEN_CONFLICT | 409 | token reused with different batchCount/mode/gameIds |
| BATCH_CONFLICT | 409 | same token+index, different payload hash |
| CONCURRENT_IMPORT | 409 | another batch for this member committed concurrently; retry same batch |
| GAME_CLOSED | 409 | `mode=replace` and a listed game is closed/completed |
| PAYLOAD_TOO_LARGE | 413 | body > 256 KB |
| BATCH_TOO_LARGE | 413 | > 500 records |
| IMPORT_LIMIT_EXCEEDED | 422 | import's records for a game would exceed its `qsoAllowance`; `details.gameId` |
| RATE_LIMITED | 429 | `Retry-After` header + `details.retryAfterSeconds` |
| QUOTA_EXCEEDED | 503 | platform daily quota exhausted; `details.resetsAt` (next 00:00 UTC) |
| INTERNAL_ERROR | 500 | unexpected; no internals in message |

Guarantees: idempotent per (member, importToken, batchIndex); atomic per batch; no raw record content in logs or storage beyond normalised `qsos` columns.

## GET /api/v1/imports/:id

Own imports only (`404 NOT_FOUND` otherwise).

```ts
interface ImportStatus {
  importId: number; mode: 'merge'|'replace'; gameIds: string[];
  status: 'in_progress'|'completed'; batchCount: number; batchesReceived: number; receivedBatchIndexes: number[];
  counts: { received: number; inserted: number; duplicates: number; rejected: Partial<Record<RecordRejection, number>>; deleted?: number };
  createdAt: string; completedAt: string | null;
}
```

## GET /api/v1/me/imports

`{ imports: ImportListItem[] }` — newest first, max 50; `ImportListItem = Pick<ImportStatus, 'importId'|'mode'|'gameIds'|'status'|'counts'|'createdAt'|'completedAt'>`.

## Dependencies on other contracts

- `GET /api/v1/auth/me` → `{ callsign: string; aliases: string[] /* approved */ } | null` (004) — identity for client-side classification.
- `GET /api/v1/games/current` → must include `openGames: { id: string; startsAt: string; endsAt: string; submissionClosesAt: string; qsoAllowance: number }[]` (006) — open months and caps for client-side selection.
