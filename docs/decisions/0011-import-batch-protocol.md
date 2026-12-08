# ADR-0011: Idempotent JSON batch import protocol using json_each

- **Status:** Accepted; wire format superseded by [ADR-0020](0020-adopt-radio-kit.md) (radio-kit's import protocol: `scopes`, refusal `code`, no per-game results). The semantics below stand, except `replace` mode, withdrawn by [ADR-0024](0024-uploads-only-add.md).
- **Date:** 2026-11-27
- **Features:** [003-adif-parsing-and-chronological-imports](../../specs/003-adif-parsing-and-chronological-imports/spec.md)

## Context
Imports must be bounded, safe to retry, resumable, and must never duplicate contacts or awards.
They must fit D1 limits: 100 bound parameters per statement, 50 queries per invocation, 100 KB of
SQL text.

## Decision
`POST /api/v1/imports` accepts `{importToken, batchIndex, batchCount, mode, games?, records[≤500]}`
(≤ 256 KB). The server validates the records, then runs one `db.batch()` transaction that:
upserts the `imports` row (`UNIQUE(player_id, client_token)`); does `INSERT OR IGNORE` on the
`import_batches` row; and runs `INSERT … SELECT … FROM json_each(?1) … ON CONFLICT(player_id,
fingerprint) DO UPDATE SET last_import_id = excluded.last_import_id`. It then recomputes the
affected games and upserts `game_results`. In `replace` mode, completing the last batch deletes
the listed games' QSOs whose `last_import_id` differs. Responses carry per-batch counters, and
`GET /imports/:id` reports progress so clients can resume missing batches.

## Alternatives
- **One request per QSO**: uses up the request quota and adds latency.
- **Multi-row VALUES inserts**: the 100-parameter cap allows only about 10 rows per statement.

## Consequences
- A retried batch changes nothing except counters; awards are always recomputed from scratch.
- Corrections require the explicit `replace` mode. (Superseded by [ADR-0024](0024-uploads-only-add.md): War Machines refuses `replace`; organisers correct logs.)
