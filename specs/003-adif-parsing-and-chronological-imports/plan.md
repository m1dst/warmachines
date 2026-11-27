# Implementation Plan: ADIF Parsing and Chronological Imports

**Branch**: `003-adif-parsing-and-chronological-imports` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/003-adif-parsing-and-chronological-imports/spec.md`

## Summary

A dependency-free, byte-level streaming ADIF parser (`packages/adif-parser`) runs in a Web Worker
inside the React upload view (`apps/web/src/features/upload/`). Records are extracted (10 fields,
never `MY_GRIDSQUARE`), normalised with `@wm/shared`, filtered to open games, de-duplicated and
capped to the earliest `qsoAllowance` per game with the engine's order, previewed, and sent in
≤ 500-record / ≤ 256 KB batches to `POST /api/v1/imports` (`apps/worker/src/routes/imports.ts`).
The Worker re-validates, merges with the member's stored contacts in memory, recomputes affected
games with `@wm/game-engine`, and commits contacts (`INSERT … SELECT … FROM json_each(?)` upsert),
batch record and `game_results` in one `db.batch()` transaction, guarded by a per-member sequence
number against concurrent batches. Replace mode deletes unseen contacts after all batches arrive.
Matches `docs/ARCHITECTURE.md` §5 (fingerprint, json_each, batch transaction), §7, §8 and
ADR-0003, ADR-0011, ADR-0012.

## Technical Context

**Language/Version**: TypeScript 5.9 strict, ESM

**Primary Dependencies**: React 19 + Vite 8 (web, existing); no parser, validation or HTTP library (hand-written schema validation in `packages/shared/src/validate.ts`, ADR-0009). Wrangler 4 for the Worker.

**Storage**: Cloudflare D1 — tables `qsos`, `imports`, `import_batches`, `game_results` (columns in data-model.md) created in `migrations/0001_initial.sql`. Browser: in-memory only (parsed records kept in the tab for resume; nothing persisted except the in-progress import token/progress in `sessionStorage`).

**Testing**: Vitest 4.1 (`npm test -w packages/adif-parser`, `npm test -w apps/web` for pure upload modules); Workers runtime + local D1 integration tests with `@cloudflare/vitest-pool-workers` (`npm run test:integration`); Playwright e2e (`npm run test:e2e`).

**Target Platform**: Evergreen browsers (Chromium, Firefox, WebKit) incl. mobile; Cloudflare Workers Free plan.

**Project Type**: Web application (SPA + Worker API) + library.

**Performance Goals**: parse 20 MB in ≤ 10 s with progress ≥ 1/s (SC-302); Worker batch handling ≤ 10 ms CPU for 500 records + recompute of ≤ 2 games with ≤ 5,000 stored contacts each; ≤ 20 D1 queries per batch.

**Constraints**: Worker Free plan: 10 ms CPU, 50 D1 queries/invocation, 100 bound parameters/statement (hence single JSON parameter + `json_each`), request body ≤ 256 KB enforced by app; no raw ADIF stored or logged (Constitution VI).

**Scale/Scope**: ≤ 250 members; typical import 1 batch; ≤ 2 open games at a time.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | Parsing in browser; one request per ≤ 500 records; json_each bulk upsert; bounded queries/CPU per batch; rate limits | PASS |
| II. Portable Deployments | No environment values in code; limits configurable via settings/rules | PASS |
| III. Server-Authoritative, Deterministic | Server re-normalises raw fields with shared rules; results computed only by engine from stored contacts; order-independent (FR-327); deterministic duplicate merge (FR-328) | PASS |
| IV. Immutable Completed Games | `GAME_CLOSED` after submission window; replace refused for closed games (FR-318, FR-322) | PASS |
| V. Hidden Information | Import responses contain only the member's own result summary (no unhit cells) | PASS |
| VI. Security & Privacy | Session + origin checks (004); minimal fields stored; no raw records in logs; payload/size/rate limits; parameterised SQL only | PASS |
| VII. Test-First / Verified Acceptance | Parser fuzz + corpus tests, integration tests for idempotency/replace/errors, e2e upload — all before implementation | PASS |
| VIII. Accessible Experience | Drop zone has keyboard-operable file button, labelled controls, progress as text + `role="progressbar"`, errors announced via `aria-live` | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/003-adif-parsing-and-chronological-imports/
├── plan.md  research.md  data-model.md  quickstart.md  tasks.md  analysis.md
├── contracts/{import-api.md, adif-fields.md}
└── checklists/{requirements.md, import.md}
```

### Source Code (repository root)

```text
packages/adif-parser/
├── package.json                       # "@wm/adif-parser", main src/index.ts, no deps
├── src/
│   ├── index.ts
│   ├── types.ts                       # AdifRecord, ParseIssue, ParseResult, ParserOptions
│   ├── issues.ts                      # issue codes/severity
│   ├── tokenizer.ts                   # byte-level state machine (tags, lengths, BOM, UTF-8/char fallback)
│   ├── parser.ts                      # createAdifParser().push(chunk)/end(); parseAdif(bytes)
│   └── extract.ts                     # toRawQso(record) → RawQso (10 fields; never MY_GRIDSQUARE)
└── test/{tokenizer,parser,extract,unicode,malformed,fuzz,corpus}.test.ts
tests/fixtures/adif/                   # synthetic corpus: wsjtx.adi, jtdx.adi, n1mm.adi, log4om.adi, lotw.adi,
                                       # hrd.adi, macloggerdx.adi, dxkeeper.adi, cloudlog.adi, noheader.adi,
                                       # utf8-names.adi, char-length.adi, crlf-bom.adi, malformed.adi, truncated.adi
packages/shared/src/
├── api.ts                             # ImportBatchRequest/Response, ImportStatus, ImportListItem (+ other features)
├── errors.ts                          # ErrorCode union incl. import codes, HTTP status map
└── validate.ts                        # tiny schema validator used by Worker routes
apps/web/src/features/upload/
├── UploadView.tsx                     # page; composes below; merge/replace choice
├── DropZone.tsx                       # drag & drop + file button; type/size checks
├── PreviewPanel.tsx                   # FR-312 numbers + issue list
├── ReplaceConfirmDialog.tsx
├── ImportProgress.tsx                 # parse % and batches n/m; cancel
├── ImportSummary.tsx                  # per-game results, rejections
├── adif.worker.ts                     # Web Worker: chunked read → parse → extract → classify/select
├── classify.ts                        # pure: normalise + open-game filter + reasons + earliest-N (uses engine)
├── batching.ts                        # pure: buildBatches(records, ≤500, ≤256KB)
├── importClient.ts                    # sequential POSTs, retries (CONCURRENT_IMPORT, network, 429), resume
├── useImport.ts                       # state machine: idle→parsing→preview→submitting→done|error|paused
├── messages.ts                        # error code → member message + next step
└── *.test.ts                          # classify, batching, importClient (fetch mocked), messages
apps/worker/src/
├── routes/imports.ts                  # POST /api/v1/imports, GET /api/v1/imports/:id, GET /api/v1/me/imports
├── imports/validate.ts                # request schema + per-record server re-validation
├── imports/process-batch.ts           # orchestration (steps in research R6)
├── imports/recompute.ts               # load rules+fleet, merge, computePlayerResult (also used by rebuild)
├── db/qsos.ts                         # listForPlayerGame, upsertJson (json_each), deleteUnseen
├── db/imports.ts                      # upsertImport, getBatch, insertBatch, list
└── db/results.ts                      # upsertGameResult statement builder
migrations/0001_initial.sql            # qsos, imports, import_batches, game_results DDL (shared migration)
apps/worker/src/lib/db-errors.ts       # D1/platform error → QUOTA_EXCEEDED / CONCURRENT_IMPORT mapping
apps/worker/test/{db-errors,process-batch}.test.ts
tests/integration/{imports,imports-idempotency,imports-order,imports-concurrency,imports-replace,imports-errors,imports-privacy,imports-budget}.test.ts
tests/e2e/upload.spec.ts
```

**Structure Decision**: Parser is a standalone package (reusable by the simulator and tests);
browser-specific orchestration lives in the upload feature folder; server logic is split into a
thin route, a pure-ish batch processor and D1 repositories so the processor can be unit-tested with
a fake DB and integration-tested with real D1.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Extra `player_seq` column with `UNIQUE(player_id, player_seq)` on `import_batches` (not listed in ARCHITECTURE §5) | Detect concurrent batches so `game_results` is never committed from a stale contact set (FR-320) | Recompute at finalisation (replays all players; breaks Worker CPU budget); single in-progress import lock (abandoned imports block members) |
