# Research: ADIF Parsing and Chronological Imports

Related ADRs: [0003 browser-side ADIF parsing](../../docs/decisions/0003-browser-side-adif-parsing.md),
[0011 import batch protocol](../../docs/decisions/0011-import-batch-protocol.md),
[0012 game lifecycle and grace period](../../docs/decisions/0012-game-lifecycle-and-grace-period.md),
[0002 D1 persistence](../../docs/decisions/0002-d1-persistence.md),
[0009 minimal dependencies](../../docs/decisions/0009-minimal-dependencies.md),
[0005 deterministic game replay](../../docs/decisions/0005-deterministic-game-replay.md).

## R1 — Byte-level streaming tokenizer

- **Decision**: Operate on `Uint8Array` chunks (1 MiB via `Blob.slice().arrayBuffer()`), state machine: `TEXT → TAG_NAME → TAG_LEN → TAG_TYPE → DATA(n bytes)`. Header detection: skip BOM; if first byte ≠ `<`, header until `<EOH>`. Field data decoded per field with `TextDecoder('utf-8', { fatal: false })`.
- **Rationale**: ADIF is length-delimited; line splitting breaks multi-line values. Byte-level parsing gives exact UTF-8 byte semantics and constant memory per chunk.
- **Alternatives**: Regex over the whole decoded string (memory ×2–4 for 50 MB, wrong for byte lengths); third-party ADIF libraries (few maintained, most line-based or Node-only).

## R2 — Length units (bytes vs characters)

- **Decision**: ADIF 3.1 defines ADI lengths in characters of an ASCII-oriented format; real loggers writing UTF-8 vary. Read `n` bytes first; plausibility = the following content (after optional whitespace/text) reaches `<` or EOF before any `>` without `<`. If implausible and the field contains non-ASCII bytes, retry with `n` code points; if plausible, use it and emit `LENGTH_UNITS_CHARACTERS` (warning, once per file + count).
- **Rationale**: Keeps every record after a UTF-8 `NAME`/`COMMENT` intact (US1 scenario 4). Needed fields are ASCII, so either reading yields correct values for them.

## R3 — Error recovery policy

- **Decision**: Issues: `MALFORMED_TAG`, `INVALID_LENGTH`, `TRUNCATED_RECORD`, `DUPLICATE_FIELD` (warning), `LENGTH_UNITS_CHARACTERS` (warning), `MISSING_REQUIRED_FIELD` (extraction), `UNKNOWN_FIELDS` (info count). Recovery: resync at next `<`. Truncated final record discarded. Hard cap: 300,000 records and 1,000 stored issue details (counts continue).
- **Rationale**: Graceful, bounded, never throws (FR-305/306); fuzz-tested (SC-303).

## R4 — Off-main-thread parsing and progress

- **Decision**: Module Web Worker (`new Worker(new URL('./adif.worker.ts', import.meta.url), { type: 'module' })`, bundled by Vite 8). Worker posts `progress` every chunk (≤ 1 MiB ⇒ ≫ 1/s), supports `cancel`. Output to main thread: compact selected records + preview stats only.
- **Alternatives**: Main-thread parsing with `setTimeout` yields (janky on mobile); WASM parser (dependency, build complexity).

## R5 — Client selection (earliest N) and its limits

- **Decision**: Classify each record with `normaliseQso` (identity: `/auth/me` callsign + approved aliases; for a first-time member the typed callsign), map to open game by `qsoAt` using `openGames` from `GET /api/v1/games/current` (contract owned by `006-…`), `dedupeQsos`, then `selectConsumed(…, qsoAllowance)` per game. Send raw 10-field records for the selected ones (server re-normalises).
- **Rationale**: Bounds payloads (≤ allowance per game per upload); because client and server use the same shared code and identity, the union of per-upload earliest-N sets contains the server's global earliest N. If the alias list changes between upload and processing, the server may receive fewer eligible contacts than exist in the log; re-uploading fixes it (documented in member help).
- **Alternatives**: Send all month FT8 contacts (unbounded batches); server-side cap only (wastes requests).

## R6 — Batch processing algorithm (Worker)

1. Session + origin check + rate limit (004 middleware). Reject body > 256 KB (`PAYLOAD_TOO_LARGE`) before JSON parse (stream length check).
2. Schema validation (`VALIDATION_FAILED` with path). `records.length ≤ 500` (`BATCH_TOO_LARGE`), `batchCount ≤ 10`, `batchIndex < batchCount`, `gameIds` 1–2 distinct `YYYY-MM`.
3. `INSERT … ON CONFLICT(player_id, client_token) DO NOTHING` then `SELECT` import; metadata mismatch → `IMPORT_TOKEN_CONFLICT`.
4. Existing `(import_id, batch_index)`? same `payload_hash` → return stored `result_json`; else `BATCH_CONFLICT`.
5. Resolve target games (lazy creation of the current game via 006's `ensureGame`); closed/completed → for replace `GAME_CLOSED` (whole batch); for merge per-record rejection.
6. Re-normalise each record (`normaliseQso` + game window); reasons per FR-316/318.
7. Per-game import counters (`imports.counts_json.received[gameId]`) + accepted ≤ `qsoAllowance` else `IMPORT_LIMIT_EXCEEDED`.
8. Read `MAX(player_seq)` for the member, member's stored contacts for each affected game, and each game's rules + machines (≤ 2 games).
9. Merge in memory (`mergeDuplicate` by fingerprint), compute `computePlayerResult`. If this batch completes a replace import, the contact set = stored rows whose `last_import_id` = this import ∪ this batch.
10. One `db.batch()`: upsert contacts (`INSERT INTO qsos (…) SELECT … FROM json_each(?1) WHERE 1 ON CONFLICT(player_id, fingerprint) DO UPDATE SET last_import_id = excluded.last_import_id, locator = <preferLocator CASE>, station_callsign/station_source = <precedence CASE>`); replace-final: `DELETE FROM qsos WHERE player_id = ? AND game_id IN (SELECT value FROM json_each(?)) AND last_import_id <> ?`; upsert `game_results` per game; `INSERT INTO import_batches (…, player_seq = max+1)`; update `imports` counters/status.
11. `UNIQUE(player_id, player_seq)` violation ⇒ transaction rolled back ⇒ `409 CONCURRENT_IMPORT` (client retries; steps are idempotent).

- **Query budget**: ≈ 2 (session) + 1–2 (rate limit) + 2 (import) + 1 (batch) + 1–2 (games) + 1 (seq) + ≤ 2 (contacts) + ≤ 2 (machines) + 1 (batch write) ≈ 15 ≤ 50.
- **CPU**: normalising 500 records + 2 recomputes of ≤ 5,000 contacts ≈ 3–6 ms (to be measured; SC tracked in `008`/`FREE_TIER_BUDGET.md`).

## R7 — Duplicate-count reporting

- **Decision**: `inserted` = accepted fingerprints not present in the pre-read stored set (step 8) and not repeated earlier in the batch; `duplicates` = accepted − inserted. No reliance on D1 `changes` (upsert counts updates).

## R8 — Replace semantics

- **Decision**: Deletion only when all `batch_count` batches are recorded (counted in the same transaction as the last one), scoped to `gameIds` that are still open; `last_import_id` marks rows seen by this import (set on insert and on conflict).
- **Alternatives**: Delete-then-insert on first batch (data loss if interrupted).

## R9 — Error codes and HTTP statuses

| Code | HTTP | Retry |
|---|---|---|
| VALIDATION_FAILED | 400 | no |
| UNAUTHENTICATED (`details.reason` missing/expired/revoked, 004) | 401 | after sign-in (resume) |
| ACCOUNT_SUSPENDED | 403 | no |
| CSRF_REJECTED (004) | 403 | no |
| IMPORT_TOKEN_CONFLICT / BATCH_CONFLICT | 409 | new import |
| CONCURRENT_IMPORT | 409 | automatic, backoff 250 ms × 2ⁿ, max 5 |
| GAME_CLOSED | 409 | no |
| PAYLOAD_TOO_LARGE / BATCH_TOO_LARGE | 413 | client bug; rebatch |
| IMPORT_LIMIT_EXCEEDED | 422 | no |
| RATE_LIMITED | 429 + `Retry-After` | after delay |
| QUOTA_EXCEEDED | 503 | after daily reset (00:00 UTC) |
| INTERNAL_ERROR | 500 | retry once |

`QUOTA_EXCEEDED` is mapped from D1/Workers limit errors (D1 error messages containing exceeded-limit indicators) by a central error mapper.

## R10 — Resume

- **Decision**: Selected records stay in memory in the tab; `sessionStorage['wm.import']` keeps `{ importToken, batchCount, nextBatch, mode, gameIds }`. On `UNAUTHENTICATED` the page pauses, shows sign-in, and on success resumes from `nextBatch` (or from 0 — idempotent). A page reload loses records; the member reselects the file and a new import starts (still idempotent at contact level).

## R11 — Rate limits

- **Decision**: Use 004's `rateLimit` helper (`apps/worker/src/auth/rateLimit.ts`) with scope `import`: 60 batches per member per 10 minutes (contracts/cookie-and-csrf.md §4 of feature 004). No separate per-IP import limit: imports require a session, and registration/login are IP-limited by 004.
