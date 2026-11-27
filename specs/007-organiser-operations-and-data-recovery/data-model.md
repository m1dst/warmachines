# Data Model: Organiser Operations and Data Recovery

This feature adds **no tables**. It reads/writes tables owned by other features
(`migrations/0001_initial.sql`; see ARCHITECTURE §5) and defines three local artefacts: the backup
manifest, the `.wmbak` container and the admin command catalogue, plus the audit event contract.

## 1. Audit event (`audit_log` row — schema owned by 004 data-model)

| Column | Value written by organiser commands |
|---|---|
| `id` | autoincrement |
| `at` | ISO-8601 UTC, millisecond precision |
| `actor` | `'organiser'` (CHECK allows `player`/`organiser`/`system`) |
| `event` | dotted name from the catalogue below |
| `player_id` | affected player, else NULL |
| `ip_hash` | NULL (CLI) |
| `details_json` | enumerated keys only: `operator` (≤ 64 chars: `WM_OPERATOR` env or OS account name), `note` (≤ 200, `--note`), plus the event-specific keys below. MUST NOT contain callsigns, keys, codes, verifiers, tokens, seeds, passphrases or raw ADIF |

Append-only; deleted only by retention (`retention.auditRetentionDays`, default 180, owned by 004).

**Event catalogue (organiser).** Events marked ✚ are additions to 004's list (its `event` column has no CHECK constraint; 004 data-model to be updated):

| Command | `event` | Event-specific `details_json` keys |
|---|---|---|
| `player suspend` / `unsuspend` | `player.suspended` / `player.reinstated` | `sessionsRevoked` |
| `player delete` | `player.deleted` | `qsosDeleted`, `openResultsDeleted` |
| `alias add` / `revoke` | `alias.approved` / `alias.revoked` | `aliasId` |
| `allowlist add` / `remove` | `allowlist.changed` | `op` (`add`\|`remove`), `count` |
| `registration mode` | `registration_mode.changed` | `from`, `to` |
| `leaderboard visibility` | ✚ `leaderboard_visibility.changed` | `from`, `to` |
| `recovery issue` | `recovery.issued` | `expiresAt`, `sessionsRevoked`, `priorCodesRevoked` |
| `sessions revoke` | ✚ `sessions.revoked` | `count` |
| `game prepare` | `game.created` (with `games.created_by='organiser'`) | `gameId` |
| `game regenerate` | `game.regenerated` | `gameId` |
| `game finalise` | `game.finalised` | `gameId`, `ranked`, `fleetRevealed` |
| `game rebuild` | ✚ `game.rebuilt` | `gameId`, `players`, `updated`, `skippedConcurrent`, `snapshotAt` |
| `game inspect --reveal` | ✚ `game.fleet_inspected` | `gameId` |
| `settings set` | ✚ `settings.changed` | `key`, `previousHash`, `newHash` |
| `retention apply --apply` | ✚ `retention.applied` | per-category counts |
| `npm run restore` | ✚ `restore.completed` (written into the restored DB) | `sourceCreatedAt`, `class` |
| `npm run restore --point-in-time` | ✚ `restore.point_in_time` | `timestamp`, `previousBookmark` |

## 2. Backup manifest (`backups/<base>.manifest.json`)

```jsonc
{
  "format": "war-machines-backup",
  "formatVersion": 1,
  "createdAt": "2026-11-27T10:15:00.000Z",
  "tool": { "name": "war-machines", "version": "1.0.0", "wrangler": "4.x.y" },
  "installationId": "sdarc-wm",           // from .wm/installation.json (or "local")
  "environment": "remote",                // "local" | "remote"
  "databaseName": "sdarc-wm-db",
  "file": "wm-sdarc-wm-remote-20261127T101500Z.wmbak",
  "bytes": 1234567,
  "sha256": "hex…",                       // of the file as stored (ciphertext if encrypted)
  "encrypted": true,
  "encryption": { "container": "wmbak/1", "cipher": "aes-256-gcm", "kdf": "scrypt", "N": 131072, "r": 8, "p": 1 },
  "migrations": { "applied": ["0001_initial.sql", "0002_…sql"], "latest": "0002_…sql" },
  "rowCounts": { "players": 42, "credentials": 45, "sessions": 60, "games": 12, "machines": 60,
                 "qsos": 51234, "imports": 300, "import_batches": 410, "game_results": 400,
                 "settings": 8, "registration_allowlist": 40, "player_aliases": 5,
                 "rate_limits": 12, "audit_log": 230, "d1_migrations": 2 }
}
```

Validation: `formatVersion` must equal a supported version; `sha256` must match file; for
encrypted files salt/iv are read from the container header (not the manifest). Base name pattern
`wm-<installationId>-<env>-<yyyymmddThhmmssZ>`; pre-restore backups use suffix `-prerestore`.

## 3. `.wmbak` container v1

| Offset | Length | Content |
|---|---|---|
| 0 | 6 | ASCII `WMBAK` + `0x01` |
| 6 | 2 | header length H (uint16 BE) |
| 8 | H | UTF-8 JSON `{"kdf":"scrypt","N":131072,"r":8,"p":1,"salt":"<b64 16B>","iv":"<b64 12B>"}` |
| 8+H | n | AES-256-GCM ciphertext of the SQL dump (AAD = bytes 0..8+H) |
| end−16 | 16 | GCM tag |

Errors: `BACKUP_BAD_MAGIC`, `BACKUP_UNSUPPORTED_VERSION`, `BACKUP_DECRYPT_FAILED` (wrong
passphrase or tampering — indistinguishable by design), `BACKUP_CHECKSUM_MISMATCH`.

## 4. Restore target classification

| Class | Condition | Allowed with |
|---|---|---|
| `empty` | no user tables | typed DB name |
| `schema-only` | user tables exist, all have 0 rows (`d1_migrations` ignored) | typed DB name (pre-restore backup taken) |
| `has-data` | any user table row | `--force-overwrite` + typed DB name + typed `OVERWRITE <db>` (pre-restore backup taken) |

User tables = `sqlite_master` type `table` excluding `sqlite_%`, `_cf_%`, `d1_migrations`.

## 5. Retention policy (setting `retention`; shape and defaults owned by 004)

```jsonc
{ "sessionPurgeDays": 30, "auditRetentionDays": 180, "qsoRetentionMonths": null }
```

| Category | Deleted when | Source of SQL |
|---|---|---|
| sessions | expired or revoked more than `sessionPurgeDays` ago | `retentionStatements(now, retention)` exported by `apps/worker/src/privacy/retention.ts` (004) |
| audit | `at` older than `auditRetentionDays` | same |
| rate limits | `expires_at` < now | same |
| QSOs (`qsoRetentionMonths`) | **never applied by the CLI** — refused with a warning if non-null, because purging QSOs of completed games breaks replayability (Constitution IV; analysis finding C1, escalated to 004) | — |

Never deleted by retention: players, live credentials, QSOs, `game_results`, games, machines.

## 6. Dispute report row

| Field | Notes |
|---|---|
| `section` | `consumed` \| `not_consumed` \| `excluded` |
| `index` | 1-based consumption index (consumed only) |
| `qsoAt`, `workedCallsign`, `band`, `mode`, `locator`, `stationCallsign`, `stationSource` | from `qsos` |
| `cell` | e.g. `B3`, or empty |
| `outcome` | `miss` \| `hit` \| `destroyed` \| `duplicate_square` \| `out_of_board` \| `missing_locator` \| `beyond_allowance` \| `excluded:<reason>` |
| `points`, `cumulativeScore` | integers (consumed only) |

Footer: stored vs recomputed totals and `match: true|false`. `destroyed` outcome names the machine
type only for completed+revealed games or with `--reveal` (audited).

## 7. Admin command catalogue

See [contracts/admin-cli.md](contracts/admin-cli.md). Safety classes: **R** read-only,
**M** mutating (audited), **D** destructive (audited + typed confirmation, FR-704).

| Command | Class | FR |
|---|---|---|
| `status` | R | FR-708 |
| `player list` | R | FR-709 |
| `player suspend` / `unsuspend` | M | FR-710 |
| `player delete` | D | FR-711 |
| `alias add` / `revoke` | M | FR-712 |
| `allowlist add` / `remove` / `list` | M/M/R | FR-713 |
| `registration mode` | M | FR-713 |
| `leaderboard visibility` | M | FR-713 |
| `recovery issue` | M | FR-714 |
| `sessions revoke` | M | FR-715 |
| `game list` / `inspect` (`--reveal` = D) | R | FR-716 |
| `game prepare` | M | FR-717 |
| `game regenerate` | D | FR-718 |
| `game finalise` | D | FR-719 |
| `game rebuild` | M | FR-720 |
| `game replay-verify` | R | FR-721 |
| `dispute` | R | FR-722 |
| `audit list` | R | FR-723 |
| `settings get` / `set` | R/M | FR-724 |
| `retention apply` | D | FR-725 |
| `npm run backup` | R (writes local files) | FR-726, FR-727 |
| `npm run restore` | D | FR-728–FR-731 |
