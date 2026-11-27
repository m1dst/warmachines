---

description: "Task list for 004-player-identity-credentials-and-sessions"
---

# Tasks: Player Identity, Credentials and Sessions

**Input**: Design documents from `/specs/004-player-identity-credentials-and-sessions/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/auth-api.md, contracts/cookie-and-csrf.md

**Tests**: REQUESTED (Constitution VII). Every story begins with tests that MUST fail before implementation. Unit tests are co-located `*.test.ts` (Vitest 4.1); Worker + D1 integration tests live in `tests/integration/` (`@cloudflare/vitest-pool-workers`); browser tests in `tests/e2e/` (Playwright).

**Organization**: Grouped by user story (spec.md US1–US6).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: US1…US6 from spec.md

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Test harness and environment typing used by every story.

- [ ] T001 Create Workers integration test config in `tests/integration/vitest.config.ts` using `@cloudflare/vitest-pool-workers` with a D1 binding `DB`, applying `migrations/` via `applyD1Migrations` in `tests/integration/setup/apply-migrations.ts` (extend if an earlier feature created it)
- [ ] T002 [P] Create request helpers in `tests/integration/helpers/request.ts` (JSON body, `Origin` = test origin, cookie jar parsing `Set-Cookie`) and an injectable clock in `tests/integration/helpers/clock.ts`
- [ ] T003 [P] Declare Worker bindings in `apps/worker/src/env.ts`: `DB: D1Database`, `IP_HASH_SALT: string`, `TURNSTILE_SITE_KEY?: string`, `TURNSTILE_SECRET_KEY?: string`, `ALLOWED_DEV_ORIGIN?: string`
- [ ] T004 [P] Add `IP_HASH_SALT`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `ALLOWED_DEV_ORIGIN` placeholders (no values) to `.dev.vars.example` and document them as secrets/vars in `wrangler.jsonc.example` (coordinate with 008)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Schema, error envelope, HTTP pipeline, crypto, rate limiting, sessions — required by all stories.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [ ] T005 Write failing schema test in `tests/integration/schema/schema.test.ts` asserting all 14 tables of data-model.md exist with their CHECK constraints (e.g. `status IN ('active','suspended','deleted')`, `kind IN ('access_key','recovery_code')`, `fleet_revealed = 0 OR finalised_at IS NOT NULL`), UNIQUE constraints (`players.callsign`, `player_aliases.callsign`, `sessions.token_hash`, `qsos(player_id, fingerprint)`, `imports(player_id, client_token)`) and partial unique indexes `credentials_live_access_key_uq` and `credentials_live_recovery_uq`
- [ ] T006 Write `migrations/0001_initial.sql` creating every table, column, CHECK, FK (no `ON DELETE CASCADE`) and index exactly as in `specs/004-player-identity-credentials-and-sessions/data-model.md`, with a header comment giving the rollback procedure (pre-release: recreate database; post-release: restore from backup) (depends on T005)
- [ ] T007 [P] Write failing unit test `packages/shared/src/errors.test.ts` asserting every code in 006 `contracts/api-v1.md` §Error codes exists with its HTTP status
- [ ] T008 [P] Implement `packages/shared/src/errors.ts` (`ErrorCode` union, `ERROR_STATUS` map, default messages) to pass T007
- [ ] T009 [P] Write failing unit tests `apps/worker/src/auth/crypto.test.ts` (sha256 known vectors, `constantTimeEqual`, `randomBytes` length) and implement `apps/worker/src/auth/crypto.ts`
- [ ] T010 [P] Write failing unit tests `apps/worker/src/http/csrf.test.ts` (content-type variants incl. `application/json; charset=utf-8`, missing/mismatched `Origin`, `ALLOWED_DEV_ORIGIN`) and `apps/worker/src/http/json.test.ts` (4 KB limit via `Content-Length` and streamed body, malformed JSON → `VALIDATION_FAILED`)
- [ ] T011 Implement `apps/worker/src/http/errors.ts` (envelope `{error:{code,message,details?},requestId}`), `apps/worker/src/http/json.ts`, `apps/worker/src/http/csrf.ts` to pass T010
- [ ] T012 Implement `apps/worker/src/http/router.ts`, `apps/worker/src/http/securityHeaders.ts` (API CSP `default-src 'none'; frame-ancestors 'none'`, HSTS, nosniff, `Referrer-Policy: no-referrer`, Permissions-Policy, COOP, `no-store` helper) and `apps/worker/src/http/log.ts` (allow-listed fields only), and wire the pipeline in `apps/worker/src/index.ts`
- [ ] T013 Write integration test `tests/integration/auth/csrf-headers.test.ts`: foreign/missing Origin and `text/plain` POSTs → `403 CSRF_REJECTED`; `OPTIONS` → `403`; no `Access-Control-Allow-*` header on any response; security headers present on `/api/v1/health` and on errors
- [ ] T014 [P] Create static security headers in `apps/web/public/_headers` exactly as contracts/cookie-and-csrf.md §5 (SPA CSP incl. `https://challenges.cloudflare.com`, `frame-ancestors 'none'`)
- [ ] T015 [P] Write failing tests `apps/worker/src/auth/rateLimit.test.ts` (window start/end maths, IPv6 /64 truncation, missing salt throws) and `tests/integration/auth/rate-limit.test.ts` (upsert counting, `429` with `Retry-After` and `details.retryAfterSeconds`)
- [ ] T016 Implement `apps/worker/src/auth/ipHash.ts` and `apps/worker/src/auth/rateLimit.ts` with the scope table of contracts/cookie-and-csrf.md §4 (depends on T009, T015)
- [ ] T017 [P] Write failing tests and implement `apps/worker/src/auth/settings.ts` (typed reader for `registration_mode` default `"open"`, `leaderboard_visibility` default `"public"`, `retention` default `{sessionPurgeDays:30,auditRetentionDays:180,qsoRetentionMonths:null}`) in `apps/worker/src/auth/settings.test.ts`
- [ ] T018 [P] Write failing tests and implement `apps/worker/src/auth/audit.ts` (enumerated event names and detail keys from data-model.md `audit_log`; rejects unknown keys) in `apps/worker/src/auth/audit.test.ts`
- [ ] T019 Write failing tests `tests/integration/auth/sessions.test.ts` (token 32 bytes, stored `sha256:` hash only, cookie `__Host-wm_session; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`, reasons `missing|expired|revoked`, non-active player ⇒ `revoked`, `last_seen_at` updated at most hourly)
- [ ] T020 Implement `apps/worker/src/auth/sessions.ts` and `apps/worker/src/auth/principal.ts` to pass T019 (depends on T009, T019)

**Checkpoint**: Schema migrated, pipeline enforces CSRF/headers, sessions resolvable — stories can start.

---

## Phase 3: User Story 1 - Claim my callsign on first upload (Priority: P1) 🎯 MVP

**Goal**: Register a callsign atomically, return a one-time key, start a session.

**Independent Test**: Register `G4ABC` on an empty install; key format correct and returned once; `/auth/me` shows `G4ABC`; DB holds only a verifier.

### Tests for User Story 1 ⚠️

- [ ] T021 [P] [US1] Unit tests `apps/worker/src/auth/accessKey.test.ts`: 26 Crockford symbols, display `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX`, 130 bits, normalisation (case, spaces, hyphens, missing `WM`, `O→0`, `I/L→1`), wrong length rejected
- [ ] T022 [P] [US1] Unit tests `apps/worker/src/auth/verifier.test.ts`: `sha256:` + 64 hex, domain prefixes `war-machines/access-key/v1\0` and `war-machines/recovery-code/v1\0` produce different verifiers for the same input
- [ ] T023 [P] [US1] Integration tests `tests/integration/auth/register.test.ts`: open mode success (`201`, cookie, key once, `/auth/me`), prefix/suffix normalisation (`EA8/G4ABC/P` → `G4ABC`), `CALLSIGN_TAKEN` for existing callsign and approved alias, `REGISTRATION_CLOSED`, `NOT_ALLOWLISTED` then success after allowlisting, `VALIDATION_FAILED` for callsign > 20 chars and display name > 40 chars, `PAYLOAD_TOO_LARGE` > 4 KB, `RATE_LIMITED` on 6th attempt/hour/IP, verifier stored and no plaintext in `credentials`
- [ ] T024 [P] [US1] Integration test `tests/integration/auth/register-concurrency.test.ts`: 50 parallel registrations of one callsign ⇒ exactly one `201`, 49 `409 CALLSIGN_TAKEN`, one `players` row, one credential (SC-401)
- [ ] T025 [P] [US1] Integration test `tests/integration/auth/turnstile.test.ts` with mocked `fetch`: configured + valid token ⇒ `201`; missing/invalid token or siteverify network error ⇒ `403 TURNSTILE_FAILED` and no player row; unconfigured ⇒ no token needed
- [ ] T026 [P] [US1] E2E test `tests/e2e/auth-join.spec.ts`: join flow shows key once, Continue disabled until "I have saved my key" is ticked, reload never shows key again, upload resumes after a simulated failed first batch in the same session (FR-407, FR-408; UI from 005)

### Implementation for User Story 1

- [ ] T027 [P] [US1] Implement `apps/worker/src/auth/accessKey.ts` (generate, format, normalise for `WM`/`WR` prefixes) to pass T021
- [ ] T028 [P] [US1] Implement `apps/worker/src/auth/verifier.ts` to pass T022
- [ ] T029 [P] [US1] Implement `apps/worker/src/auth/turnstile.ts` (siteverify POST with secret, response, remoteip; fail closed) to pass T025
- [ ] T030 [P] [US1] Add auth types `RegisterRequest`, `RegisterResponse`, `MeResponse`, `PlayerSummary`, `SessionInfo` to `packages/shared/src/api.ts` per contracts/auth-api.md
- [ ] T031 [US1] Implement `apps/worker/src/auth/registration.ts`: validate (callsign via `packages/shared/src/callsign.ts` base normalisation, 3–20 chars; display name 1–40 printable), mode/allowlist/alias pre-checks, atomic `db.batch` claim per research R5, audit `player.registered` (depends on T027, T028, T020, T016)
- [ ] T032 [US1] Implement `POST /api/v1/auth/register` and `GET /api/v1/auth/me` in `apps/worker/src/routes/auth.ts` with `Cache-Control: no-store` and register them in `apps/worker/src/http/router.ts` (depends on T031)

**Checkpoint**: US1 fully functional and testable independently (MVP).

---

## Phase 4: User Story 2 - Sign in on another device (Priority: P1)

**Goal**: Callsign/alias + key sign-in with generic failures and failure rate limits.

**Independent Test**: Register, drop cookie, sign in with formatting variants; wrong key/unknown callsign give identical `401`.

### Tests for User Story 2 ⚠️

- [ ] T033 [P] [US2] Integration tests `tests/integration/auth/login.test.ts`: success with lower-case/spaced/no-hyphen key, approved alias as identifier, existing sessions unaffected; unknown callsign, deleted player, wrong key, malformed key ⇒ byte-identical `401 INVALID_CREDENTIALS` bodies (except `requestId`); no new `players`/`credentials` rows after failures; suspended + correct key ⇒ `403 ACCOUNT_SUSPENDED`
- [ ] T034 [P] [US2] Integration test `tests/integration/auth/login-rate-limit.test.ts`: 11th failure/15 min/IP ⇒ `429` even with correct key; 6th failure/15 min/callsign ⇒ `429`; successes not counted (SC-407)
- [ ] T035 [P] [US2] Unit test `apps/worker/src/auth/login.test.ts`: unknown-callsign path still computes one verifier and compares against the dummy verifier
- [ ] T036 [P] [US2] E2E test `tests/e2e/auth-signin.spec.ts`: second browser context signs in with callsign + key and reaches My Board; wrong key shows generic message

### Implementation for User Story 2

- [ ] T037 [US2] Implement `apps/worker/src/auth/login.ts` (single JOIN read of player + live key + aliases, constant-time compare, failure accounting on `login-ip`/`login-call`, audit `auth.login_failed`) to pass T033–T035
- [ ] T038 [US2] Implement `POST /api/v1/auth/login` in `apps/worker/src/routes/auth.ts` and add `LoginRequest`/`LoginResponse` to `packages/shared/src/api.ts` (depends on T037)

**Checkpoint**: US1 + US2 work independently.

---

## Phase 5: User Story 3 - Manage my sessions and key (Priority: P2)

**Goal**: Logout, logout-all, 30-day expiry, rotation requiring the current key.

**Independent Test**: Three sessions; logout one; logout all; rotate; verify exactly the expected sessions fail next request.

### Tests for User Story 3 ⚠️

- [ ] T039 [P] [US3] Integration tests `tests/integration/auth/logout.test.ts`: logout revokes only current (`revoked_reason='logout'`), `{all:true}` revokes all (`'logout_all'`, `sessionsRevoked` count), without a valid session ⇒ `401 UNAUTHENTICATED` that still clears the cookie, cookie cleared with `Max-Age=0` on success
- [ ] T040 [P] [US3] Integration tests `tests/integration/auth/rotate-key.test.ts`: requires session (`401 UNAUTHENTICATED`) and correct `currentAccessKey` (`401 INVALID_CREDENTIALS`); success returns new key once, old key fails login, other sessions `'rotated'`, current continues; 6th rotation/hour ⇒ `429`; concurrent rotate + logout-all leaves exactly one live key
- [ ] T041 [P] [US3] Integration test `tests/integration/auth/session-expiry.test.ts`: clock + 30 days ⇒ `/auth/me` `reason:"expired"`, session-required route ⇒ `401 UNAUTHENTICATED` `details.reason:"expired"`; activity does not extend expiry; the response to an expired or revoked cookie carries a clearing `Set-Cookie` (`Max-Age=0`)

### Implementation for User Story 3

- [ ] T042 [US3] Add `revokeCurrent`, `revokeAllForPlayer(exceptSessionId?)` to `apps/worker/src/auth/sessions.ts` and implement `POST /api/v1/auth/logout` in `apps/worker/src/routes/auth.ts` with audit `auth.logout_all` (depends on T039)
- [ ] T043 [US3] Implement `apps/worker/src/auth/rotation.ts` (one batch: revoke live key `'rotated'`, insert new verifier, revoke other sessions, audit `auth.key_rotated`) and `POST /api/v1/auth/rotate-key` in `apps/worker/src/routes/auth.ts` (depends on T040)

**Checkpoint**: US3 independently testable.

---

## Phase 6: User Story 4 - Recover a lost key (Priority: P2)

**Goal**: Organiser-issued 72 h single-use code; redemption issues a new key; data untouched.

**Independent Test**: Issue code (statements), sessions revoked; redeem; new key works, old fails, reuse fails, QSOs/results unchanged.

### Tests for User Story 4 ⚠️

- [ ] T044 [P] [US4] Integration tests `tests/integration/auth/recovery.test.ts`: issuance statements revoke all sessions (`'recovery'`) and supersede older live code (`'superseded'`); existing key still valid until redemption; redemption returns new key + session, old key `'recovered'`, code `used_at` set; reused/expired (clock + 72 h)/superseded/wrong-callsign codes ⇒ identical `401 RECOVERY_INVALID`; suspended ⇒ `403 ACCOUNT_SUSPENDED`; Turnstile enforced when configured; `recover-ip`/`recover-call` limits ⇒ `429`
- [ ] T045 [P] [US4] Integration test `tests/integration/auth/recovery-preserves-data.test.ts`: snapshot `qsos`, `game_results`, `player_aliases`, `players.callsign` before issuance and after redemption ⇒ identical (SC-406); registering the callsign at any point ⇒ `409 CALLSIGN_TAKEN` (FR-421)
- [ ] T046 [P] [US4] E2E test `tests/e2e/auth-recovery.spec.ts`: Recover view redeems a seeded code and shows the new key with the same acknowledgement gate

### Implementation for User Story 4

- [ ] T047 [P] [US4] Implement `issueRecoveryStatements(callsign, verifier, now)` in `apps/worker/src/auth/adminStatements.ts` (supersede live code, insert code with `expires_at = now + 72h`, revoke sessions, audit `recovery.issued`) — consumed by 007's `npm run admin -- recovery issue`
- [ ] T048 [US4] Implement `apps/worker/src/auth/recovery.ts` (verify code, one batch: mark used, revoke old key `'recovered'`, insert new key, create session, audit `recovery.redeemed`) and `POST /api/v1/auth/recover` in `apps/worker/src/routes/auth.ts`; add `RecoverRequest`/`RecoverResponse` to `packages/shared/src/api.ts` (depends on T044, T047)

**Checkpoint**: US4 independently testable.

---

## Phase 7: User Story 5 - Control my personal data (Priority: P3)

**Goal**: Export, deletion request, organiser deletion processing, retention purge.

**Independent Test**: Export matches stored rows; request + process deletion; callsign re-registrable; completed standings intact.

### Tests for User Story 5 ⚠️

- [ ] T049 [P] [US5] Integration tests `tests/integration/privacy/export.test.ts`: `format:"war-machines-export/v1"`, all own QSOs across pages of 5,000 via `qsoCursor`, no keys named `verifier`, `token_hash`, `ip_hash`, `fleet_seed` or `cells_json` and no unhit machine cell of any game (Constitution V), no other player's rows, `Content-Disposition: attachment`, `no-store`
- [ ] T050 [P] [US5] Integration tests `tests/integration/privacy/deletion-request.test.ts`: `confirmCallsign` mismatch ⇒ `400 VALIDATION_FAILED`; success ⇒ `202` pending; repeat returns original timestamp; `GET /me/deletion-request` status; nothing deleted
- [ ] T051 [P] [US5] Integration tests `tests/integration/privacy/deletion-processing.test.ts`: `deletePlayerStatements` removes sessions, credentials, aliases, QSOs, imports, import_batches, non-completed `game_results`; keeps completed `game_results` with `final_rank`; player row `DELETED-<id>`, `status='deleted'`; callsign registrable by a new player (SC-410)
- [ ] T052 [P] [US5] Integration tests `tests/integration/privacy/retention.test.ts`: `purgeExpired(now)` deletes sessions expired/revoked > 30 days, audit rows > 180 days, expired `rate_limits`; leaves QSOs when `qsoRetentionMonths` is null

### Implementation for User Story 5

- [ ] T053 [P] [US5] Implement `apps/worker/src/privacy/export.ts` (paged assembly, explicit column lists excluding secrets)
- [ ] T054 [P] [US5] Implement `deletePlayerStatements(playerId, now)` in `apps/worker/src/auth/adminStatements.ts` following data-model.md §Deletion processing (consumed by 007's `npm run admin -- player delete`)
- [ ] T055 [P] [US5] Implement `apps/worker/src/privacy/retention.ts` (`purgeExpired(db, now, retention)` with bounded deletes) and call it from `apps/worker/src/scheduled.ts` (file owned by 006; add one call)
- [ ] T056 [US5] Implement `GET /api/v1/me/export`, `POST` and `GET /api/v1/me/deletion-request` in `apps/worker/src/routes/me.ts` with audit `deletion.requested`; add types to `packages/shared/src/api.ts` (depends on T049, T050, T053)

**Checkpoint**: US5 independently testable.

---

## Phase 8: User Story 6 - Organiser controls registration and aliases (Priority: P3)

**Goal**: Tested statement builders for suspension, aliases, allowlist and mode, with Worker-side effects verified.

**Independent Test**: Apply statements; verify alias uniqueness, alias registration refusal, suspension revokes sessions and blocks sign-in.

### Tests for User Story 6 ⚠️

- [ ] T057 [P] [US6] Integration tests `tests/integration/auth/organiser-controls.test.ts`: `suspendStatements` ⇒ sessions `'suspended'`, login `403 ACCOUNT_SUSPENDED`; `reinstateStatements` ⇒ login works; `approveAliasStatements` refuses alias equal to another player's callsign or alias; approved alias blocks registration; `revokeAliasStatements` sets `revoked_at`; `setRegistrationModeStatements` and `allowlist add/remove` change register outcomes; each writes an audit row

### Implementation for User Story 6

- [ ] T058 [US6] Implement `suspendStatements`, `reinstateStatements`, `approveAliasStatements`, `revokeAliasStatements`, `allowlistAddStatements`, `allowlistRemoveStatements`, `setRegistrationModeStatements` in `apps/worker/src/auth/adminStatements.ts` (pure, parameterised `{sql, params}[]`; 007 executes them via `wrangler d1 execute`) (depends on T057)

**Checkpoint**: All stories independently functional.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [ ] T059 [P] Secret-leak test `tests/integration/auth/secret-leak.test.ts`: run register/login/rotate/recover/export flows capturing `console` output and a full D1 dump; assert 0 matches for issued `WM-`/`WR-` keys, raw cookie values and raw client IPs (SC-403, FR-428)
- [ ] T060 [P] Timing budget test `tests/integration/auth/latency-budget.test.ts`: each auth route completes ≤ 50 ms wall time locally and performs ≤ 2 D1 round trips (instrumented `DB` wrapper) as a proxy for SC-409; on the deployed test installation measure p95 of 20 sequential sign-ins/registrations (≤ 1 s) and CPU via `wrangler tail`, recording both in `docs/FREE_TIER_BUDGET.md`
- [ ] T061 [P] Document authentication, recovery, rate limits, headers and retention in `docs/SECURITY.md` and the privacy notice source text in `docs/PRIVACY.md`; expose `privacy.leaderboardVisibility`, `privacy.retention` and `privacy.contact` in `GET /api/v1/config` per 006 contracts/api-v1.md (rendered by 005 Help; FR-434)
- [ ] T062 Run `specs/004-player-identity-credentials-and-sessions/quickstart.md` scenarios 1–14 locally, plus a timed run with 3 club testers from callsign entry to saved key (target ≤ 2 min, SC-402), and record results in `specs/004-player-identity-credentials-and-sessions/quickstart.md` §Results

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)** → **Foundational (Phase 2)** → user stories (Phases 3–8) → **Polish (Phase 9)**.
- External: `packages/shared/src/callsign.ts` (003) needed by T031; Join/Recover UI (005) needed by T026/T046 only; `apps/worker/src/scheduled.ts` (006) needed by T055 only.

### User Story Dependencies

- **US1 (P1)**: after Phase 2. No story dependencies.
- **US2 (P1)**: after Phase 2; tests seed players via US1 helpers or direct SQL — independent.
- **US3 (P2)**: after Phase 2; rotation reuses `verifier.ts` (T028).
- **US4 (P2)**: after Phase 2; reuses `accessKey.ts`/`verifier.ts` (T027/T028).
- **US5 (P3)**: after Phase 2.
- **US6 (P3)**: after Phase 2; shares `adminStatements.ts` with T047/T054 (sequence T047 → T054 → T058 to avoid same-file conflicts).

### Within Each User Story

- Tests first and failing → implementation → route wiring → checkpoint.

## Parallel Example: User Story 1

```bash
Task: "T021 Unit tests apps/worker/src/auth/accessKey.test.ts"
Task: "T022 Unit tests apps/worker/src/auth/verifier.test.ts"
Task: "T023 Integration tests tests/integration/auth/register.test.ts"
Task: "T024 Concurrency test tests/integration/auth/register-concurrency.test.ts"
Task: "T025 Turnstile test tests/integration/auth/turnstile.test.ts"
# then
Task: "T027 accessKey.ts"  Task: "T028 verifier.ts"  Task: "T029 turnstile.ts"  Task: "T030 api.ts auth types"
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phases 1–2 (schema, pipeline, sessions).
2. Phase 3 (US1) → validate with quickstart scenarios 1–4, 11.
3. Demo: a player can register and upload in the same session (with 003).

### Incremental Delivery

US1 → US2 (multi-device) → US3 (session hygiene) → US4 (recovery) → US5 (privacy) → US6 (organiser statements consumed by 007). Each adds value without breaking earlier stories.

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-401 | T023, T031 |
| FR-402 | T017, T023, T031, T057, T058 |
| FR-403 | T005, T006, T023, T024, T031 |
| FR-404 | T025, T029, T031, T044, T048 |
| FR-405 | T021, T023, T027, T032 |
| FR-406 | T022, T023, T028, T059 |
| FR-407 | T020, T026, T032 |
| FR-408 | T026 (UI implemented in 005) |
| FR-409 | T021, T033, T037 |
| FR-410 | T033, T035, T037 |
| FR-411 | T033, T037 |
| FR-412 | T019, T020 |
| FR-413 | T019, T041 |
| FR-414 | T039, T042 |
| FR-415 | T023, T032 |
| FR-416 | T019, T020, T041 |
| FR-417 | T040, T043 |
| FR-418 | T044, T047 |
| FR-419 | T044, T045, T048 |
| FR-420 | T044, T048 |
| FR-421 | T045, T051, T057 |
| FR-422 | T023, T033, T057, T058 |
| FR-423 | T057, T058 |
| FR-424 | T015, T016, T023, T034, T040, T044 (import-batch scope enforced by 003's import route using `rateLimit.ts`) |
| FR-425 | T010, T011, T013 |
| FR-426 | T012, T013, T014 |
| FR-427 | T010, T011, T023 |
| FR-428 | T012, T059 |
| FR-429 | T018, T031, T037, T043, T047, T048, T056, T058 |
| FR-430 | T050, T051, T054, T056 |
| FR-431 | T049, T053, T056 |
| FR-432 | T005, T006, T049 |
| FR-433 | T017, T052, T055 |
| FR-434 | T061 (rendered by 005) |
| SC-401 | T024 |
| SC-402 | T026, T062 |
| SC-403 | T059 |
| SC-404 | T033 |
| SC-405 | T039, T040, T044, T057 |
| SC-406 | T045 |
| SC-407 | T034 |
| SC-408 | T013 |
| SC-409 | T060 |
| SC-410 | T051 |

## Notes

- [P] = different files, no dependency on incomplete tasks; `routes/auth.ts`, `api.ts` and `adminStatements.ts` edits are sequential within the file.
- Verify each test fails before implementing; commit per task or logical group.
