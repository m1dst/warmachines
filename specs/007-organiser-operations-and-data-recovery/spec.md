# Feature Specification: Organiser Operations and Data Recovery

**Feature Branch**: `007-organiser-operations-and-data-recovery`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "Organiser command-line operations (no admin web UI; organiser authority = control of the club's hosting account): status; player list/suspend/unsuspend/delete; alias add/revoke; allowlist; registration mode; leaderboard visibility; lost-key recovery; session revocation; game list/inspect/prepare/regenerate/finalise/rebuild/replay-verify; settings with validation; retention; dispute investigation; audit log. Full backup with optional encryption and checksummed manifest; guarded restore with verification; point-in-time recovery; verified restore test. Operations, backup/restore and security documentation." (Master spec §8 Lost key, §11 privileged operations, §13 security tests, §14.)

## Clarifications

### Session 2026-11-27

- Q: When does a month stop accepting imports and become eligible for finalisation? → A: Imports for a month are accepted until month end + `submissionGraceDays` (default 3); afterwards the game is finalised and immutable (C-1).
- Q: How long is an organiser-issued recovery code valid and what does issuing it do? → A: Valid 72 hours, single use; issuing it revokes all of the player's sessions (C-13).
- Q: What does deleting a player do? → A: The player record is anonymised (callsign becomes `DELETED-<id>`); credentials, sessions, QSOs, imports and aliases are deleted; completed games' final standings are retained (C-14).
- Q: Does a backup need extra key material to be restored into a new environment? → A: No. The only application secrets are a random IP-hashing salt (loss is harmless: rate-limit buckets reset) and an optional bot-check secret; a backup restores fully into a new environment without them (C-19).
- Q: Are backups encrypted? → A: Plain SQL by default with a loud warning; an explicit encrypt option (passphrase via prompt or environment variable) produces an encrypted `.wmbak` file (AES-256-GCM, scrypt-derived key). Backups go to the gitignored `backups/` directory (C-20).
- Q: May this project's own development run these commands against a production account? → A: No, not without explicit owner authorisation; verification uses the local environment or a dedicated test account (C-21).
- Q: Where does a full-game rebuild run? → A: On the organiser's workstation with the same game engine, not inside the hosted runtime, to respect the per-request CPU limit (C-23).
- Q: Does an automated job also apply retention? → A: Yes, the single daily scheduled trigger (C-22) applies the same retention policy; the manual command applies the identical policy on demand.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Back up and restore the club's data (Priority: P1)

An organiser takes a full backup of the club installation to their workstation, optionally encrypted, and can later restore it — into the same environment after an incident or into a brand-new environment — with guard rails that prevent accidental overwrite and with automatic verification that players, credentials, games and QSOs all came back.

**Why this priority**: Without a proven backup and restore path every other operation is risky; it is the last line of defence for all members' data and an explicit master-spec acceptance criterion.

**Independent Test**: Seed a local environment with synthetic players, credentials, games and QSOs; back it up (plain and encrypted); restore into a fresh empty local environment; confirm row counts match the manifest and a seeded member can sign in with their original key.

**Acceptance Scenarios**:

1. **Given** a populated environment, **When** the organiser runs a backup, **Then** a backup file and a manifest (format version, timestamp, installation, database, environment, checksum, size, per-table row counts, migration level, encryption flag) are written to `backups/`, and a warning states that a plaintext backup contains credential verifiers and personal data.
2. **Given** the encrypt option and a passphrase, **When** a backup runs, **Then** only an encrypted `.wmbak` file is written (no plaintext copy remains) and the manifest records the key-derivation parameters but no secret.
3. **Given** an encrypted backup and a wrong passphrase or a modified file, **When** a restore is attempted, **Then** it is refused before the target is touched.
4. **Given** an empty target, **When** the organiser restores and types the target database name, **Then** the data is restored and row counts for players, credentials, games and QSOs (and every other table) match the manifest; the command exits successfully.
5. **Given** a target that already contains player data, **When** a restore is attempted without the force-overwrite option, **Then** it is refused; with the option, a second typed confirmation is required and a pre-restore backup of the target is written before anything is replaced.
6. **Given** a data-loss incident within the provider's point-in-time retention window, **When** the organiser requests a point-in-time restore for a timestamp, **Then** the current recovery bookmark is recorded first, a typed confirmation is required, and the environment is returned to that point.

---

### User Story 2 - Recover a member's lost key and administer player accounts (Priority: P2)

A member loses their access key. The organiser issues a one-time recovery code, which immediately signs the member out everywhere; the member redeems it (feature 004) and receives a new key with all QSOs and scores intact. The organiser can also list, suspend, unsuspend and (on request) delete players, and revoke a player's sessions after suspicious activity.

**Why this priority**: Lost keys are the most frequent support request in a key-based scheme, and the master spec requires recovery without reopening callsigns or erasing scores.

**Independent Test**: With a seeded player having QSOs and results, issue a recovery code, confirm all the player's sessions are revoked, results unchanged, and that the code is single-use and expires after 72 h.

**Acceptance Scenarios**:

1. **Given** an active player, **When** the organiser issues a recovery code, **Then** the code is displayed exactly once, is valid for 72 hours, all the player's sessions and any earlier unredeemed recovery codes are revoked, and QSOs, results and the player record are unchanged.
2. **Given** an unknown or deleted callsign, **When** recovery is requested, **Then** the command refuses and nothing changes.
3. **Given** an active player, **When** the organiser suspends them, **Then** all their sessions are revoked, they can no longer sign in or import, and their QSOs and results are retained; unsuspending restores the ability to sign in (sessions are not restored).
4. **Given** a deletion request, **When** the organiser deletes the player and types the callsign to confirm, **Then** the player record is anonymised to `DELETED-<id>`, credentials/sessions/QSOs/imports/aliases are removed, final standings of completed games are retained, results of not-yet-completed games for that player are removed, and no other player's results change.
5. **Given** a suspected compromise, **When** the organiser revokes a player's sessions, **Then** every session for that player is invalid at the next request.

---

### User Story 3 - Control registration, aliases and leaderboard visibility (Priority: P2)

The organiser switches registration between open first-claim, allowlist-only and closed; maintains the allowlist; approves or revokes a member's alias (contest/portable callsign); and chooses whether leaderboards are public or members-only.

**Why this priority**: Required for a trusted club trial (master spec §8 trust options) but useful only once players exist.

**Independent Test**: Set mode to allowlist, add one callsign, and confirm (via feature 004's registration endpoint) only that callsign can register; add an alias that collides with another player's callsign and confirm refusal.

**Acceptance Scenarios**:

1. **Given** any mode, **When** the organiser sets registration mode to `open`, `allowlist` or `closed`, **Then** the new mode is stored, audited and reported by `status`.
2. **Given** allowlist entries, **When** the organiser adds, removes or lists them, **Then** callsigns are normalised to base callsigns, duplicates are no-ops, and the list is shown sorted.
3. **Given** a player, **When** the organiser adds an alias that is not any player's callsign or another alias, **Then** the alias is approved; **When** it collides, **Then** the command refuses.
4. **Given** an approved alias, **When** it is revoked, **Then** future imports no longer match it and already accepted QSOs remain.
5. **Given** visibility `public`, **When** the organiser sets it to `members`, **Then** the setting is stored and audited.

---

### User Story 4 - Run and verify the monthly competition (Priority: P2)

The organiser lists and inspects games, prepares next month's game ahead of time, regenerates a fleet before a game starts if needed, finalises a month after the grace period, rebuilds all players' results with the authoritative engine on their workstation, and verifies by replay that stored results match a fresh recomputation.

**Why this priority**: The daily scheduled job normally does creation and finalisation; these commands are the manual override and the integrity proof required by the constitution's deterministic-replay principle.

**Independent Test**: In a local environment with a seeded month, deliberately corrupt one stored result, run replay-verify (non-zero exit, difference reported), run rebuild, run replay-verify again (zero differences).

**Acceptance Scenarios**:

1. **Given** no game for next month, **When** the organiser prepares it, **Then** a game with the current default rules and a fleet commitment exists; preparing again changes nothing.
2. **Given** a game that has not started and has no QSOs, **When** regenerate runs with typed confirmation, **Then** a new fleet and commitment are stored; **Given** a started game or one with QSOs, **Then** regenerate refuses.
3. **Given** a game whose submission window (month end + grace) has closed, **When** finalise runs, **Then** final ranks are stored, the fleet is revealed if the game's rules say so, and the game becomes immutable; **Given** an open submission window, **Then** finalise refuses.
4. **Given** a non-completed game, **When** rebuild runs, **Then** every participating player's result is recomputed locally and replaced as a whole; results refreshed by a concurrent import after the rebuild began are not overwritten; **Given** a completed game, **Then** rebuild refuses.
5. **Given** any game, **When** replay-verify runs, **Then** each player's recomputed result (and, for completed games, final rank and fleet commitment) is compared to stored values; differences are listed and the exit status is non-zero; players whose evidence was removed by a player deletion (C-14) are reported separately as not replayable.
6. **Given** an active game, **When** the organiser inspects it, **Then** the fleet layout is shown only with an explicit reveal option and typed confirmation, the reveal is audited, and the fleet seed is never shown.

---

### User Story 5 - Investigate a disputed result and review the audit trail (Priority: P3)

A member queries their score. The organiser produces the member's consumed QSO sequence for that month with each QSO's outcome and running score, plus the QSOs that were not counted and why, and reviews the audit log of organiser and security events.

**Why this priority**: Builds trust and supports reproducible audit evidence (master spec §14) but is needed only occasionally.

**Independent Test**: For a seeded player-month with known outcomes, the dispute report lists each consumed QSO with the expected outcome and the final cumulative score equals the stored score.

**Acceptance Scenarios**:

1. **Given** a player-month, **When** the organiser runs a dispute investigation, **Then** the report lists consumed QSOs in authoritative order with index, UTC time, worked callsign, band, locator, board cell, outcome (`miss`, `hit`, `destroyed`, `duplicate_square`, `out_of_board`, `missing_locator`), points and cumulative score; then eligible-but-not-consumed QSOs; then excluded records with reasons.
2. **Given** the report, **When** exported as CSV or JSON, **Then** the file contains the same rows and no credential data, and the final cumulative score equals the stored result (or the mismatch is flagged).
3. **Given** audit events, **When** the organiser lists them with filters (since, event, player, limit), **Then** matching events are shown newest first without any secret values or callsigns in event details.

---

### User Story 6 - Check status, manage settings and apply retention (Priority: P3)

The organiser sees an at-a-glance status of the installation, reads and changes club settings with validation, and applies the data-retention policy on demand.

**Why this priority**: Convenience and privacy hygiene; the daily job already applies retention.

**Independent Test**: Set an invalid setting value (refused, unchanged), set a valid one (stored, audited); run retention as a dry run (counts shown, nothing deleted) and then apply (only expired categories deleted).

**Acceptance Scenarios**:

1. **Given** an installation, **When** status runs, **Then** it shows target identity, players by status, games by state, QSO count, active sessions, current game, registration mode, leaderboard visibility, pending migrations and the age of the newest local backup.
2. **Given** a setting key, **When** an invalid value is supplied, **Then** the command refuses with the validation message and nothing changes; a valid value is stored, audited, and affects only games created afterwards.
3. **Given** sessions expired or revoked beyond the purge period, expired rate-limit windows and audit events beyond the audit retention period, **When** retention runs as a dry run, **Then** per-category counts are shown and nothing is deleted; **When** applied with confirmation, **Then** exactly those records are deleted and an audit event records the counts.

---

### Edge Cases

- Remote target unreachable or not authenticated: the command fails with a clear message and non-zero exit; no partial local state is reported as success.
- Two organisers run mutating commands simultaneously: each mutation and its audit event are atomic; idempotent commands (prepare, allowlist add, mode set) converge; rebuild never overwrites a result refreshed after it started.
- Backup of a very large database: the export may briefly block other database requests; the documentation warns to run backups outside peak upload times.
- Backup file truncated or edited: checksum mismatch → restore refused before the target is touched.
- Restore target already has schema but zero rows (freshly set up): treated as schema-only; restore proceeds after the single typed confirmation, a pre-restore backup is still written.
- Restore interrupted midway: verification fails, the command exits non-zero and prints the path of the pre-restore backup and the point-in-time bookmark for recovery.
- Backup taken with an older schema restored into code expecting a newer schema: after restore the organiser is told how many migrations are pending and to apply them (deploy feature 008).
- Point-in-time target older than the provider's retention window (7 days on the Free plan): refused with the window stated.
- Deleted player's original callsign: becomes claimable again under the current registration mode (deletion is the player's own choice); the documentation recommends adding it to a block note if the club wants otherwise.
- Alias equals the player's own callsign or differs only by a portable/prefix designator: normalised to base callsign and refused as redundant.
- Recovery requested for a suspended player: refused with instruction to unsuspend first.
- Finalise invoked twice: second run is a no-op reporting the existing finalisation time.
- Replay-verify of a completed game after a player deletion: the deleted player's retained standing is reported as not replayable; other players are verified and ranks are checked relative to retained standings.
- Retention never removes QSOs of any game, so completed games stay replayable (Constitution IV); the only exception is a player's own deletion (C-14), which replay-verify reports as "not replayable (deleted)".
- Settings value that would make the default fleet unplaceable on the default mask: refused by validation before storing.

## Requirements *(mandatory)*

### Functional Requirements

**General command behaviour**

- **FR-701**: The system MUST provide a single organiser command with subcommands for every operation in this specification, targeting either the local development environment or the club's hosted environment, defaulting to local; every invocation MUST print the target (installation identifier, database name, environment) before acting.
- **FR-702**: Organiser authority MUST be exactly the ability to operate the club's hosting account from the organiser's workstation; the system MUST NOT provide an administrative web interface, administrative endpoint, or organiser credential stored in the application data. **Superseded (2027-01-02)** by [spec 020](../020-organiser-area/spec.md) and [ADR-0034](../../docs/decisions/0034-organiser-area.md): players with the organiser role can look after accounts on the website; everything else here stays on the command line.
- **FR-703**: Every state-changing command MUST write exactly one audit event (timestamp, organiser actor, event name, affected player if any, operator label and non-secret details without callsigns) atomically with the change it records.
- **FR-704**: Destructive commands (player delete, game regenerate, game finalise, retention apply, restore, point-in-time restore, fleet reveal) MUST require typed confirmation of the target identifier interactively, or an explicit confirmation value equal to the target identifier when non-interactive; without it they MUST refuse and change nothing.
- **FR-705**: Every command MUST support machine-readable (JSON) output and MUST use documented exit statuses: 0 success, 1 verification difference found, 2 usage/validation error, 3 refused by a safety precondition, 4 hosting/database failure.
- **FR-706**: Commands MUST NOT output, log or audit access keys, credential verifiers, session tokens, fleet seeds or backup passphrases; the sole exception is the one-time display of a newly issued recovery code to the organiser.
- **FR-707**: Every input (callsign, game identifier `YYYY-MM`, setting key/value, timestamp) MUST be validated before any database access and encoded so that no input can alter the intended database statement; invalid input exits with status 2.

**Status, players and registration**

- **FR-708**: `status` MUST report the items in User Story 6 scenario 1.
- **FR-709**: `player list` MUST list players with callsign, status, creation time, last activity, QSO count and approved aliases, filterable by status and callsign substring.
- **FR-710**: `player suspend` MUST set the player suspended and revoke all their sessions while retaining QSOs and results; `player unsuspend` MUST restore active status without restoring sessions.
- **FR-711**: `player delete` MUST process the player's recorded deletion request (or, without one, require an explicit organiser-initiated option recorded in the audit event) and perform the anonymising deletion defined in C-14, remove the player's results for non-completed games, retain completed games' final standings attributed to the anonymised record, and leave all other players' results unchanged.
- **FR-712**: `alias add` MUST approve an alias only if its base callsign is not any player's callsign and not another approved alias; `alias revoke` MUST stop future matching while retaining accepted QSOs.
- **FR-713**: The organiser MUST be able to add, remove and list allowlist callsigns (normalised, idempotent), set registration mode to `open`, `allowlist` or `closed`, and set leaderboard visibility to `public` or `members`.

**Recovery and sessions**

- **FR-714**: `recovery issue` MUST, for an existing active player only, generate a single-use recovery code with at least 128 bits of entropy, valid for 72 hours, store only a one-way verifier, revoke all the player's sessions and any earlier unredeemed recovery codes, and leave QSOs, results and the player record unchanged; it MUST refuse for unknown, deleted or suspended players.
- **FR-715**: `sessions revoke` MUST revoke all sessions of the named player.

**Games**

- **FR-716**: `game list` MUST list games with identifier, state, window, submission close and participant count; `game inspect` MUST show state, times, rules hash, fleet commitment, participant and QSO counts, and MUST show the fleet layout of a non-revealed game only with an explicit reveal option plus typed confirmation, audited; the fleet seed MUST never be shown.
- **FR-717**: `game prepare [YYYY-MM]` (default: next month) MUST create the game idempotently from current default settings using the same creation rules as the automated lifecycle; if the fleet cannot be placed it MUST fail with a clear error and create nothing.
- **FR-718**: `game regenerate` MUST succeed only before the game's start and when no QSO references the game, storing a new fleet and commitment; otherwise it MUST refuse.
- **FR-719**: `game finalise` MUST succeed only after the submission window (month end + `submissionGraceDays`) has closed; it MUST first verify by replay that stored results match recomputation and refuse if they differ; it MUST store final ranks, reveal the fleet if the game's rules require, be idempotent, and leave the game immutable.
- **FR-720**: `game rebuild` MUST recompute every participating player's result for a non-completed game on the organiser's workstation with the authoritative engine and write the results back so that each player's result is replaced as a whole or not at all; it MUST NOT overwrite a result refreshed after the rebuild's data snapshot; it MUST refuse for completed games.
- **FR-721**: `game replay-verify <id> | --all` MUST recompute results and compare score, hits, machines destroyed, unique shots, consumed QSOs and counters (plus final rank and fleet commitment for completed games), list every difference, exit with status 1 if any exist, and report players whose evidence was removed by a player deletion as "not replayable" without counting them as differences.

**Investigation and audit**

- **FR-722**: `dispute <CALLSIGN> <YYYY-MM>` MUST produce the report in User Story 5 scenario 1 using the authoritative engine, flag any mismatch between its final cumulative score and the stored result, and export to CSV or JSON on request; exports MUST be refused if the destination is inside the repository and not excluded from version control.
- **FR-723**: `audit list` MUST show audit events newest first, filterable by since-timestamp, event-name prefix, affected player and limit (default 100).

**Settings and retention**

- **FR-724**: `settings get [key]` MUST show current values; `settings set <key> <value>` MUST validate the value against the setting's schema (including fleet placeability for rules/mask changes), refuse invalid values without change, and affect only games created afterwards.
- **FR-725**: `retention apply` MUST, by default, show per-category counts without deleting (dry run) and, when confirmed, delete exactly the records the configured policy marks as expired — using the same policy definition as the daily automated job — and MUST NOT delete players, live credentials, games, fleets, QSOs or game results; a configured QSO-retention period MUST be refused with a warning because it would make completed games non-replayable.

**Backup and restore**

- **FR-726**: `backup` MUST produce a complete logical export of the selected environment in `backups/` (or another destination that, if inside the repository, is excluded from version control — otherwise refused) and a manifest containing format version, creation time, installation identifier, database name, environment, tool version, SHA-256 checksum and size of the stored file, per-table row counts, applied migration level, and encryption flag with key-derivation parameters.
- **FR-727**: Backups MUST be plaintext by default, and every plaintext backup MUST print a warning that the file is unencrypted and contains personal data and credential verifiers; with the encrypt option the system MUST obtain a passphrase of at least 12 characters from an interactive prompt (entered twice) or a designated environment variable and write only an authenticated-encrypted `.wmbak` file (AES-256-GCM, scrypt-derived key); decryption with a wrong passphrase or of a modified file MUST fail without output.
- **FR-728**: `restore` MUST verify the backup's checksum (and decrypt it) before contacting the target, require typed confirmation of the target database name, classify the target as empty, schema-only or containing data, refuse a target containing data unless the force-overwrite option and a second typed confirmation are given, and write a pre-restore backup of any non-empty target before changing it.
- **FR-729**: After restoring, the system MUST compare row counts of every table — explicitly including players, credentials, games and QSOs — with the manifest (the audit table is expected to hold exactly one additional restore event), report pending migrations, and exit with status 1 on any mismatch.
- **FR-730**: A restored environment MUST be fully functional without any key material beyond the backup itself: existing members' access keys MUST authenticate and game results MUST replay-verify.
- **FR-731**: The system MUST offer a guarded point-in-time restore using the hosting provider's database time-travel facility: it MUST record the current bookmark before restoring, require typed confirmation, and refuse timestamps outside the provider's retention window.
- **FR-732**: An automated restore test MUST back up a seeded environment and restore it into a fresh environment, asserting FR-729 counts, successful sign-in with a seeded original key, and zero replay-verify differences; the documentation MUST describe a periodic manual restore drill.

**Documentation**

- **FR-733**: `docs/OPERATIONS.md` MUST document every command with purpose, preconditions, an example and exit statuses, and the procedures of master spec §14: callsign/alias/registration management, lost-key recovery, session revocation and suspicious-activity diagnosis, starting/finalising/inspecting/replaying a competition, score recomputation and dispute investigation without claiming RF verification, dependency and Spec Kit artifact maintenance, quota troubleshooting (referencing `docs/FREE_TIER_BUDGET.md`), and an owner-confirmed procedure for removing an installation and its data.
- **FR-734**: `docs/BACKUP_RESTORE.md` MUST document backup, encryption, storage hygiene, restore (empty, schema-only, overwrite), verification, point-in-time recovery and the restore drill; `docs/SECURITY.md` MUST document the threat model, organiser authority, secret inventory (C-19) and rotation, credential/recovery flows, session revocation, logging rules, privacy, retention and deletion, and incident response.

### Key Entities

- **Organiser command**: a named operation with arguments, target environment, safety class (read-only, mutating, destructive) and exit status.
- **Audit event**: who (organiser, plus an operator label — the name configured on the organiser's workstation, defaulting to the workstation account name), what (event name), which player (if any), when, and non-secret details; append-only; subject to retention.
- **Backup**: a full logical export of one environment at one moment, plaintext or encrypted.
- **Backup manifest**: the backup's identity, integrity checksum, row counts, schema level and encryption parameters; never contains secrets.
- **Recovery code**: a single-use, time-limited credential that lets one player obtain a new access key.
- **Retention policy**: per-category age thresholds defining which operational records are deleted.
- **Dispute report**: the ordered consumed QSO sequence with outcomes and running score for one player-month.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-701**: An organiser can complete a lost-key recovery (issue code, hand it to the member) in under 5 minutes using only `docs/OPERATIONS.md`; in 100% of tested recoveries the member's QSOs and scores are unchanged.
- **SC-702**: For a dataset of 250 players with 12 months of activity (≈ 300,000 QSO records), a backup completes in under 5 minutes and a restore including verification completes in under 10 minutes.
- **SC-703**: In the automated restore test, 100% of tables match manifest row counts, 100% of seeded members can sign in with their original keys, and replay-verification reports 0 differences.
- **SC-704**: Replay-verification detects 100% of deliberately altered stored results in tests and reports 0 differences for untouched data.
- **SC-705**: Across the test suite, 0 occurrences of access keys, verifiers, session tokens, fleet seeds or passphrases appear in command output, audit events or logs (excluding the single recovery-code display).
- **SC-706**: 100% of state-changing commands produce exactly one audit event; 100% of destructive commands refuse without confirmation.
- **SC-707**: A dispute report for any player-month is produced in under 1 minute and its final cumulative score equals the stored score for 100% of untampered fixtures.
- **SC-708**: Every command in the command reference has a documented example and exit statuses (100% coverage verified by a documentation test).

## Assumptions

- The organiser has Node, the repository, and authenticated access to the club's hosting account (established by feature 008-cloudflare-bootstrap-and-github-cicd); the installation manifest and generated configuration exist.
- Recovery-code redemption, access-key format and verifier scheme, session revocation semantics and registration enforcement are defined by 004-player-identity-credentials-and-sessions; this feature issues and revokes through the same data.
- Game creation, finalisation semantics and the daily scheduled trigger are defined by 006-leaderboards-history-and-game-lifecycle; fleet generation and feasibility by 002-fleet-generation-and-deployment-eligibility; the scoring engine by 001-game-engine-maidenhead-and-scoring.
- Leaderboard presentation of suspended and anonymised players is defined by 006.
- The retention policy and its defaults are owned by 004-player-identity-credentials-and-sessions: expired/revoked sessions purged after 30 days, audit events after 180 days, expired rate-limit windows immediately. QSOs and game results are never purged by this feature (completed games must remain replayable); personal-data removal happens through player deletion (C-14).
- Player deletion (C-14) is a narrow, clarified exception to full replayability of completed games: only the deleted player's own retained standing becomes non-replayable; all other players remain verifiable. The exception is to be recorded in ADR-0004 / ADR-0005 and noted as a PATCH clarification of Constitution IV.
- Backups are stored by the organiser; off-site copies and their protection are the club's responsibility (documented guidance only).
- The hosting provider's point-in-time window is 7 days on the Free plan (verified before release; see `docs/FREE_TIER_BUDGET.md`).
