---

description: "Task list for 007-organiser-operations-and-data-recovery"
---

# Tasks: Organiser Operations and Data Recovery

**Input**: Design documents from `/specs/007-organiser-operations-and-data-recovery/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: REQUESTED. Test tasks precede implementation in every phase and MUST fail before the implementation task is started (Constitution VII).

**Organization**: Tasks are grouped by user story (US1–US6 from spec.md).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1…US6

## Cross-feature prerequisites

- 008-cloudflare-bootstrap-and-github-cicd Phase 2 (T015, T017, T019, T020, T025): `scripts/lib/wrangler.ts` (subprocess runner), `scripts/lib/installation.ts` (`.wm/installation.json`), `scripts/lib/sql.ts` (`sqlString`/`sqlJson`, fuzz-tested by 008 T010), `scripts/lib/prompt.ts`, and `scripts/lib/local-env.ts` (`npm run dev -- --no-serve`).
- 004-player-identity-credentials-and-sessions: `migrations/0001_initial.sql` (incl. `audit_log`, `settings.value_json`), `apps/worker/src/auth/accessKey.ts` + `verifier.ts` (T027/T028), `apps/worker/src/auth/adminStatements.ts` (`issueRecoveryStatements` T047, `deletePlayerStatements` T054), `apps/worker/src/auth/settings.ts` (typed settings, T017), `apps/worker/src/privacy/retention.ts` (T055 — must export `retentionStatements(now, retention)`).
- 001/002: `packages/game-engine` (`replayGame`, `computePlayerResult`, `rankPlayers`, `scorePlayer`, `generateFleet`, `checkFleetFeasible`, `canRegenerateFleet`, `fleetCommitment`, `verifyFleetCommitment`); `packages/shared` `generateSeed`.
- 006: game creation/finalisation semantics (race-safe insert, final ranks).

---

## Phase 1: Setup

- [ ] T001 Add root scripts `"admin": "tsx scripts/admin.ts"`, `"backup": "tsx scripts/backup.ts"`, `"restore": "tsx scripts/restore.ts"` in package.json
- [ ] T002 [P] Create synthetic fixture tests/fixtures/ops/seed.sql (players `Q0AAA`–`Q0AAE`, credentials with verifiers of known keys, sessions, allowlist, completed game `2026-10` with machines/results/final ranks, active game `2026-11` with QSOs and results) and tests/fixtures/ops/fixture-keys.ts exporting the plaintext fixture keys (synthetic only, C-10)
- [ ] T003 [P] Create integration harness tests/integration/ops/helpers.ts: temp `--persist-to` dir, render `wrangler.dev.jsonc` via 008 helper, apply migrations, load seed, `runCli(args, {stdin, env})` returning `{stdout, stderr, exitCode}`

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests (write first, must fail)

- [ ] T004 [P] Unit tests for statement chunking (every chunk < 90 KB, JSON arrays split on record boundaries, values encoded only via `sqlJson` from scripts/lib/sql.ts, game-id/callsign validators reject malformed input) in tests/unit/scripts/ops/sql-chunk.test.ts
- [ ] T005 [P] Unit tests for JSON envelope `{ok, command, target, data, error}` and exit codes 0/1/2/3/4 in tests/unit/scripts/ops/output.test.ts
- [ ] T006 [P] Unit tests for typed confirmation (TTY mismatch refuses, `--confirm` mismatch refuses, `--yes` never satisfies a destructive confirmation, non-TTY without `--confirm` → exit 3 `CONFIRMATION_REQUIRED`) in tests/unit/scripts/ops/confirm.test.ts
- [ ] T007 [P] Unit tests for target resolution (`--env local` default, remote requires `.wm/installation.json` else exit 2, banner text) in tests/unit/scripts/ops/target.test.ts
- [ ] T008 [P] Integration test proving a multi-statement `executeFile` is atomic on local D1 (failing last statement leaves no change) in tests/integration/ops/d1-batch-atomicity.test.ts (research R3)
- [ ] T009 [P] Secret-leak assertion helper (scans stdout/stderr/audit rows for fixture keys, verifiers, session tokens, fleet seeds, passphrases) with self-test in tests/integration/ops/no-secrets.ts

### Implementation

- [ ] T010 [P] Implement `chunkStatements()` and validated identifier helpers (callsign, game id, setting key) in scripts/lib/sql-chunk.ts using `sqlJson` from scripts/lib/sql.ts (008)
- [ ] T011 [P] Implement table/JSON rendering and `EXIT` constants in scripts/lib/output.ts
- [ ] T012 [P] Implement typed confirmation using `scripts/lib/prompt.ts` in scripts/lib/confirm.ts
- [ ] T013 [P] Implement `--env`/`--persist-to` resolution and target banner in scripts/lib/target.ts
- [ ] T014 Implement D1 wrapper (`query` with `--json` parsing, `executeFile` batch, keyset `iterate`, `export`, `timeTravelInfo`, `timeTravelRestore`, `migrationsList`; error mapping to exit 4) in scripts/lib/d1.ts (depends T010, T013)
- [ ] T015 Implement `auditStatement(event, playerId, details)` (actor `'organiser'`, `details_json.operator` = `WM_OPERATOR` or OS user ≤ 64 chars, sanitiser rejecting secret-like keys and callsign-shaped values) in scripts/lib/audit.ts and `inlineStatements({sql, params}[])` with quote-aware placeholder substitution and count check in scripts/lib/inline-statements.ts
- [ ] T016 Implement dispatcher with `node:util` `parseArgs`, global options (`--env`, `--persist-to`, `--json`, `--confirm`, `--yes`, `--note`), command registry and usage help in scripts/admin.ts

**Checkpoint**: `npm run admin -- --help` lists commands; foundation tests pass.

---

## Phase 3: User Story 1 - Back up and restore (Priority: P1) 🎯 MVP

**Goal**: Plain/encrypted backups with manifest; guarded, verified restore; point-in-time restore.

**Independent Test**: quickstart Scenario A.

### Tests for User Story 1 ⚠️

- [ ] T017 [P] [US1] Unit tests for `.wmbak` v1 (round trip; wrong passphrase, flipped header byte, flipped ciphertext byte, truncated tag → `BACKUP_DECRYPT_FAILED`; bad magic; manifest schema incl. `formatVersion: 1`) in tests/unit/scripts/ops/backup-format.test.ts
- [ ] T018 [P] [US1] Unit tests counting `INSERT INTO "<table>"` rows from a d1 export sample in tests/unit/scripts/ops/dump-stats.test.ts
- [ ] T019 [P] [US1] Unit tests for target classification `empty` / `schema-only` / `has-data` and required confirmations per class in tests/unit/scripts/ops/restore-plan.test.ts
- [ ] T020 [P] [US1] Unit tests for point-in-time window (future and > 7 days refused with `PITR_OUT_OF_WINDOW`, local env refused) with mocked Wrangler in tests/unit/scripts/ops/pitr.test.ts
- [ ] T021 [P] [US1] Integration tests for backup (plaintext warning text, encrypted leaves no plaintext in `backups/` or `backups/.tmp/`, manifest counts equal seed counts, in-repo non-ignored `--out-dir` refused, passphrase < 12 chars refused, non-TTY encrypt without env var → exit 2) in tests/integration/ops/backup.test.ts
- [ ] T022 [P] [US1] Integration tests for restore (empty target ok; schema-only ok with pre-restore backup; has-data refused without `--force-overwrite`; with it requires `OVERWRITE <db>` and writes `-prerestore` backup; checksum mismatch refused before target touched; post-restore counts verified; pending migrations reported) in tests/integration/ops/restore.test.ts
- [ ] T023 [P] [US1] Round-trip restore test (FR-732): backup seeded source → restore into fresh persist dir → all counts match → restored verifiers equal the 004 `verifier.ts` access-key verifier of each fixture key → `wrangler dev --local` + `POST /api/v1/auth/login` returns 200 in tests/integration/ops/restore-roundtrip.test.ts

### Implementation for User Story 1

- [ ] T024 [P] [US1] Implement manifest build/validate, sha256, `.wmbak` encrypt/decrypt (AES-256-GCM, scrypt N=131072 r=8 p=1 maxmem 256 MiB, header as AAD) in scripts/lib/backup-format.ts
- [ ] T025 [P] [US1] Implement dump row counting in scripts/lib/dump-stats.ts
- [ ] T026 [US1] Implement `npm run backup` (export to `backups/.tmp` with 0600, count, optional encrypt, write file + manifest, warning, `--verify`, `--out-dir` git-ignore check via `git check-ignore`) in scripts/backup.ts (depends T014, T024, T025)
- [ ] T027 [US1] Implement target classification and confirmation plan in scripts/lib/restore-plan.ts
- [ ] T028 [US1] Implement `npm run restore` steps 1–10 of contracts/backup-restore-cli.md (verify, decrypt, classify, confirm, bookmark, pre-restore backup, drop user tables with `PRAGMA defer_foreign_keys=TRUE`, import, audit `restore.completed`, verify counts, pending migrations) in scripts/restore.ts (depends T026, T027)
- [ ] T029 [US1] Implement `--point-in-time` (current bookmark print, window check, typed DB name, `wrangler d1 time-travel restore`, audit `restore.point_in_time`) in scripts/restore.ts
- [ ] T030 [US1] Write docs/BACKUP_RESTORE.md (backup plain/encrypted, storage hygiene and off-site copies, verify, restore classes, overwrite, verification output, point-in-time recovery, quarterly restore drill, troubleshooting)

**Checkpoint**: Scenario A passes; US1 shippable alone.

---

## Phase 4: User Story 2 - Lost-key recovery and player administration (Priority: P2)

**Goal**: recovery issue, sessions revoke, player list/suspend/unsuspend/delete.

**Independent Test**: quickstart Scenario B.

### Tests for User Story 2 ⚠️

- [ ] T031 [P] [US2] Integration tests: `player list` filters; suspend revokes all sessions and keeps QSOs/results; unsuspend restores status only; delete requires `--confirm <CALL>`, anonymises to `DELETED-<id>`, removes credentials/sessions/QSOs/imports/aliases and non-completed results, keeps `2026-10` final standing, other players' results byte-identical; one audit event per command (T009 assertions) in tests/integration/ops/players.test.ts
- [ ] T032 [P] [US2] Integration tests: `recovery issue` prints code once, stores verifier only with `expires_at = now+72h`, revokes sessions and prior unredeemed codes, results unchanged, refuses unknown/deleted/suspended (exit 3), audit has no code; `sessions revoke` revokes all in tests/integration/ops/recovery.test.ts

### Implementation for User Story 2

- [ ] T033 [P] [US2] Implement player list/suspend/unsuspend(reinstate)/delete (deletion via 004 `deletePlayerStatements` + `inlineStatements`, request-or-`--organiser-initiated` rule, research R10) in scripts/lib/admin/players.ts
- [ ] T034 [P] [US2] Implement recovery issue (004 `accessKey.ts`, `verifier.ts`, `issueRecoveryStatements`; research R9) and sessions revoke (`revoked_reason='logout_all'`, audit `sessions.revoked`) in scripts/lib/admin/recovery.ts
- [ ] T035 [US2] Register player/recovery/sessions commands in scripts/admin.ts

---

## Phase 5: User Story 3 - Registration, aliases, leaderboard visibility (Priority: P2)

**Independent Test**: quickstart Scenario C.

### Tests for User Story 3 ⚠️

- [ ] T036 [P] [US3] Integration tests: registration mode set/validated (`open|allowlist|closed`), allowlist add idempotent/normalised/sorted list/remove, alias add conflict cases (player callsign, existing alias, own base callsign, `/P` variant) → exit 3 `ALIAS_CONFLICT`, alias revoke keeps QSOs, leaderboard visibility `public|members`, audit per mutation in tests/integration/ops/registration.test.ts

### Implementation for User Story 3

- [ ] T037 [P] [US3] Implement alias add/revoke in scripts/lib/admin/aliases.ts
- [ ] T038 [P] [US3] Implement allowlist add/remove/list, `registration mode`, `leaderboard visibility` (settings keys `registration_mode`, `leaderboard_visibility`) in scripts/lib/admin/registration.ts
- [ ] T039 [US3] Register alias/allowlist/registration/leaderboard commands in scripts/admin.ts

---

## Phase 6: User Story 4 - Run and verify the monthly competition (Priority: P2)

**Independent Test**: quickstart Scenario D.

### Tests for User Story 4 ⚠️

- [ ] T040 [P] [US4] Unit tests for result diffing (field-level differences, canonical JSON, final rank and commitment checks for completed games, players removed by C-14 deletion → `notReplayable`) in tests/unit/scripts/ops/replay-diff.test.ts
- [ ] T041 [P] [US4] Integration tests: `game list`; `inspect` never prints seed, `--reveal` requires confirm and audits `game.fleet_reveal`; `prepare` idempotent and fails with `FLEET_PLACEMENT_IMPOSSIBLE` creating nothing on an infeasible mask; `regenerate` refuses started game / game with QSOs, succeeds otherwise with new commitment; `finalise` refuses `SUBMISSION_WINDOW_OPEN`, aborts with exit 1 on replay differences, sets ranks + reveal per rules, second run no-op in tests/integration/ops/games.test.ts
- [ ] T042 [P] [US4] Integration tests: tamper one result → `replay-verify` exit 1 → `rebuild` → exit 0; `rebuild` on completed → exit 3 `GAME_COMPLETED`; concurrent refresh (result `recalculated_at` set after snapshot via test hook) is skipped and reported in tests/integration/ops/rebuild.test.ts

### Implementation for User Story 4

- [ ] T043 [US4] Implement QSO fetch (keyset paging), local recomputation with the game's `rules_json` via `replayGame`/`computePlayerResult`/`rankPlayers` (fleet from `machines`, commitment via `verifyFleetCommitment`), diffing, `replay-verify`, and chunked guarded write-back (`ON CONFLICT … WHERE recalculated_at <= :snapshotAt`, ≤ 50 players per file) in scripts/lib/admin/rebuild.ts
- [ ] T044 [US4] Implement game list/inspect/prepare/regenerate/finalise (race-safe creation per ARCHITECTURE §4; finalise calls replay-verify first) in scripts/lib/admin/games.ts (depends T043)
- [ ] T045 [US4] Register game commands in scripts/admin.ts and extend tests/integration/ops/restore-roundtrip.test.ts with `game replay-verify --all` exit 0 on the restored environment (FR-730, FR-732)

---

## Phase 7: User Story 5 - Dispute investigation and audit trail (Priority: P3)

**Independent Test**: quickstart Scenario E (dispute part).

### Tests for User Story 5 ⚠️

- [ ] T046 [P] [US5] Unit tests for dispute rows (sections consumed/not_consumed/excluded, outcomes, cumulative score, CSV/JSON shapes, `destroyed` machine type hidden unless revealed) in tests/unit/scripts/ops/dispute-format.test.ts
- [ ] T047 [P] [US5] Integration tests: dispute final cumulative score equals stored (`match: true`), tampered stored result → exit 1 with `match: false`, `--out` inside repo non-ignored refused; `audit list` filters/order/limit and no secrets in tests/integration/ops/dispute-audit.test.ts

### Implementation for User Story 5

- [ ] T048 [P] [US5] Implement dispute report from `scorePlayer()` per-QSO log (`ConsumedQso` outcomes) plus `selectConsumed()` remainder in scripts/lib/admin/dispute.ts
- [ ] T049 [P] [US5] Implement audit list in scripts/lib/admin/audit-list.ts
- [ ] T050 [US5] Register dispute/audit commands in scripts/admin.ts

---

## Phase 8: User Story 6 - Status, settings, retention (Priority: P3)

**Independent Test**: quickstart Scenario E (settings/retention part).

### Tests for User Story 6 ⚠️

- [ ] T051 [P] [US6] Unit tests for the CLI retention plan (dry-run `COUNT(*)` derived from 004 `retentionStatements` WHERE clauses; non-null `qsoRetentionMonths` skipped with warning; no executed statement targets `qsos`, `game_results`, `games`, `machines`, `players` or live credentials) in tests/unit/scripts/ops/retention-plan.test.ts
- [ ] T052 [P] [US6] Integration tests: `status` fields; `settings set` invalid → exit 2 unchanged, valid → stored + audit, infeasible `default_rules` fleet → exit 3; existing games' `rules_json` unchanged after set; `retention apply` dry-run deletes nothing, `--apply` requires confirm and deletes exactly the expected rows, audit counts in tests/integration/ops/settings-retention-status.test.ts

### Implementation for User Story 6

- [ ] T053 [US6] Implement the retention plan (wraps 004 `retentionStatements(now, retention)`, derives counts, filters the QSO category) in scripts/lib/admin/retention-plan.ts
- [ ] T054 [P] [US6] Implement settings get/set (bare value → JSON string; 004 typed settings validation; `validateRules` + `checkFleetFeasible` for `default_rules`/`active_region`/`active_mask`; writes `value_json`; audit `settings.changed`) in scripts/lib/admin/settings.ts
- [ ] T055 [P] [US6] Implement retention apply (dry run default, `--apply` + confirm) in scripts/lib/admin/retention.ts (depends T053)
- [ ] T056 [P] [US6] Implement status (counts, current game, settings, `migrationsList`, newest manifest in `backups/`) in scripts/lib/admin/status.ts
- [ ] T057 [US6] Register status/settings/retention commands in scripts/admin.ts

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T058 [P] Write docs/OPERATIONS.md: every command (purpose, preconditions, example, exit statuses) and master spec §14 procedures incl. suspicious-activity diagnosis, dependency/Spec Kit/ADR maintenance, quota troubleshooting (link docs/FREE_TIER_BUDGET.md), owner-confirmed installation removal (`wrangler delete`, `wrangler d1 delete` after final backup)
- [ ] T059 [P] Write docs/SECURITY.md: threat model, organiser authority, secret inventory (`IP_HASH_SALT`, optional `TURNSTILE_SECRET_KEY`) and rotation, keys/recovery/sessions, logging rules, privacy, retention/deletion, SQL-encoding control (plan Complexity Tracking), incident response
- [ ] T060 [P] Documentation coverage test: every command in specs/007-organiser-operations-and-data-recovery/contracts/admin-cli.md and backup-restore-cli.md appears in docs/OPERATIONS.md or docs/BACKUP_RESTORE.md with an example and exit statuses (SC-708) in tests/unit/scripts/ops/docs-coverage.test.ts
- [ ] T061 Performance test (opt-in `WM_PERF=1`) with generator tests/fixtures/ops/generate-large.ts (250 players, ≈ 300,000 QSOs): backup < 5 min, restore + verify < 10 min, rebuild one month < 2 min, dispute < 1 min in tests/integration/ops/perf.test.ts
- [ ] T062 Wire T009 secret assertions into a shared Vitest setup for all ops integration tests in tests/integration/ops/setup.ts (SC-705)
- [ ] T063 Run specs/007-organiser-operations-and-data-recovery/quickstart.md scenarios A–E locally and record results in specs/007-organiser-operations-and-data-recovery/quickstart.md "Validation log"
- [ ] T064 Add FR-701…FR-734 / SC-701…SC-708 rows mapping to the test files above in docs/TRACEABILITY.md

---

## Dependencies & Execution Order

### Phase Dependencies

- Phase 1 → Phase 2 → user-story phases → Phase 9.
- Phase 2 requires the cross-feature prerequisites listed at the top.
- US1 (Phase 3) has no dependency on other stories. US2, US3, US5, US6 depend only on Phase 2. US4 depends on Phase 2; T045 also extends the US1 test file (sequence after T023).
- T050/T035/T039/T045/T057 all edit scripts/admin.ts → run sequentially.
- T023 (login after restore) additionally requires the Worker `/api/v1/auth/login` from 004-player-identity-credentials-and-sessions; until it exists, T023 runs its verifier assertion only and the HTTP login step is marked `todo` (not skipped silently).

### Within each story

Tests → helpers/libs → command modules → registration in scripts/admin.ts → checkpoint.

### Parallel Opportunities

- T002, T003; T004–T009; T010–T013 in parallel.
- After Phase 2, US1, US2, US3, US5, US6 can proceed in parallel (separate files) except the scripts/admin.ts registration tasks.

## Parallel Example: User Story 1

```bash
Task: "Unit tests for .wmbak v1 in tests/unit/scripts/ops/backup-format.test.ts"
Task: "Unit tests for dump row counting in tests/unit/scripts/ops/dump-stats.test.ts"
Task: "Unit tests for target classification in tests/unit/scripts/ops/restore-plan.test.ts"
Task: "Integration tests for backup in tests/integration/ops/backup.test.ts"
Task: "Implement .wmbak in scripts/lib/backup-format.ts"   # after tests fail
Task: "Implement dump counting in scripts/lib/dump-stats.ts"
```

## Implementation Strategy

### MVP First (User Story 1 only)

1. Phase 1 + Phase 2.
2. Phase 3 (backup/restore) → run Scenario A and T023 → the club can protect and recover data.

### Incremental Delivery

US1 → US2 (recovery; highest support demand) → US4 (integrity) → US3 → US5 → US6 → Polish. Each story is validated by its quickstart scenario before the next.

## Requirement coverage

| Requirement | Tasks |
|---|---|
| FR-701 | T007, T013, T016 |
| FR-702 | T016, T058, T059 |
| FR-703 | T015, T031, T032, T036, T052 |
| FR-704 | T006, T012, T031, T041, T052, T022 |
| FR-705 | T005, T011, T016 |
| FR-706 | T009, T015, T062, T032, T041 |
| FR-707 | T004, T010, T016 |
| FR-708 | T052, T056 |
| FR-709 | T031, T033 |
| FR-710 | T031, T033 |
| FR-711 | T031, T033 |
| FR-712 | T036, T037 |
| FR-713 | T036, T038 |
| FR-714 | T032, T034 |
| FR-715 | T032, T034 |
| FR-716 | T041, T044 |
| FR-717 | T041, T044 |
| FR-718 | T041, T044 |
| FR-719 | T041, T044 |
| FR-720 | T042, T043 |
| FR-721 | T040, T042, T043 |
| FR-722 | T046, T047, T048 |
| FR-723 | T047, T049 |
| FR-724 | T052, T054 |
| FR-725 | T051, T052, T053, T055 |
| FR-726 | T018, T021, T025, T026 |
| FR-727 | T017, T021, T024, T026 |
| FR-728 | T019, T022, T027, T028 |
| FR-729 | T022, T028 |
| FR-730 | T023, T045 |
| FR-731 | T020, T029 |
| FR-732 | T023, T045, T030 |
| FR-733 | T058, T060 |
| FR-734 | T030, T059, T060 |
| SC-701 | T032, T058 |
| SC-702 | T061 |
| SC-703 | T023, T045 |
| SC-704 | T040, T042 |
| SC-705 | T009, T062 |
| SC-706 | T006, T031, T036, T052 |
| SC-707 | T047, T061 |
| SC-708 | T060 |

## Notes

- [P] tasks = different files, no dependencies.
- No task targets a production account (C-21); all integration tests use local D1.
- Commit after each task or logical group.
