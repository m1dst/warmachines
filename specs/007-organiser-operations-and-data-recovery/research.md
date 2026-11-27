# Research: Organiser Operations and Data Recovery

Related ADRs: [0002-d1-persistence](../../docs/decisions/0002-d1-persistence.md),
[0004-authentication-and-recovery](../../docs/decisions/0004-authentication-and-recovery.md),
[0005-deterministic-game-replay](../../docs/decisions/0005-deterministic-game-replay.md),
[0008-deployment-ownership](../../docs/decisions/0008-deployment-ownership.md),
[0009-minimal-dependencies](../../docs/decisions/0009-minimal-dependencies.md),
[0012-game-lifecycle-and-grace-period](../../docs/decisions/0012-game-lifecycle-and-grace-period.md).

## R1 — Organiser authority and transport

- **Decision**: All organiser operations are local CLIs that call `wrangler d1 execute <db> --command|--file … --json` with `--local` or `--remote`. Authority = the Wrangler session (OAuth `wrangler login` or `CLOUDFLARE_API_TOKEN`) for the club's account.
- **Rationale**: No public attack surface, no bootstrap backdoor, no organiser credential in D1 (ADR-0004); works identically for local and remote; zero extra infrastructure.
- **Alternatives**: Admin API endpoints with organiser keys (new attack surface, auditing burden — rejected by ARCHITECTURE §1); D1 REST API with a stored token (extra secret on disk).

## R2 — Safe value encoding without bound parameters

- **Decision**: Statements are authored **parameterised** wherever possible by reusing the Worker's pure statement builders (`issueRecoveryStatements`, `deletePlayerStatements` in `apps/worker/src/auth/adminStatements.ts`; `retentionStatements` in `apps/worker/src/privacy/retention.ts` — all from 004), which return `{sql, params}[]`. `scripts/lib/inline-statements.ts` is the single place that turns them into literal SQL for `wrangler d1 execute`: a quote-aware tokenizer replaces each `?` with `sqlString()`/number/`NULL` (from `scripts/lib/sql.ts`, 008) and fails if placeholder and parameter counts differ. CLI-only statements follow the same pattern. Bulk values use one JSON literal: `WITH input AS (SELECT '<json>' AS j) … json_extract(input.j,'$.callsign')`. `sqlJson(value)` = `JSON.stringify` → reject `\u0000` → double `'`. Bulk writes use `json_each('<json array>')`. Statements are chunked so each stays < 90 KB (D1 limit 100 KB).
- **Rationale**: Statement structure cannot be altered by data; matches the Worker's `json_each(?)` bulk pattern (ARCHITECTURE §5), keeping SQL shapes reusable.
- **Alternatives**: Ad-hoc string interpolation (unsafe); D1 HTTP API params (extra token; see plan Complexity Tracking).

## R3 — Atomicity of CLI mutations

- **Decision**: Each command sends its mutation statements plus the audit insert as **one** `wrangler d1 execute --file <tmp.sql>`; D1 executes a multi-statement file as a single batch that is rolled back on error (verified for local D1 by integration test T008 — and re-checked against a dedicated test account before release, C-21 — which injects a failing final statement and asserts no partial change). Rebuild write-back is chunked (≤ 50 players per file); each chunk replaces whole player rows via `INSERT … ON CONFLICT(game_id, player_id) DO UPDATE … WHERE game_results.recalculated_at <= :snapshotAt`, so (a) a player row is never partially written and (b) rows refreshed by a concurrent import after the snapshot are skipped and reported. Re-running converges (idempotent).
- **Rationale**: D1 forbids explicit `BEGIN/COMMIT` in SQL; batch semantics provide the transaction. Per-player whole-row replacement satisfies FR-720 without a cross-chunk transaction.
- **Alternatives**: Single giant file for all players (risks the 100 KB statement / request limits); shadow table + swap (schema change, more moving parts).
- **Verification risk**: If a future Wrangler version stops wrapping `--file` in a batch, T008 fails and the fallback is the D1 HTTP `batch` API — recorded here so the failure is actionable.

## R4 — Reading data for local computation

- **Decision**: Keyset pagination (`WHERE (player_id, qso_at, id) > (…) ORDER BY … LIMIT 5000`) with `--json` output; QSOs fetched per game only. A full month for 250 players ≈ 60 k rows read — far below 5 M/day.
- **Alternatives**: `wrangler d1 export` then parse locally (heavier, blocks DB); `OFFSET` paging (quadratic reads).

## R5 — Local engine parity

- **Decision**: `rebuild`, `replay-verify`, `finalise` (pre-verify) and `dispute` call the same exported engine functions the Worker uses (`replayGame`, `computePlayerResult`, `rankPlayers`, `scorePlayer` from 001 and `generateFleet`, `checkFleetFeasible`, `canRegenerateFleet`, `fleetCommitment`, `verifyFleetCommitment` from 002; `generateSeed` from `packages/shared`) with the rules snapshot parsed from `games.rules_json`, never current settings. Output is compared field-by-field after canonical JSON serialisation.
- **Rationale**: Constitution III byte-identical results; ADR-0005.

## R6 — Backup format

- **Decision**: `wrangler d1 export <db> --remote|--local --output <tmp>.sql` (schema + data, includes `d1_migrations`). File name `wm-<installationId>-<env>-<UTC yyyymmddThhmmssZ>.sql` (or `.wmbak`) plus `<same>.manifest.json`. Row counts come from the dump itself (counting `INSERT INTO "<table>"` statements; d1 export emits one INSERT per row) so counts are consistent with the file even under concurrent writes.
- **Encryption (`--encrypt`)**: `.wmbak` = `magic "WMBAK\x01"` ‖ 2-byte header length (uint16 BE) ‖ JSON header `{kdf:"scrypt",N:131072,r:8,p:1,salt:b64(16B),iv:b64(12B)}` ‖ ciphertext ‖ 16-byte GCM tag; the header bytes are GCM additional authenticated data. Key = scrypt(passphrase, salt, 32, {N,r,p,maxmem:256 MiB}). Passphrase from TTY prompt (twice, min 12 chars) or `WM_BACKUP_PASSPHRASE`. Plaintext temp file written with mode 0600 in `backups/.tmp/` and deleted in a `finally` block.
- **Rationale**: Node built-ins only (ADR-0009); authenticated encryption detects tampering; header-in-AAD prevents parameter downgrade.
- **Alternatives**: `age`/`gpg` (external binaries, Windows friction); zip with password (weak crypto).

## R7 — Restore target classification and guard rails

- **Decision**: Query `sqlite_master` for user tables (excluding `sqlite_%`, `_cf_%`, `d1_migrations`): none → **empty**; tables but zero rows in every user table → **schema-only** (tables dropped then dump imported; pre-restore backup still taken); any row → **has-data** (requires `--force-overwrite` + typing `OVERWRITE <db-name>`). Before any change: (1) verify manifest checksum, (2) decrypt fully to temp, (3) record a Time Travel bookmark (remote only), (4) pre-restore backup. Drop order uses `PRAGMA defer_foreign_keys=TRUE`. After import: per-table `COUNT(*)` vs manifest, `wrangler d1 migrations list` for pending.
- **Alternatives**: Always require empty DB (forces resource deletion — conflicts with "never destroy resources"); import over existing tables (fails on `CREATE TABLE`).

## R8 — Point-in-time recovery

- **Decision**: `npm run restore -- --point-in-time <ISO-8601>` wraps `wrangler d1 time-travel info <db> --timestamp <t> --json` (shows bookmark) and `wrangler d1 time-travel restore <db> --timestamp <t>`, after printing the current bookmark (for undo) and typed confirmation. Refuses timestamps older than 7 days (Free plan; constant in `docs/FREE_TIER_BUDGET.md`) or in the future. Remote only.
- **Rationale**: Free, fast whole-database rollback; complements file backups (protects against mistakes between backups).

## R9 — Recovery codes

- **Decision**: Code generated locally with 004's `apps/worker/src/auth/accessKey.ts` (`WR-` format, 130 bits) and verifier from `apps/worker/src/auth/verifier.ts` (domain `war-machines/recovery-code/v1\0`); statements from `issueRecoveryStatements(callsign, verifier, now)` (supersede live code `'superseded'`, insert with `expires_at = now+72h`, revoke sessions `'recovery'`, audit `recovery.issued`) inlined into one batch. Code printed to stdout only, never to the audit log or `--json` file targets (with `--json` the code is emitted in the JSON on stdout only).
- **Rationale**: Single source of truth for formats (004); C-13.

## R10 — Player deletion (C-14)

- **Decision**: One batch from 004's `deletePlayerStatements(playerId, now)` (004 data-model §Deletion processing: sessions, credentials, aliases, non-completed `game_results`, QSOs, import batches, imports deleted; player row anonymised `DELETED-<id>`, `status='deleted'`, `deleted_at`; audit `player.deleted` with `player_id`, no callsign). Requires `deletion_requested_at` unless `--organiser-initiated` is passed (recorded in `details_json.organiserInitiated`). Completed `game_results` rows stay.
- **Consequence**: Completed games containing a deleted player are no longer fully replayable for that player; replay-verify reports "not replayable (deleted)" and verifies the others' ranks relative to retained standings.

## R11 — Retention

- **Decision**: Single policy owned by 004: the CLI uses `retentionStatements(now, retention)` exported from `apps/worker/src/privacy/retention.ts` (004 must expose the statement list that `purgeExpired()` executes; coordination item) and derives `COUNT(*)` dry-run queries from the same `WHERE` clauses. If `retention.qsoRetentionMonths` is non-null the CLI skips that category with a warning. Categories and defaults: see spec Assumptions. QSOs and `game_results` are deliberately **not** a retention category: Constitution IV requires completed games to remain replayable. (An earlier draft offered an optional completed-game QSO purge; removed during analysis, finding C1.)

## R12 — Actor label for audit

- **Decision**: `audit_log.actor = 'organiser'` (004 CHECK); operator label `details_json.operator = WM_OPERATOR env || os.userInfo().username`, truncated to 64 chars; documented so clubs can set `WM_OPERATOR` to a role name if they prefer not to record OS usernames.

## R13 — Restore test environment

- **Decision**: Integration test creates two temp persist dirs, applies migrations to the source, loads `tests/fixtures/ops/seed.sql`, runs `backup --env local`, runs `restore --env local --persist-to <dir2> --confirm <db>`, then (a) asserts that the restored live access-key verifier for each fixture player equals the access-key verifier of the fixture key computed by the same 004 `apps/worker/src/auth/verifier.ts` function the Worker's `/auth/login` uses, (b) runs `wrangler dev --local --persist-to <dir2>` and performs a real `POST /api/v1/auth/login` with one fixture key (expects 200), and (c) runs `admin game replay-verify --all` (expects exit 0).
- **Alternatives**: Vitest Workers pool with injected state (cannot load an arbitrary persist dir easily).
