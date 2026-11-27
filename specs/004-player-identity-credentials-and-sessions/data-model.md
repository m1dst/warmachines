# Data Model: War Machines D1 Schema (whole project)

**Owner**: 004-player-identity-credentials-and-sessions | **Date**: 2026-11-27
**Authoritative DDL**: `migrations/0001_initial.sql` (must match this document exactly).
**Referenced by**: 001-game-engine-maidenhead-and-scoring, 002-fleet-generation-and-deployment-eligibility, 003-adif-parsing-and-chronological-imports, 005-game-board-and-member-experience, 006-leaderboards-history-and-game-lifecycle, 007-organiser-operations-and-data-recovery, 008-cloudflare-bootstrap-and-github-cicd.

## Conventions

- **Timestamps**: `TEXT` `YYYY-MM-DDTHH:MM:SSZ` (UTC, second precision). Written as `ts` below. Comparisons are lexicographic (research R9).
- **Booleans**: `INTEGER` `CHECK (x IN (0,1))`.
- **JSON**: `TEXT` with `CHECK (json_valid(x))`.
- **Callsigns**: upper-case base callsigns (normalisation owned by 003); `CHECK (x = upper(x))`.
- **Hashes/verifiers**: `TEXT` `sha256:<64 lowercase hex>`; `CHECK (x GLOB 'sha256:*' AND length(x) = 71)`.
- **Foreign keys**: declared, no `ON DELETE CASCADE`; deletion order is explicit (see [Deletion processing](#deletion-processing)).
- **Secrets column marker**: 🔒 = never returned by any public or player API before permitted reveal (Constitution V/VI).

## Entity overview

```mermaid
erDiagram
  players ||--o{ player_aliases : "has"
  players ||--o{ credentials : "has"
  players ||--o{ sessions : "has"
  players ||--o{ imports : "uploads"
  imports ||--o{ import_batches : "in batches"
  players ||--o{ qsos : "logs"
  imports ||--o{ qsos : "first/last import"
  games ||--o{ machines : "hides"
  games ||--o{ qsos : "counts"
  games ||--o{ game_results : "ranks"
  players ||--o{ game_results : "scores"
  players |o--o{ audit_log : "actor"
  registration_allowlist { text callsign PK }
  settings { text key PK }
  rate_limits { text bucket PK }
  activity_cache { text square PK }
```

`registration_allowlist`, `settings`, `rate_limits` and `activity_cache` stand alone (no foreign keys).

## Tables

### `players`

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `callsign` | TEXT | NOT NULL UNIQUE; `CHECK (length(callsign) BETWEEN 3 AND 20 AND callsign = upper(callsign))`; anonymised to `DELETED-<id>` on deletion |
| `display_name` | TEXT | NULL; `CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 40)` |
| `status` | TEXT | NOT NULL DEFAULT `'active'`; `CHECK (status IN ('active','suspended','deleted'))` |
| `created_at` | ts | NOT NULL |
| `updated_at` | ts | NOT NULL |
| `suspended_at` | ts | NULL |
| `deletion_requested_at` | ts | NULL |
| `deleted_at` | ts | NULL; `CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))` |

Indexes: `players_status_idx (status)`.

**State transitions**

```mermaid
stateDiagram-v2
  [*] --> active: registers
  active --> suspended: organiser suspend
  suspended --> active: organiser reinstate
  active --> deleted: organiser delete
  suspended --> deleted: organiser delete (processes request)
  deleted --> [*]
  note right of deleted: terminal
```
Side-effects: → `suspended` revokes all sessions (`revoked_reason='suspended'`); → `deleted` per [Deletion processing](#deletion-processing). `deletion_requested_at` may be set in `active` or `suspended` by the player (`POST /me/deletion-request`) and does not change `status`.

### `player_aliases`

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `callsign` | TEXT | NOT NULL UNIQUE; upper-case base callsign, 3–20 chars |
| `status` | TEXT | NOT NULL DEFAULT `'approved'`; `CHECK (status IN ('approved','revoked'))` |
| `note` | TEXT | NULL; ≤ 200 chars |
| `created_at` | ts | NOT NULL |
| `revoked_at` | ts | NULL; `CHECK ((status = 'revoked') = (revoked_at IS NOT NULL))` |

Indexes: `player_aliases_player_idx (player_id)`.
Rules: an alias MUST NOT equal any `players.callsign` (enforced in the organiser CLI transaction and by the registration conditional insert, research R5). `UNIQUE(callsign)` covers revoked rows; re-assigning a revoked alias to another player requires the CLI to delete the revoked row first (audited).
Transitions: `approved → revoked` (organiser); `revoked → approved` (organiser, same player only).

### `registration_allowlist`

| Column | Type | Constraints |
|---|---|---|
| `callsign` | TEXT | PRIMARY KEY; upper-case base callsign |
| `note` | TEXT | NULL; ≤ 200 chars |
| `added_at` | ts | NOT NULL |

### `credentials` 🔒

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `kind` | TEXT | NOT NULL; `CHECK (kind IN ('access_key','recovery_code'))` |
| `verifier` | TEXT | NOT NULL UNIQUE; `sha256:` format |
| `created_at` | ts | NOT NULL |
| `expires_at` | ts | NULL; `CHECK (kind <> 'recovery_code' OR expires_at IS NOT NULL)` |
| `used_at` | ts | NULL; `CHECK (kind = 'recovery_code' OR used_at IS NULL)` |
| `revoked_at` | ts | NULL |
| `revoked_reason` | TEXT | NULL; `CHECK (revoked_reason IS NULL OR revoked_reason IN ('rotated','recovered','superseded','organiser','deleted'))` |

Indexes:
- `credentials_live_access_key_uq` UNIQUE `(player_id) WHERE kind = 'access_key' AND revoked_at IS NULL` — at most one live key.
- `credentials_live_recovery_uq` UNIQUE `(player_id) WHERE kind = 'recovery_code' AND revoked_at IS NULL AND used_at IS NULL` — at most one live code.

Verifier: `sha256:` + hex(SHA-256(`war-machines/access-key/v1\0` ‖ normalisedKey)) or prefix `war-machines/recovery-code/v1\0` for codes (research R2).

**Access key lifecycle**: `live` (revoked_at NULL) → `revoked` (`rotated` by rotation | `recovered` by recovery redemption | `organiser` | `deleted`). Terminal.
**Recovery code lifecycle**: `live` (not used, not revoked, `now < expires_at`) → `used` (redeemed) | `revoked` (`superseded` by a newer code | `organiser` | `deleted`) | `expired` (derived: `now ≥ expires_at`). Terminal. Valid for redemption only while live.

### `sessions` 🔒 (`token_hash`)

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `token_hash` | TEXT | NOT NULL UNIQUE; `sha256:` of `war-machines/session/v1\0` ‖ token |
| `created_at` | ts | NOT NULL |
| `expires_at` | ts | NOT NULL (created_at + 30 days) |
| `last_seen_at` | ts | NOT NULL (updated at most hourly) |
| `revoked_at` | ts | NULL |
| `revoked_reason` | TEXT | NULL; `CHECK (revoked_reason IS NULL OR revoked_reason IN ('logout','logout_all','rotated','recovery','suspended','deleted'))` |

Indexes: `sessions_player_live_idx (player_id) WHERE revoked_at IS NULL`; `sessions_expires_idx (expires_at)`.
**Lifecycle**: `valid` → `revoked` (reason as above) | `expired` (derived: `now ≥ expires_at`). A session authenticates only if valid AND `players.status = 'active'`. Purged `sessionPurgeDays` (30) after expiry/revocation by the daily cron.

### `games` 🔒 (`fleet_seed` until reveal)

Owned semantically by 006; columns:

| Column | Type | Constraints |
|---|---|---|
| `id` | TEXT | PRIMARY KEY; `CHECK (id GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]' AND substr(id,6,2) BETWEEN '01' AND '12')` |
| `starts_at` | ts | NOT NULL (first day 00:00:00Z) |
| `ends_at` | ts | NOT NULL (next month first day 00:00:00Z) |
| `submission_closes_at` | ts | NOT NULL (`ends_at` + `submissionGraceDays` days) |
| `rules_json` | TEXT | NOT NULL; json_valid; immutable rules snapshot incl. region and mask (ARCHITECTURE §3.3) |
| `rules_hash` | TEXT | NOT NULL; `sha256:` of canonical `rules_json` |
| `rules_version` | TEXT | NOT NULL (semver) |
| `engine_version` | TEXT | NOT NULL (semver) |
| `region_id` | TEXT | NOT NULL |
| `mask_id` | TEXT | NOT NULL |
| `fleet_seed` | TEXT | NOT NULL; 32 lowercase hex (128 bits) 🔒 |
| `fleet_commitment` | TEXT | NOT NULL; `sha256:` of seed ‖ canonical layout (format owned by 002) |
| `created_at` | ts | NOT NULL |
| `created_by` | TEXT | NOT NULL; `CHECK (created_by IN ('cron','access','organiser'))` |
| `finalised_at` | ts | NULL |
| `fleet_revealed` | INTEGER | NOT NULL DEFAULT 0; boolean; `CHECK (fleet_revealed = 0 OR finalised_at IS NOT NULL)` |

Effective state (derived, never stored): `scheduled` if now < starts_at; `active` if starts_at ≤ now < ends_at; `closed` if now ≥ ends_at and finalised_at IS NULL; `completed` if finalised_at IS NOT NULL. Transition diagram: [006 data-model](../006-leaderboards-history-and-game-lifecycle/data-model.md).
Immutability: after insert, only `finalised_at` and `fleet_revealed` may change (once, together); fleet regeneration (organiser, 007) replaces `fleet_seed`, `fleet_commitment` and machines only while now < starts_at and no `qsos` reference the game.

### `machines` 🔒 (`cells_json` until reveal)

| Column | Type | Constraints |
|---|---|---|
| `game_id` | TEXT | NOT NULL REFERENCES `games(id)` |
| `ordinal` | INTEGER | NOT NULL; `CHECK (ordinal >= 0)`; order of rules `fleet[]` |
| `type` | TEXT | NOT NULL (e.g. `tank`) |
| `name` | TEXT | NOT NULL (e.g. `Tank`) |
| `length` | INTEGER | NOT NULL; `CHECK (length BETWEEN 1 AND 26)` |
| `cells_json` | TEXT | NOT NULL; json_valid; JSON array of row-major cell indices (0 = NW corner), length = `length` 🔒 |

Primary key `(game_id, ordinal)`.

### `qsos`

Semantics owned by 003 (normalisation, fingerprint) and 001 (eligibility).

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `game_id` | TEXT | NOT NULL REFERENCES `games(id)` |
| `fingerprint` | TEXT | NOT NULL; `STATIONBASE|WORKED|YYYYMMDDTHHMMSS|BAND|MODE` |
| `station_callsign` | TEXT | NULL (NULL when `station_source = 'assumed'`) |
| `station_source` | TEXT | NOT NULL; `CHECK (station_source IN ('station_callsign','operator','assumed'))` |
| `worked_callsign` | TEXT | NOT NULL; ≤ 20 chars |
| `qso_at` | ts | NOT NULL |
| `band` | TEXT | NOT NULL; lower-case ADIF band (e.g. `20m`) |
| `freq_mhz` | REAL | NULL |
| `mode` | TEXT | NOT NULL; `CHECK (mode = 'FT8')` |
| `locator` | TEXT | NULL; upper-case valid 4/6/8-char locator, NULL if missing or invalid |
| `locator_status` | TEXT | NOT NULL; `CHECK (locator_status IN ('valid','missing','invalid'))`; `CHECK ((locator_status = 'valid') = (locator IS NOT NULL))` |
| `first_import_id` | TEXT | NOT NULL REFERENCES `imports(id)` |
| `last_import_id` | TEXT | NOT NULL REFERENCES `imports(id)` |
| `created_at` | ts | NOT NULL |
| `updated_at` | ts | NOT NULL |

Constraints/indexes: `UNIQUE (player_id, fingerprint)`; `qsos_game_player_time_idx (game_id, player_id, qso_at)`; `qsos_player_last_import_idx (player_id, last_import_id)`.

### `imports`

Protocol owned by 003 (ADR-0011).

| Column | Type | Constraints |
|---|---|---|
| `id` | TEXT | PRIMARY KEY (server UUID) |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `client_token` | TEXT | NOT NULL (client UUID `importToken`) |
| `mode` | TEXT | NOT NULL; `CHECK (mode IN ('merge','replace'))` |
| `game_ids_json` | TEXT | NOT NULL; json_valid; array of `YYYY-MM` the import covers |
| `batch_count` | INTEGER | NOT NULL; `CHECK (batch_count BETWEEN 1 AND 200)` |
| `batches_received` | INTEGER | NOT NULL DEFAULT 0 |
| `status` | TEXT | NOT NULL DEFAULT `'in_progress'`; `CHECK (status IN ('in_progress','completed','failed'))` |
| `records_received` | INTEGER | NOT NULL DEFAULT 0 |
| `records_inserted` | INTEGER | NOT NULL DEFAULT 0 |
| `records_duplicate` | INTEGER | NOT NULL DEFAULT 0 |
| `records_rejected` | INTEGER | NOT NULL DEFAULT 0 |
| `records_deleted` | INTEGER | NOT NULL DEFAULT 0 (replace mode) |
| `errors_json` | TEXT | NOT NULL DEFAULT `'[]'`; json_valid; ≤ 50 entries `{batchIndex, index, code}` |
| `created_at` | ts | NOT NULL |
| `updated_at` | ts | NOT NULL |
| `completed_at` | ts | NULL |

Constraints/indexes: `UNIQUE (player_id, client_token)`; `imports_player_created_idx (player_id, created_at)`.
Lifecycle: `in_progress → completed` (all `batch_count` batches received) | `in_progress → failed` (server-side unrecoverable error; client restarts with a new token). Terminal.

### `import_batches`

| Column | Type | Constraints |
|---|---|---|
| `import_id` | TEXT | NOT NULL REFERENCES `imports(id)` |
| `batch_index` | INTEGER | NOT NULL; `CHECK (batch_index >= 0)` |
| `payload_hash` | TEXT | NOT NULL; `sha256:` of canonical batch records (retry with a different hash ⇒ `IMPORT_CONFLICT`) |
| `record_count` | INTEGER | NOT NULL; `CHECK (record_count BETWEEN 0 AND 500)` |
| `inserted` | INTEGER | NOT NULL |
| `duplicates` | INTEGER | NOT NULL |
| `rejected` | INTEGER | NOT NULL |
| `received_at` | ts | NOT NULL |
| `response_json` | TEXT | NOT NULL; json_valid; response replayed verbatim on idempotent retry |

Primary key `(import_id, batch_index)`.

### `game_results`

Rebuildable projection (Constitution III); computed by the engine (001) at each import/rebuild.

| Column | Type | Constraints |
|---|---|---|
| `game_id` | TEXT | NOT NULL REFERENCES `games(id)` |
| `player_id` | INTEGER | NOT NULL REFERENCES `players(id)` |
| `score` | INTEGER | NOT NULL DEFAULT 0 |
| `hits` | INTEGER | NOT NULL DEFAULT 0 |
| `machines_destroyed` | INTEGER | NOT NULL DEFAULT 0 |
| `unique_shots` | INTEGER | NOT NULL DEFAULT 0 |
| `consumed` | INTEGER | NOT NULL DEFAULT 0 (eligible FT8 QSOs counted against the allowance) |
| `eligible_total` | INTEGER | NOT NULL DEFAULT 0 |
| `remaining` | INTEGER | NOT NULL DEFAULT 0 (allowance − consumed) |
| `on_board_valid` | INTEGER | NOT NULL DEFAULT 0 (consumed with on-board locator = unique_shots + duplicate_square) |
| `duplicate_square` | INTEGER | NOT NULL DEFAULT 0 |
| `missing_locator` | INTEGER | NOT NULL DEFAULT 0 |
| `out_of_board` | INTEGER | NOT NULL DEFAULT 0 |
| `qsos_to_final_score` | INTEGER | NULL (1-based index of last score-changing consumed QSO) |
| `last_scoring_at` | ts | NULL |
| `achievements_json` | TEXT | NOT NULL DEFAULT `'[]'`; subset of `first_destroyed`,`three_destroyed`,`fleet_destroyed` |
| `shots_json` | TEXT | NOT NULL DEFAULT `'[]'`; ordered `[{cell, outcome:'hit'|'miss', qsoId, at}]` — only this player's own shots |
| `destroyed_json` | TEXT | NOT NULL DEFAULT `'[]'`; ordinals of machines this player destroyed |
| `rules_hash` | TEXT | NOT NULL (must equal `games.rules_hash`) |
| `engine_version` | TEXT | NOT NULL |
| `recalculated_at` | ts | NOT NULL |
| `final_rank` | INTEGER | NULL; set once at finalisation; NULL for players excluded from ranking |

Primary key `(game_id, player_id)`. Index `game_results_leaderboard_idx (game_id, score DESC, machines_destroyed DESC, hits DESC, qsos_to_final_score, last_scoring_at)`.
Immutability: rows of a game with `games.finalised_at IS NOT NULL` are never updated or deleted (deletion processing keeps them; see below).

### `settings`

| Column | Type | Constraints |
|---|---|---|
| `key` | TEXT | PRIMARY KEY |
| `value_json` | TEXT | NOT NULL; json_valid |
| `updated_at` | ts | NOT NULL |

Known keys (seeded by setup, 008; edited by organiser CLI, 007):

| Key | Type / allowed values | Default |
|---|---|---|
| `club_name` | string 1–80 | from setup |
| `registration_mode` | `"open"` \| `"allowlist"` \| `"closed"` | `"open"` |
| `leaderboard_visibility` | `"public"` \| `"members"` | `"public"` |
| `default_rules` | rules object (ARCHITECTURE §3.3 without region/mask) | `config/rules/default.json` |
| `active_region` | `RegionDefinition` | `central-europe-v1` |
| `active_mask` | `EligibilityMask` | from `config/masks/` |
| `retention` | `{sessionPurgeDays:int, auditRetentionDays:int, qsoRetentionMonths:int\|null}` | `{30,180,null}` |
| `privacy_contact` | string ≤ 200 or null | `null` |

### `rate_limits`

| Column | Type | Constraints |
|---|---|---|
| `bucket` | TEXT | NOT NULL; `sha256:` of `IP_HASH_SALT‖scope‖subject` |
| `window_start` | ts | NOT NULL |
| `count` | INTEGER | NOT NULL; `CHECK (count >= 1)` |
| `expires_at` | ts | NOT NULL (window end) |

Primary key `(bucket, window_start)`; index `rate_limits_expires_idx (expires_at)`.

### `audit_log`

| Column | Type | Constraints |
|---|---|---|
| `id` | INTEGER | PRIMARY KEY AUTOINCREMENT |
| `at` | ts | NOT NULL |
| `actor` | TEXT | NOT NULL; `CHECK (actor IN ('player','organiser','system'))` |
| `event` | TEXT | NOT NULL; dotted name, e.g. `player.registered`, `auth.login_failed`, `auth.key_rotated`, `auth.logout_all`, `recovery.issued`, `recovery.redeemed`, `player.suspended`, `player.reinstated`, `alias.approved`, `alias.revoked`, `allowlist.changed`, `registration_mode.changed`, `deletion.requested`, `player.deleted`, `game.created`, `game.finalised`, `game.regenerated` |
| `player_id` | INTEGER | NULL REFERENCES `players(id)` |
| `ip_hash` | TEXT | NULL; same hashing as rate limits (never raw IP) |
| `details_json` | TEXT | NOT NULL DEFAULT `'{}'`; json_valid; enumerated keys only, no callsigns or secrets |

Indexes: `audit_log_player_idx (player_id, at)`, `audit_log_event_idx (event, at)`. Purged after `auditRetentionDays` by the daily cron.

## Validation rules (from requirements)

| Rule | Source | Enforced in |
|---|---|---|
| Callsign normalised base, 3–20 chars, upper-case | FR-401 | `auth/registration.ts` + CHECK |
| Display name 1–40 printable chars | FR-401 | `auth/registration.ts` + CHECK |
| Unique callsign across players; alias collision refused | FR-403, FR-422 | UNIQUE + conditional insert |
| Key normalises to 26 Crockford symbols | FR-405, FR-409 | `auth/accessKey.ts` |
| One live access key / one live recovery code | FR-417, FR-418 | partial unique indexes |
| Recovery code `expires_at = created_at + 72h` | FR-418 | organiser CLI (007) + redemption check |
| Session `expires_at = created_at + 30d` | FR-413 | `auth/sessions.ts` |
| Auth body ≤ 4 KB | FR-427 | `http/json.ts` |

## Deletion processing

Run by 007's CLI in one transaction for player `P` (after `deletion_requested_at` is set and typed confirmation):

1. `DELETE FROM sessions WHERE player_id = P`; `DELETE FROM credentials WHERE player_id = P`; `DELETE FROM player_aliases WHERE player_id = P`.
2. `DELETE FROM game_results WHERE player_id = P AND game_id IN (SELECT id FROM games WHERE finalised_at IS NULL)`.
3. `DELETE FROM qsos WHERE player_id = P`; `DELETE FROM import_batches WHERE import_id IN (SELECT id FROM imports WHERE player_id = P)`; `DELETE FROM imports WHERE player_id = P`.
4. `UPDATE players SET callsign = 'DELETED-' || id, display_name = NULL, status = 'deleted', deleted_at = :now, updated_at = :now WHERE id = P`.
5. `INSERT INTO audit_log (…, event) VALUES (…, 'player.deleted')`.

Completed games' `game_results` rows remain (with `final_rank`), rendered as "Deleted player" because `players.status = 'deleted'`.
