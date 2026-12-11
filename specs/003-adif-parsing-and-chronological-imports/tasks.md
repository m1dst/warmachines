---

description: "Task list for 003-adif-parsing-and-chronological-imports"
---

# Tasks: ADIF Parsing and Chronological Imports

**Input**: Design documents from `/specs/003-adif-parsing-and-chronological-imports/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/import-api.md, contracts/adif-fields.md. Feature 001 US1–US3 (shared normalisers, `dedupeQsos`, `selectConsumed`, `computePlayerResult`); feature 004 session/origin/rate-limit middleware; feature 006 `ensureGame` and `openGames`.

**Tests**: REQUESTED. Test tasks precede implementation in each story and MUST fail first.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Create `packages/adif-parser/package.json` (`"name": "@wm/adif-parser"`, `"main": "src/index.ts"`, no dependencies), `tsconfig.json`, `vitest.config.ts`
- [ ] T002 [P] Create synthetic ADIF corpus in `tests/fixtures/adif/` (`wsjtx.adi`, `wsjtx-corrected.adi`, `jtdx.adi`, `n1mm.adi`, `log4om.adi`, `lotw.adi`, `hrd.adi`, `macloggerdx.adi`, `dxkeeper.adi`, `cloudlog.adi`, `noheader.adi`, `utf8-names.adi`, `char-length.adi`, `crlf-bom.adi`, `malformed.adi`, `truncated.adi`) with a sibling `expected.json` of field values per file; synthetic callsigns only (C-10)
- [ ] T003 [P] Add a large-file generator `tests/fixtures/adif/generate-large.ts` (deterministic 20 MB / ~100,000 records; output to gitignored `.wm/fixtures/large.adi`)

---

## Phase 2: Foundational

**⚠️ CRITICAL**: blocks all stories

- [ ] T004 Add import request/response/status types exactly as contracts/import-api.md to `packages/shared/src/api.ts`
- [ ] T005 [P] Add import error codes (`VALIDATION_FAILED`, `PAYLOAD_TOO_LARGE`, `BATCH_TOO_LARGE`, `IMPORT_LIMIT_EXCEEDED`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `IMPORT_TOKEN_CONFLICT`, `BATCH_CONFLICT`, `CONCURRENT_IMPORT`, `GAME_CLOSED`, `ACCOUNT_SUSPENDED`, `INTERNAL_ERROR`) with HTTP statuses per research R9 to `packages/shared/src/errors.ts` (reuse 004's `UNAUTHENTICATED`, `CSRF_REJECTED`, `ACCOUNT_SUSPENDED`, `RATE_LIMITED`, `QUOTA_EXCEEDED` definitions; add only missing codes)
- [ ] T006 [P] Write failing tests for the schema validator (required/optional strings ≤ 64, integer ranges, arrays 1–500, UUID, `YYYY-MM`, error path reporting) in `packages/shared/test/validate.test.ts` and implement `packages/shared/src/validate.ts`
- [ ] T007 Add DDL for `qsos` (`UNIQUE(player_id, fingerprint)`, `station_source CHECK IN ('station_callsign','operator','assumed')`, `mode CHECK = 'FT8'`, indexes `(game_id, player_id, qso_at)`, `(player_id, game_id, last_import_id)`), `imports` (`UNIQUE(player_id, client_token)`, `mode CHECK IN ('merge','replace')`, `batch_count` 1–10, `status CHECK IN ('in_progress','completed')`), `import_batches` (PK `(import_id, batch_index)`, `UNIQUE(player_id, player_seq)`) and `game_results` columns per `specs/001-game-engine-maidenhead-and-scoring/data-model.md` to `migrations/0001_initial.sql`
- [ ] T008 [P] Implement D1/platform error mapper (used by 004's `apps/worker/src/http/errors.ts`) (limit-exceeded → `QUOTA_EXCEEDED` with `resetsAt` next 00:00 UTC; unique violation on `player_seq` → `CONCURRENT_IMPORT`) in `apps/worker/src/lib/db-errors.ts` with tests in `apps/worker/test/db-errors.test.ts`

**Checkpoint**: contracts compiled; migration applies locally.

---

## Phase 3: User Story 1 - Parse my log in the browser and preview what will count (Priority: P1) 🎯 MVP

**Independent Test**: `npm test -w packages/adif-parser && npm test -w apps/web -- --run src/features/upload` and `npm run test:e2e -- upload --grep preview` (network import mocked).

### Tests for User Story 1 ⚠️

- [ ] T009 [P] [US1] Write failing tokenizer tests (header iff first non-BOM byte ≠ `<`; `<EOH>`/`<EOR>` any case and with `:0`; type indicators ignored; whitespace/text between fields ignored; CRLF; chunk boundaries at every byte position of a small file give identical output) in `packages/adif-parser/test/tokenizer.test.ts`
- [ ] T010 [P] [US1] Write failing Unicode tests (UTF-8 byte lengths; character-length fallback with `LENGTH_UNITS_CHARACTERS` only when byte reading is implausible; invalid UTF-8 replaced; following records intact) in `packages/adif-parser/test/unicode.test.ts`
- [ ] T011 [P] [US1] Write failing malformed-input tests (`MALFORMED_TAG`, `INVALID_LENGTH` resync at next `<`; `TRUNCATED_RECORD` for over-long length and missing final `<EOR>`; `DUPLICATE_FIELD` first wins; zero-length = absent; unknown fields counted; empty/header-only → 0 records) in `packages/adif-parser/test/malformed.test.ts`
- [ ] T012 [P] [US1] Write failing fuzz test: 10,000 seeded mutations/truncations of corpus files never throw and each finishes < 2 s (SC-303) in `packages/adif-parser/test/fuzz.test.ts`
- [ ] T013 [P] [US1] Write failing corpus test: every `tests/fixtures/adif/*.adi` matches its `expected.json` (SC-301) in `packages/adif-parser/test/corpus.test.ts`
- [ ] T014 [P] [US1] Write failing extraction tests (10 fields mapped; `GRIDSQUARE` only for locator; record with only `MY_GRIDSQUARE` → no `gridsquare`; values trimmed; > 64 chars → `MISSING_REQUIRED_FIELD`/invalid; missing CALL/QSO_DATE/TIME_ON/MODE → `MISSING_REQUIRED_FIELD`) in `packages/adif-parser/test/extract.test.ts`
- [ ] T015 [P] [US1] Write failing classify tests (open games from `openGames` incl. previous month until `submissionClosesAt`; ignored reasons invalid/notFt8/stationMismatch/otherPastMonth/futureMonth; duplicates collapsed before cap; earliest `qsoAllowance` per game by engine order; preview figures incl. `locatorCoveragePct` over selected, `potentialShots` distinct on-board squares, `leftOutByCap`) in `apps/web/src/features/upload/classify.test.ts`
- [ ] T016 [P] [US1] Write failing Playwright preview test (drag & drop and keyboard file button; `.txt` → `UNSUPPORTED_FILE_TYPE`; 51 MB → `FILE_TOO_LARGE`; header-only → `NO_RECORDS`; preview numbers for `wsjtx.adi`; 20 MB file shows progress ≥ 1/s, stays interactive, cancel works, completes ≤ 10 s (SC-302); no `POST /imports` before confirm) in `tests/e2e/upload.spec.ts`

### Implementation for User Story 1

- [ ] T017 [US1] Implement types and issue codes in `packages/adif-parser/src/types.ts` and `packages/adif-parser/src/issues.ts`
- [ ] T018 [US1] Implement byte-level tokenizer with BOM skip, header detection, UTF-8/character length fallback and resync in `packages/adif-parser/src/tokenizer.ts`
- [ ] T019 [US1] Implement `createAdifParser` (`push`/`end`, progress callback, record cap 300,000, issue detail cap 1,000) and `parseAdif` in `packages/adif-parser/src/parser.ts`
- [ ] T020 [US1] Implement `toRawQso` in `packages/adif-parser/src/extract.ts` and exports in `packages/adif-parser/src/index.ts`
- [ ] T021 [US1] Implement `classify` (normalise via `@wm/shared`, open-game mapping, reasons, `dedupeQsos`, `selectConsumed`, preview stats via `locatorToCell`) in `apps/web/src/features/upload/classify.ts`
- [ ] T022 [US1] Implement Web Worker (1 MiB chunked `Blob.slice` reads, progress messages, cancel, returns preview + selected records) in `apps/web/src/features/upload/adif.worker.ts`
- [ ] T023 [P] [US1] Implement `DropZone.tsx` (drag & drop + labelled file button, extension and 50 MB checks) in `apps/web/src/features/upload/DropZone.tsx`
- [ ] T024 [P] [US1] Implement `PreviewPanel.tsx` (FR-312 figures, first 20 issues with record numbers, `aria-live` summary) in `apps/web/src/features/upload/PreviewPanel.tsx`
- [ ] T025 [P] [US1] Implement `ImportProgress.tsx` (`role="progressbar"`, text %, cancel) in `apps/web/src/features/upload/ImportProgress.tsx`
- [ ] T026 [US1] Implement `useImport.ts` states `idle → parsing → preview` and `UploadView.tsx` (loads `/auth/me` identity and `/games/current` `openGames`; confirm button) in `apps/web/src/features/upload/`

**Checkpoint**: Parse + preview fully working without server import.

---

## Phase 4: User Story 2 - Submit the import and see my updated game state (Priority: P2)

**Independent Test**: `npm run test:integration -- imports.test` (direct POSTs) and `npm run test:e2e -- upload --grep submit`.

### Tests for User Story 2 ⚠️

- [ ] T027 [P] [US2] Write failing batching tests (≤ 500 records and ≤ 256 KB serialized; batchIndex/batchCount; same `importToken`; `gameIds` = selected games) in `apps/web/src/features/upload/batching.test.ts`
- [ ] T028 [P] [US2] Write failing integration tests: 250-record batch → counts + per-game summary; server re-validation rejects FT4/invalid call/other station (`NOT_FT8`, `INVALID_CALL`, `STATION_MISMATCH`) regardless of client; `FUTURE_MONTH`; `GAME_CLOSED` for completed game; `GAME_NOT_LISTED`; previous month within grace accepted and recomputed; two games recomputed; stored row fields equal normalised values; `game_results` equals `computePlayerResult` over stored contacts; `GET /imports/:id` and `GET /me/imports` (own only, newest first, ≤ 50) in `tests/integration/imports.test.ts`
- [ ] T029 [P] [US2] Write failing processor unit tests with a fake repository (step order of research R6, query count ≤ 20, `IMPORT_LIMIT_EXCEEDED` when import total for a game > `qsoAllowance`) in `apps/worker/test/process-batch.test.ts`
- [ ] T030 [P] [US2] Write failing Playwright submit test (confirm → one batch for 250 contacts → summary shows inserted/duplicates/rejections and per-game score/shots/consumed/remaining; total time from file selection < 30 s on local dev (SC-306); import appears in `GET /api/v1/me/imports`) in `tests/e2e/upload.spec.ts`

### Implementation for User Story 2

- [ ] T031 [P] [US2] Implement `buildBatches` in `apps/web/src/features/upload/batching.ts`
- [ ] T032 [P] [US2] Implement repositories `listForPlayerGame`, `upsertJson` (single JSON parameter `INSERT INTO qsos … SELECT … FROM json_each(?1) … ON CONFLICT(player_id, fingerprint) DO UPDATE` with `last_import_id`, `preferLocator` and station-precedence `CASE`), `deleteUnseen` in `apps/worker/src/db/qsos.ts`
- [ ] T033 [P] [US2] Implement `upsertImport`, `getBatch`, `insertBatch` (with `player_seq`), `getImport`, `listImports` in `apps/worker/src/db/imports.ts` and `upsertGameResult` in `apps/worker/src/db/results.ts`
- [ ] T034 [US2] Implement request schema and per-record server re-validation (`normaliseQso`, game resolution, reasons) in `apps/worker/src/imports/validate.ts`
- [ ] T035 [US2] Implement `recomputeForGames` (load rules + machines, merge with `mergeDuplicate`, `computePlayerResult`) in `apps/worker/src/imports/recompute.ts`
- [ ] T036 [US2] Implement `processBatch` (research R6 steps 1–11, single `db.batch()`) in `apps/worker/src/imports/process-batch.ts`
- [ ] T037 [US2] Implement routes `POST /api/v1/imports`, `GET /api/v1/imports/:id`, `GET /api/v1/me/imports` using 004's principal/CSRF helpers (`apps/worker/src/auth/principal.ts`, `apps/worker/src/http/csrf.ts`) and `rateLimit` scope `import` (60 per member per 10 min) in `apps/worker/src/routes/imports.ts` and register in `apps/worker/src/http/router.ts`
- [ ] T038 [US2] Implement `importClient.ts` (sequential POSTs) and `ImportSummary.tsx`; extend `useImport.ts` with `submitting → done` in `apps/web/src/features/upload/`

**Checkpoint**: End-to-end import works.

---

## Phase 5: User Story 3 - Repeat, partial, retried and out-of-order imports are safe (Priority: P3)

**Independent Test**: `npm run test:integration -- imports-idempotency imports-order`.

### Tests for User Story 3 ⚠️

- [ ] T039 [P] [US3] Write failing idempotency tests: same log 3× → 0 inserts, identical `game_results` (SC-304); resend recorded batch → `replayed: true`, identical body; same token+index different payload → `BATCH_CONFLICT`; token reuse with different metadata → `IMPORT_TOKEN_CONFLICT`; batch after completion → stored result; duplicate with better locator updates stored locator deterministically (FR-328) in `tests/integration/imports-idempotency.test.ts`
- [ ] T040 [P] [US3] Write failing order tests: ≥ 50 seeded split/order permutations of a month log produce results equal to one upload (SC-305); earlier contacts uploaded later displace consumed ones in `tests/integration/imports-order.test.ts`
- [ ] T041 [P] [US3] Write failing concurrency test: two batches for the same member processed concurrently → exactly one commits first, the other gets `CONCURRENT_IMPORT` or commits after; final `game_results` equals recompute over all stored contacts in `tests/integration/imports-concurrency.test.ts`
- [ ] T042 [P] [US3] Write failing client resume tests (network error/`UNAUTHENTICATED` after batch 2 of 3 → paused; after re-auth resumes from `nextBatch` with same token; `CONCURRENT_IMPORT` auto-retry with backoff ≤ 5 attempts) in `apps/web/src/features/upload/importClient.test.ts`

### Implementation for User Story 3

- [ ] T043 [US3] Add retry/backoff, pause/resume and `sessionStorage['wm.import']` progress to `apps/web/src/features/upload/importClient.ts` and `useImport.ts` (`paused` state, sign-in prompt, resume button)
- [ ] T044 [US3] Verify/adjust `processBatch` replay and conflict branches and `player_seq` guard in `apps/worker/src/imports/process-batch.ts` until T039–T041 pass

---

## Phase 6: User Story 4 - Explicitly correct a month by replacing my contacts (Priority: P4)

**Independent Test**: `npm run test:integration -- imports-replace`.

### Tests for User Story 4 ⚠️

- [ ] T045 [P] [US4] Write failing replace tests: A then replace with B → only B remains for target games, other months untouched, `deleted` reported, results equal clean B; interrupted replace (2 of 3 batches) deletes nothing; replace on closed game → `GAME_CLOSED`; out-of-order batch arrival completes on the last recorded batch in `tests/integration/imports-replace.test.ts`
- [ ] T046 [P] [US4] Write failing Playwright test for replace confirmation dialog (months listed, stored-contact count shown, second confirmation required, cancel returns to preview) in `tests/e2e/upload.spec.ts`

### Implementation for User Story 4

- [ ] T047 [US4] Implement replace completion (all batches counted in-transaction, `deleteUnseen` scoped to open target games, recompute on remaining set) in `apps/worker/src/imports/process-batch.ts`
- [ ] T048 [US4] Implement `ReplaceConfirmDialog.tsx` (uses `GET /api/v1/me/qsos` counts per month) and merge/replace choice in `apps/web/src/features/upload/UploadView.tsx`

---

## Phase 7: User Story 5 - Clear, recoverable errors (Priority: P5)

**Independent Test**: `npm run test:integration -- imports-errors` and `npm run test:e2e -- upload --grep errors`.

### Tests for User Story 5 ⚠️

- [ ] T049 [P] [US5] Write failing integration tests for every server code in FR-325: `VALIDATION_FAILED` (path), `PAYLOAD_TOO_LARGE` (257 KB), `BATCH_TOO_LARGE` (501), `IMPORT_LIMIT_EXCEEDED`, `UNAUTHENTICATED` (missing and expired), `ACCOUNT_SUSPENDED`, `RATE_LIMITED` (+`Retry-After`, 61st batch in 10 min), `QUOTA_EXCEEDED` (simulated D1 limit error), `IMPORT_TOKEN_CONFLICT`, `BATCH_CONFLICT`, `CONCURRENT_IMPORT`, `GAME_CLOSED`; missing/foreign `Origin` header → `CSRF_REJECTED` (FR-315); nothing stored on any error (SC-307) in `tests/integration/imports-errors.test.ts`
- [ ] T050 [P] [US5] Write failing message tests: every code in `packages/shared/src/errors.ts` relevant to upload has a member message and next step in `apps/web/src/features/upload/messages.test.ts`
- [ ] T051 [P] [US5] Write failing privacy test: after the integration suite, dump D1 tables and captured Worker logs; assert no ADIF tag syntax (`<CALL:`, `<EOR>`), no `gridsquare` raw keys in logs, no request bodies logged (SC-308, FR-324) in `tests/integration/imports-privacy.test.ts`
- [ ] T052 [P] [US5] Write failing Playwright error flows (session expiry mid-import → sign-in → resume; 429 → countdown + retry; 503 quota → message with reset time) in `tests/e2e/upload.spec.ts`

### Implementation for User Story 5

- [ ] T053 [US5] Implement `messages.ts` (code → message + action) in `apps/web/src/features/upload/messages.ts`
- [ ] T054 [US5] Wire error handling into `useImport.ts`/`UploadView.tsx` (`aria-live` announcements, retry/countdown, sign-in prompt)
- [ ] T055 [US5] Ensure `apps/worker/src/routes/imports.ts` logs only `requestId`, route, status, duration, error code and counts (no bodies) via 004's logger `apps/worker/src/http/log.ts`

---

## Phase 8: Polish & Cross-Cutting Concerns

- [ ] T056 [P] Measure Worker CPU and D1 query count for a 500-record batch with 5,000 stored contacts (`wrangler dev --local` + `tests/integration/imports-budget.test.ts` asserting ≤ 20 queries) and record results in `docs/FREE_TIER_BUDGET.md`
- [ ] T057 [P] Write member help "Uploading your log" (preview figures, merge vs replace, grace days, errors) in `docs/RULES.md`
- [X] T058 [P] Add FR-301–FR-329 rows to `docs/TRACEABILITY.md`
- [ ] T059 [P] Add "Related Spec Kit artifacts" links to `docs/decisions/0003-browser-side-adif-parsing.md` and `docs/decisions/0011-import-batch-protocol.md`
- [ ] T060 Run quickstart.md validation in `specs/003-adif-parsing-and-chronological-imports/quickstart.md`

---

## Dependencies & Execution Order

- Setup → Foundational (T004–T008) → stories.
- US1 depends only on feature 001 shared/engine functions (mock `/auth/me` and `/games/current` in tests).
- US2 depends on US1 types, feature 004 middleware (session, origin, rate limit helper, `players`), feature 006 `ensureGame` + `openGames`, and feature 002 fleets stored for games (`machines`).
- US3 and US4 depend on US2 (`processBatch`); US3 and US4 can proceed in parallel.
- US5 depends on US2; client-side parts (T050, T053) can start after US1.
- `importClient.ts` is touched by T038 → T043 → T054 sequentially; `process-batch.ts` by T036 → T044 → T047 sequentially; `tests/e2e/upload.spec.ts` by T016 → T030 → T046 → T052 sequentially.

### Parallel Opportunities

T002/T003; T005/T006/T008; T009–T016; T023–T025; T027–T030; T031–T033; T039–T042; T045/T046; T049–T052; T056–T059.

## Parallel Example: User Story 1

```bash
Task: "Write failing tokenizer tests in packages/adif-parser/test/tokenizer.test.ts"
Task: "Write failing Unicode tests in packages/adif-parser/test/unicode.test.ts"
Task: "Write failing malformed-input tests in packages/adif-parser/test/malformed.test.ts"
Task: "Write failing fuzz test in packages/adif-parser/test/fuzz.test.ts"
Task: "Write failing classify tests in apps/web/src/features/upload/classify.test.ts"
```

## Implementation Strategy

### MVP First

Setup + Foundational + US1: members can parse and preview logs locally (useful even before server import; validates parser against real exports via local files from `data/private/`, never committed).

### Incremental Delivery

US2 (server import) → US3 (idempotency/resume hardening) → US4 (replace) → US5 (error polish). Each increment verified by its integration/e2e suite.

## Requirement Coverage

| Requirement | Tasks |
|---|---|
| FR-301 | T016, T023 |
| FR-302 | T009, T018 |
| FR-303 | T009, T018 |
| FR-304 | T010, T018 |
| FR-305 | T011, T018, T019 |
| FR-306 | T012, T019 |
| FR-307 | T016, T022, T025 |
| FR-308 | T014, T020 |
| FR-309 | T015, T021 |
| FR-310 | T015, T021 |
| FR-311 | T015, T021 |
| FR-312 | T015, T016, T024, T026 |
| FR-313 | T046, T048 |
| FR-314 | T027, T031, T038 |
| FR-315 | T037, T049 |
| FR-316 | T028, T034 |
| FR-317 | T029, T049, T036 |
| FR-318 | T028, T034 |
| FR-319 | T039, T044 |
| FR-320 | T041, T036, T044 |
| FR-321 | T028, T035 |
| FR-322 | T045, T047 |
| FR-323 | T028, T030, T033, T037, T038 |
| FR-324 | T051, T055 |
| FR-325 | T005, T049, T050, T053, T054 |
| FR-326 | T042, T043, T052 |
| FR-327 | T040 |
| FR-328 | T032, T039 |
| FR-329 | T037, T049 |
| SC-301 | T013 |
| SC-302 | T016 |
| SC-303 | T012 |
| SC-304 | T039 |
| SC-305 | T040 |
| SC-306 | T027, T030, T056 |
| SC-307 | T049, T050, T052 |
| SC-308 | T051 |
