# Data Model: ADIF Parsing and Chronological Imports

Consistent with `docs/ARCHITECTURE.md` §5 and §7. DDL lives in `migrations/0001_initial.sql`
(consolidated view in `specs/004-player-identity-credentials-and-sessions/data-model.md`); the
columns below are this feature's requirements on that migration.

## Browser-side (not persisted)

### AdifRecord (`packages/adif-parser/src/types.ts`)

`{ index: number /* 1-based record number */, offset: number /* byte offset of record start */, fields: Record<UPPER_NAME, string> /* first occurrence wins */ }`.

### ParseIssue

`{ code: 'MALFORMED_TAG'|'INVALID_LENGTH'|'TRUNCATED_RECORD'|'DUPLICATE_FIELD'|'LENGTH_UNITS_CHARACTERS'|'MISSING_REQUIRED_FIELD'|'UNKNOWN_FIELDS', severity: 'error'|'warning'|'info', record: number|null, offset: number, message: string }`.

### ParseResult

`{ header: Record<string,string>, records: AdifRecord[] | (streamed), issues: ParseIssue[] /* ≤ 1,000 details */, issueCounts: Record<code, number>, stats: { bytes, records, unknownFieldNames: string[] /* ≤ 50 */ } }`.

### SelectedRecord (sent to server) — see contracts/adif-fields.md

`{ call, stationCallsign?, operator?, qsoDate, timeOn, mode, submode?, band?, freq?, gridsquare? }` — strings, each ≤ 64 chars.

### Preview

`{ totalRecords, issueCounts, firstIssues (≤20), perGame: { gameId, ft8Eligible, selected, leftOutByCap, locatorCoveragePct, potentialShots, outOfBoard, missingLocator }[], ignored: { invalid, notFt8, stationMismatch, otherPastMonth, futureMonth } }`.

## D1 tables

### `qsos`

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| player_id | INTEGER | NOT NULL FK `players(id)` |
| game_id | TEXT | NOT NULL FK `games(id)`, `YYYY-MM` |
| station_callsign | TEXT | NOT NULL, ≤ 20 |
| station_source | TEXT | NOT NULL CHECK IN (`station_callsign`,`operator`,`assumed`) |
| worked_callsign | TEXT | NOT NULL, ≤ 20 |
| qso_at | TEXT | NOT NULL, `YYYY-MM-DDTHH:MM:SSZ` |
| band | TEXT | NOT NULL (supported band) |
| mode | TEXT | NOT NULL CHECK = `FT8` |
| locator | TEXT | NULL, upper-case 4/6/8 |
| fingerprint | TEXT | NOT NULL; `UNIQUE(player_id, fingerprint)` |
| first_import_id | INTEGER | NOT NULL FK `imports(id)` |
| last_import_id | INTEGER | NOT NULL FK `imports(id)` |
| created_at | TEXT | NOT NULL |

Indexes: `(game_id, player_id, qso_at)`; `(player_id, game_id, last_import_id)`.

### `imports`

| Column | Type | Constraints |
|---|---|---|
| id | INTEGER | PK |
| player_id | INTEGER | NOT NULL FK |
| client_token | TEXT | NOT NULL UUID; `UNIQUE(player_id, client_token)` |
| mode | TEXT | CHECK IN (`merge`,`replace`) |
| game_ids_json | TEXT | JSON array of 1–2 `YYYY-MM` |
| batch_count | INTEGER | 1–10 |
| batches_received | INTEGER | 0–batch_count |
| status | TEXT | CHECK IN (`in_progress`,`completed`) |
| counts_json | TEXT | `{ received: {gameId:n}, inserted, duplicates, rejected: {reason:n} }` |
| created_at, completed_at | TEXT | completed_at NULL until all batches |

### `import_batches`

| Column | Type | Constraints |
|---|---|---|
| import_id | INTEGER | FK; PK `(import_id, batch_index)` |
| batch_index | INTEGER | 0 ≤ i < batch_count |
| player_id | INTEGER | NOT NULL |
| player_seq | INTEGER | NOT NULL; `UNIQUE(player_id, player_seq)` (concurrency guard) |
| payload_hash | TEXT | SHA-256 of canonical request body (excluding transport) |
| record_count | INTEGER | ≤ 500 |
| result_json | TEXT | stored `ImportBatchResponse` (counts only, no record content) |
| created_at | TEXT | |

### `game_results` (written here; shape from `001-…/data-model.md`)

Upserted per (game_id, player_id) with `recalculated_at`; `final_rank` untouched (006).

## State transitions

`Import`: `in_progress` —(all batch_count batches recorded)→ `completed`. Replace deletions happen exactly at this transition.
Browser `useImport`: `idle → parsing → preview → submitting → done`; `submitting → paused (UNAUTHENTICATED | RATE_LIMITED | network) → submitting`; any → `error` (non-retryable).

## Retention

No file or raw record storage. `imports`/`import_batches` contain counts and hashes only; retention/deletion policy is enforced by `007-organiser-operations-and-data-recovery`.
