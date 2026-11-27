---

description: "Task list for 008-cloudflare-bootstrap-and-github-cicd"
---

# Tasks: Cloudflare Bootstrap and GitHub CI/CD

**Input**: Design documents from `/specs/008-cloudflare-bootstrap-and-github-cicd/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Tests**: REQUESTED. Test tasks come first in each phase and must fail before implementation.

**Organization**: Grouped by user story (US1–US7 from spec.md).

## Format: `[ID] [P?] [Story] Description`

## Cross-feature prerequisites

- 001/002: `config/rules/*.json`, `config/regions/*.json`, `config/masks/*.json`, `packages/game-engine` placement (`checkFleetFeasible`, `FleetPlacementError` code `FLEET_PLACEMENT_IMPOSSIBLE`).
- 003–006: `apps/worker`, `apps/web`, `migrations/`, `/api/v1/health|version|config|games/current|auth/me`; 004 fails closed (`500 INTERNAL_ERROR`, `config_missing`) on rate-limited endpoints when `IP_HASH_SALT` is absent (research R5); 004 T004 adds its variable names to `.dev.vars.example`/`wrangler.jsonc.example` in coordination with T003/T004 here.
- 007: `npm run admin -- status` (optional in setup step 9 — falls back to a direct read-only D1 query, so US1 does not wait for 007); retention defaults.
- 009: `tests/fixtures/synthetic/demo.sql` for `npm run dev -- --seed-demo`.

---

## Phase 1: Setup

- [ ] T001 Add scripts `setup`, `deploy`, `doctor`, `dev`, `check:migrations`, `check:portability`, `check:rollback-note` (all `tsx scripts/<name>.ts`), pin `wrangler` 4.x exact devDependency and `"engines": {"node": ">=22"}` in package.json
- [ ] T002 [P] Create .nvmrc containing `22`
- [ ] T003 [P] Create committed template wrangler.jsonc.example per data-model §2 (placeholders only, cron `5 0 * * *`, assets `run_worker_first: ["/api/*"]`, `not_found_handling: "single-page-application"`)
- [ ] T004 [P] Create .dev.vars.example (`IP_HASH_SALT=`, `ALLOWED_DEV_ORIGIN=http://localhost:5173`, `TURNSTILE_SECRET_KEY=`) and .env.example (`CLOUDFLARE_API_TOKEN=`, `CLOUDFLARE_ACCOUNT_ID=`, `WM_INSTALLATION_ID=`, `WM_BACKUP_PASSPHRASE=`, `WM_OPERATOR=`) with comments
- [ ] T005 [P] Create fake Wrangler shim tests/fixtures/fake-wrangler/wrangler.mjs (research R15: emulated whoami/d1 list/create/info/secret list/bulk/deploy/time-travel; `--remote` D1 → real wrangler `--local --persist-to <fake-remote-dir>`; invocation log) and recorded real outputs in tests/fixtures/fake-wrangler/recorded/

---

## Phase 2: Foundational (Blocking Prerequisites)

**⚠️ CRITICAL**: Blocks all stories and 007-organiser-operations-and-data-recovery.

### Tests (write first)

- [ ] T006 [P] Unit tests for Wrangler runner (spawn via `WM_WRANGLER_BIN`, `--json` and ND-JSON output-file parsing, recorded `whoami` outputs, error → exit 4 mapping) in tests/unit/scripts/deploy/wrangler.test.ts
- [ ] T007 [P] Unit tests for `redact()` (base64url ≥ 32 chars, `WM-` keys, bearer tokens, 40-char hex tokens) in tests/unit/scripts/deploy/redact.test.ts
- [ ] T008 [P] Unit tests for manifest read/write/validate (`schemaVersion: 1`, `^[a-z][a-z0-9-]{2,39}$`, derived `workerName`/`databaseName`, rejects keys matching `/secret|token|salt|password/i`) in tests/unit/scripts/deploy/installation.test.ts
- [ ] T009 [P] Unit tests for config rendering (byte-identical re-render, no `{{` left, header comment, LF endings, template itself contains only placeholders) in tests/unit/scripts/deploy/wrangler-config.test.ts
- [ ] T010 [P] Unit + fuzz tests for `sqlString`/`sqlJson` (quotes, backslashes, Unicode, NUL rejected, round trip via local D1 `json_extract`) in tests/unit/scripts/deploy/sql.test.ts
- [ ] T011 [P] Unit tests for prompts (non-interactive guard throws listing flag names, hidden input never echoed) in tests/unit/scripts/deploy/prompt.test.ts
- [ ] T012 [P] Unit tests for step runner (statuses `done|unchanged|skipped|failed`, stop on failure, resume pointer, summary/JSON) in tests/unit/scripts/deploy/steps.test.ts
- [ ] T013 [P] Unit tests for settings seed SQL (insert-if-absent default, `--update-settings` upserts answered keys only, diff output, keys per data-model §4 incl. `active_region`, `active_mask`, `privacy_contact`; column `value_json`) in tests/unit/scripts/deploy/settings-seed.test.ts
- [ ] T014 [P] Integration harness tests/integration/deploy/helpers.ts (temp repo copy, fake-wrangler state, captured stdout/stderr, `assertNoSecrets(output, secrets)` for SC-806)

### Implementation

- [ ] T015 [P] Implement Wrangler runner in scripts/lib/wrangler.ts
- [ ] T016 [P] Implement redaction in scripts/lib/redact.ts
- [ ] T017 [P] Implement manifest module in scripts/lib/installation.ts
- [ ] T018 [P] Implement config renderer in scripts/lib/wrangler-config.ts
- [ ] T019 [P] Implement literal encoders in scripts/lib/sql.ts
- [ ] T020 [P] Implement prompts in scripts/lib/prompt.ts
- [ ] T021 Implement step runner in scripts/lib/steps.ts
- [ ] T022 Implement Cloudflare operations (whoami/accounts, d1 list/create/info, secret list/bulk via stdin, deploy with `WRANGLER_OUTPUT_FILE_PATH`, migrations list/apply, time-travel info) in scripts/lib/cloudflare.ts (depends T015)
- [ ] T023 Implement settings seed generation in scripts/lib/settings-seed.ts (depends T019)
- [ ] T024 [P] Integration test for local environment preparation (renders `wrangler.dev.jsonc`, creates `.dev.vars` with random salt only if absent, applies migrations locally, seeds settings, idempotent, `git status --porcelain` unchanged) in tests/integration/deploy/local-env.test.ts
- [ ] T025 Implement local environment preparation in scripts/lib/local-env.ts (depends T018, T022, T023)

**Checkpoint**: shared helpers ready; 007 may start.

---

## Phase 3: User Story 1 - First installation with one guided command (Priority: P1) 🎯 MVP

**Goal**: `npm run setup` performs the 12 steps and prints URL + handover.

**Independent Test**: quickstart Scenario B (first-run part) and Scenario C.

### Tests for User Story 1 ⚠️

- [ ] T026 [P] [US1] Unit tests for prerequisite detection (Node < 22, missing npm, Wrangler 3.x → fail with hint; uv/specify informational) in tests/unit/scripts/deploy/prereqs.test.ts
- [ ] T027 [P] [US1] Unit tests for feasibility (default preset feasible on `central-europe-v1`; 17-cell fleet on a synthetic sparse mask → `FLEET_PLACEMENT_IMPOSSIBLE` naming fleet and mask) in tests/unit/scripts/deploy/feasibility.test.ts
- [ ] T028 [P] [US1] Unit tests for smoke checks against a local stub HTTP server (each FR-813 check pass/fail, 5 retries × 3 s, build-id mismatch fails) in tests/unit/scripts/deploy/smoke.test.ts
- [ ] T029 [P] [US1] Unit tests for setup flag/prompt mapping (`--yes` missing required → exit 2 listing flags; invalid id rejected before any Wrangler call) in tests/unit/scripts/deploy/setup-flags.test.ts
- [ ] T030 [US1] Integration test: full first run with fake Wrangler — 12 steps DONE in order; DB `<id>-db` created; `wrangler.jsonc` rendered; salt uploaded via stdin after first deploy; settings seeded; step 9 read-only query invoked; manifest has no secret fields; `assertNoSecrets`; no tracked file changed in tests/integration/deploy/setup-first-run.test.ts

### Implementation for User Story 1

- [ ] T031 [P] [US1] Implement prerequisite detection in scripts/lib/prereqs.ts
- [ ] T032 [P] [US1] Implement fleet/mask feasibility via `validateRules` + `checkFleetFeasible` (002) in scripts/lib/feasibility.ts
- [ ] T033 [P] [US1] Implement smoke checks in scripts/lib/smoke.ts
- [ ] T034 [US1] Implement steps 1–4 in scripts/lib/setup-steps/01-prerequisites.ts, 02-login-account.ts, 03-club-choices.ts, 04-database.ts
- [ ] T035 [US1] Implement steps 5–8 in scripts/lib/setup-steps/05-config.ts, 06-secrets.ts (`crypto.randomBytes(32)`, held in memory), 07-migrations.ts, 08-settings.ts (seed + feasibility)
- [ ] T036 [US1] Implement steps 9–12 in scripts/lib/setup-steps/09-organiser.ts (read-only `SELECT COUNT(*) FROM settings` via scripts/lib/cloudflare.ts; uses `npm run admin -- status --env remote --json` if scripts/admin.ts exists; creates nothing), 10-deploy.ts (build, deploy with `WM_BUILD_ID`, 10b deferred secret upload), 11-smoke.ts, 12-handover.ts (manifest + checklist)
- [ ] T037 [US1] Implement entry point (flag parsing per contracts/scripts-cli.md, runner, summary, exit codes) in scripts/setup.ts
- [ ] T038 [US1] Write docs/INSTALL.md (prerequisites, interactive and `--yes` setup, workers.dev subdomain one-time step, optional Turnstile manual widget creation, troubleshooting table, custom domain optional, link to docs/OPERATIONS.md removal procedure)

**Checkpoint**: first install works against fake Wrangler; ready for test-account run.

---

## Phase 4: User Story 2 - Safe re-run and recovery from interruption (Priority: P1)

**Independent Test**: quickstart Scenario B (re-run part).

### Tests for User Story 2 ⚠️

- [ ] T039 [P] [US2] Integration test: second run reports UNCHANGED for steps 2–9, player row counts identical after seeding players between runs, `--update-settings` changes only answered keys, differing answers without it are reported not applied in tests/integration/deploy/setup-rerun.test.ts
- [ ] T040 [P] [US2] Integration test: interruption after step 4 resumes without a second `d1 create`; foreign DB → exit 3 `FOREIGN_DATABASE`; account mismatch → exit 3 unless `--switch-account`; existing worker without manifest → exit 3 unless `--adopt-existing-worker`; manifest reconstructed on a "new workstation"; `--rotate-ip-salt` uploads a new salt; fake-Wrangler log contains no `delete` invocation in tests/integration/deploy/setup-guards.test.ts

### Implementation for User Story 2

- [ ] T041 [US2] Implement per-step `detect()` returning `unchanged` and resume pointer persistence in scripts/lib/setup-steps/*.ts and scripts/lib/installation.ts
- [ ] T042 [US2] Implement `reconstructFromHosting()` in scripts/lib/installation.ts
- [ ] T043 [US2] Implement account/adopt/foreign-database guards in scripts/lib/setup-steps/02-login-account.ts, 04-database.ts and 10-deploy.ts

---

## Phase 5: User Story 3 - Every change validated automatically (Priority: P2)

**Independent Test**: quickstart Scenario D.

### Tests for User Story 3 ⚠️

- [x] T044 [P] [US3] Unit tests in a temp git repo: modified or deleted existing migration fails, added passes, numbering gap fails, fresh apply + `PRAGMA foreign_key_check` in tests/unit/scripts/deploy/check-migrations.test.ts
- [x] T045 [P] [US3] Unit tests: detects 32-hex account id, D1 UUID, concrete `*.workers.dev` host, token-like strings; ignores `tests/fixtures/**` and `{{…}}` placeholders; output redacted with path:line in tests/unit/scripts/deploy/check-portability.test.ts
- [x] T046 [P] [US3] Unit tests: infra paths changed + missing/empty `## Rollback` → exit 1; non-infra change passes in tests/unit/scripts/deploy/check-rollback-note.test.ts
- [x] T047 [P] [US3] Static tests of .github/workflows/ci.yml (every contract step present, no `secrets.` reference, `permissions: contents: read`, third-party actions pinned to 40-hex SHAs, `scripts-windows` job on `windows-latest`) in tests/unit/scripts/deploy/ci-workflow.test.ts

### Implementation for User Story 3

- [x] T048 [P] [US3] Implement scripts/check-migrations.ts (research R12)
- [x] T049 [P] [US3] Implement scripts/check-portability.ts
- [x] T050 [P] [US3] Implement scripts/check-rollback-note.ts
- [x] T051 [P] [US3] Create .gitleaks.toml (default rules + `WM-` access key and recovery code rules; allowlist `tests/fixtures/**` only)
- [ ] T052 [P] [US3] Add dev-only lint/format configuration eslint.config.js and .prettierrc.json plus scripts `lint`, `format:check`, `typecheck` in package.json (skip parts already provided by earlier features)
- [x] T053 [US3] Create .github/workflows/ci.yml per contracts/workflows.md (jobs `validate`, `e2e`, `secret-scan`, `actionlint`, `scripts-windows`)
- [x] T054 [P] [US3] Create .github/pull_request_template.md with required `## Rollback` section guidance

---

## Phase 6: User Story 4 - Automatic deployment from main (Priority: P2)

**Independent Test**: quickstart Scenarios E and F.

### Tests for User Story 4 ⚠️

- [ ] T055 [P] [US4] Integration test with fake Wrangler: local-manifest mode; `--ci` env-only mode without manifest; missing env → exit 2; pending migrations → time-travel bookmark recorded before `migrations apply` (invocation order); failing migration → no `deploy` invocation, bookmark printed; smoke failure → exit 1 and no `delete`; `$GITHUB_STEP_SUMMARY` contains URL/version/buildId/bookmark; only missing setting keys inserted; stdin closed (never prompts) in tests/integration/deploy/deploy.test.ts
- [x] T056 [P] [US4] Static tests of .github/workflows/deploy.yml (`workflow_run` of `CI` on `main` + `workflow_dispatch`, preflight `configured` gating via env, `concurrency: deploy-main` without cancel, `contents: read`, account id from `vars.CLOUDFLARE_ACCOUNT_ID || secrets.CLOUDFLARE_ACCOUNT_ID`, no `echo` of secrets) in tests/unit/scripts/deploy/deploy-workflow.test.ts

### Implementation for User Story 4

- [ ] T057 [US4] Implement scripts/deploy.ts per contracts/scripts-cli.md (depends T022, T023, T033)
- [x] T058 [US4] Create .github/workflows/deploy.yml per contracts/workflows.md
- [x] T059 [US4] Write docs/CI_SETUP.md (custom token with exactly Workers Scripts Edit / D1 Edit / Account Settings Read; `gh secret set` / `gh variable set` and UI steps; enabling Actions in forks; fork guide; transfer guide using 007 backup/restore; optional `production` environment reviewers; rollback policy section `#rollback-policy` with 7-day window)

---

## Phase 7: User Story 5 - Local full-stack development (Priority: P3)

**Independent Test**: quickstart Scenario A.

### Tests for User Story 5 ⚠️

- [ ] T060 [P] [US5] Integration tests: `--no-serve` idempotent; `--no-vite` serves `/api/v1/health` and `/` on 8787; `--seed-demo` loads demo rows; `--reset` requires typed `reset`/`--confirm reset` and deletes only `.wrangler/state` in tests/integration/deploy/dev.test.ts

### Implementation for User Story 5

- [ ] T061 [US5] Implement scripts/dev.ts (uses scripts/lib/local-env.ts; spawns `wrangler dev --config wrangler.dev.jsonc` and Vite with Windows-safe spawning and signal forwarding; flags per contract)
- [ ] T062 [P] [US5] Ensure Vite dev proxy `/api` → `http://localhost:8787` in apps/web/vite.config.ts (coordinate with 005-game-board-and-member-experience; add only if absent)

---

## Phase 8: User Story 6 - Diagnose an installation (Priority: P3)

**Independent Test**: six seeded misconfigurations each reported.

### Tests for User Story 6 ⚠️

- [ ] T063 [P] [US6] Integration tests: healthy → all PASS exit 0; seeded Node-version, logged-out, missing `wrangler.jsonc`, unreachable DB, pending migration, missing `IP_HASH_SALT` → each FAIL with remediation, exit 1; quota 75 % → WARN exit 0 in tests/integration/deploy/doctor.test.ts
- [ ] T064 [P] [US6] Unit test asserting scripts/lib/limits.ts constants equal the limits table in docs/FREE_TIER_BUDGET.md in tests/unit/scripts/deploy/limits.test.ts

### Implementation for User Story 6

- [ ] T065 [P] [US6] Implement Free-plan limit constants in scripts/lib/limits.ts
- [ ] T066 [US6] Implement scripts/doctor.ts per contracts/scripts-cli.md
- [ ] T067 [US6] Write docs/FREE_TIER_BUDGET.md (limits verified from official Cloudflare docs with verification date and links; 25/50/100/250-player capacity estimate with stated per-player assumptions; 5 cron triggers/account; 10 databases/account; Time Travel 7 days; optional non-free costs: custom domain, Workers Paid)

---

## Phase 9: User Story 7 - Clean-room installation (Priority: P3)

- [ ] T068 [US7] Add "Clean-room acceptance test" procedure (fresh machine/account, only published docs, step list with expected results, what proves independence) to docs/INSTALL.md
- [ ] T069 [US7] Execute quickstart Scenarios C and F in a dedicated test account and test repository (never the project's production account, C-21) and record PASS/FAIL per step in specs/008-cloudflare-bootstrap-and-github-cicd/quickstart.md validation log
- [ ] T070 [US7] Have a person not involved in development execute Scenario G (clean-room) and record results in specs/008-cloudflare-bootstrap-and-github-cicd/quickstart.md validation log

---

## Phase 10: Polish & Cross-Cutting Concerns

- [ ] T071 [P] Record timings for SC-801, SC-804, SC-805, SC-809 in specs/008-cloudflare-bootstrap-and-github-cicd/quickstart.md validation log
- [ ] T072 [P] Add FR-801…FR-830 / SC-801…SC-809 rows to docs/TRACEABILITY.md
- [ ] T073 Run specs/008-cloudflare-bootstrap-and-github-cicd/quickstart.md Scenarios A, B, D, E and confirm `git status` clean after each

---

## Dependencies & Execution Order

- Phase 1 → Phase 2 → stories → Phase 10.
- US1 → US2 (US2 extends step modules). The CI `e2e` job (T053) also needs `tests/fixtures/synthetic/demo.sql` from 009-simulation-and-balancing; until then it runs without `--seed-demo`. US3 independent of US1/US2 except the `e2e` job needs US5's `npm run dev -- --no-vite` (T061). US4 depends on US1 helpers (T033 smoke, T022). US5 depends on Phase 2 (T025). US6 depends on Phase 2. US7 depends on all.
- T034–T036, T041, T043 edit the same step files → sequential.
- 007-organiser-operations-and-data-recovery depends on T015, T017, T019, T020, T025.

### Parallel Opportunities

- T002–T005; T006–T014; T015–T020 in parallel.
- After Phase 2: US3 (T044–T054) and US5/US6 can run alongside US1.

## Parallel Example: User Story 3

```bash
Task: "Unit tests check-migrations in tests/unit/scripts/deploy/check-migrations.test.ts"
Task: "Unit tests check-portability in tests/unit/scripts/deploy/check-portability.test.ts"
Task: "Unit tests check-rollback-note in tests/unit/scripts/deploy/check-rollback-note.test.ts"
Task: "Implement scripts/check-migrations.ts"; Task: "Implement scripts/check-portability.ts"; Task: "Create .gitleaks.toml"
```

## Implementation Strategy

### MVP First

Phase 1 → Phase 2 → US1 → validate with fake Wrangler (T030) → test-account run (part of T069).

### Incremental Delivery

US1 → US2 (safe re-run is required before any real club uses setup) → US3 → US4 → US5 → US6 → US7 clean-room gate → Polish.

## Requirement coverage

| Requirement | Tasks |
|---|---|
| FR-801 | T030, T037, T047, T053 (scripts-windows), T069 |
| FR-802 | T026, T031, T034 |
| FR-803 | T011, T020, T029, T037 |
| FR-804 | T008, T017, T029 |
| FR-805 | T022, T034, T040, T043 |
| FR-806 | T003, T009, T018, T035 |
| FR-807 | T007, T016, T030, T035, T036, T040 |
| FR-808 | T030, T035 |
| FR-809 | T013, T023, T035, T039 |
| FR-810 | T027, T032, T035 |
| FR-811 | T030, T036 |
| FR-812 | T003, T030, T036 |
| FR-813 | T028, T033, T036 |
| FR-814 | T030, T036 |
| FR-815 | T012, T021, T039, T041 |
| FR-816 | T040, T043 |
| FR-817 | T040, T042 |
| FR-818 | T055, T057 |
| FR-819 | T055, T057, T058 |
| FR-820 | T063, T064, T065, T066 |
| FR-821 | T024, T025, T060, T061, T062 |
| FR-822 | T044, T047, T048, T052, T053 |
| FR-823 | T056, T058 |
| FR-824 | T059, T069 |
| FR-825 | T059 |
| FR-826 | T044, T046, T048, T050, T054, T059 |
| FR-827 | T045, T049, T051 |
| FR-828 | T003, T038 |
| FR-829 | T038, T059, T067, T068 |
| FR-830 | T068, T069, T070 |
| SC-801 | T069, T071 |
| SC-802 | T039 |
| SC-803 | T029, T030 |
| SC-804 | T071 |
| SC-805 | T069, T071 |
| SC-806 | T014, T030, T055 |
| SC-807 | T069, T070 |
| SC-808 | T063 |
| SC-809 | T060, T071 |

## Notes

- No task deploys to a production account (C-21); real-account tasks (T069, T070) use a dedicated test account.
- Commit after each task or logical group.
