# Feature Specification: ADIF Parsing and Chronological Imports

**Feature Branch**: `003-adif-parsing-and-chronological-imports`

**Created**: 2026-11-27

**Status**: Draft (clarified, planned)

**Input**: User description: "Browser ADIF parser (length-delimited fields, EOR/EOH, case, whitespace, type indicators, Unicode/UTF-8 byte-length handling, malformed/truncated records, unknown fields, .adi/.adif, drag & drop, progress for large files), field extraction (never MY_GRIDSQUARE), preview, local month filtering, earliest-N-per-month client cap, batch protocol (≤ 500 records, import token, batch index/count, merge|replace), server re-validation, idempotent inserts, replace/reconcile, recompute per affected game, error codes for too large/malformed/session expiry/quota/rate limit." Source: `WAR_MACHINES_SPEC.md` §3 (free-tier constraints), §7, §13.

## Clarifications

### Session 2026-11-27

- Q: Until when are imports for a month accepted? → A: Until month end + the game's grace days (default 3, part of each game's rules); afterwards the game is finalised and immutable. (C-1)
- Q: How is station identity established when the log lacks a station callsign? → A: Station callsign, else operator, else trust-based "assumed" (flagged); matching by base callsign against the player's callsign and approved aliases. (C-2)
- Q: How are exact same-second duplicates treated? → A: Same station, worked callsign, second, band and mode collapse to one contact. (C-4)
- Q: How many contacts does the browser send? → A: At most the game's QSO allowance of earliest eligible contacts per open month per upload; the server is authoritative and re-validates everything. (C-5)
- Q: Which modes are FT8? → A: `MODE=FT8`, or `MODE=MFSK` + `SUBMODE=FT8`; everything else (incl. MFSK without submode, FT4) is not. (C-6)
- Q (revised 2026-11-27): Which contacts are sent and stored? → A: Those whose normalised mode the target month's rules count (default: every mode); others are rejected as `MODE_NOT_ALLOWED` before the allowance cap, in the browser preview and on the server alike. Each stored QSO keeps its normalised mode. (C-6 revised, ADR-0014)
- Q: How is `TIME_ON` with only HHMM read? → A: Seconds = 00. (C-8)
- Q: What happens to contacts dated in a future month or in a month whose game is completed? → A: They are rejected with a reason. (C-9)
- Q: May real club logs be used as test data? → A: Only locally from the gitignored private folder; committed fixtures are synthetic. (C-10)
- Q: How are ADIF field lengths counted when the file contains non-ASCII text? → A: As UTF-8 bytes first; if that produces an implausible field boundary and counting characters produces a plausible one, characters are used and a warning is shown.
- Q: What is the maximum file size accepted by the browser? → A: 50 MB.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Parse my log in the browser and preview what will count (Priority: P1)

A member drops an `.adi`/`.adif` file (or chooses it). The browser reads it locally — even a large multi-year log — showing progress, then previews: total records, parse problems, FT8 contacts per open month, how many will be sent, locator coverage, potential shots, and contacts that will be ignored and why.

**Why this priority**: Members must see that their log was understood before anything is submitted; parsing must be correct for every common logger.

**Independent Test**: Load each fixture log (synthetic exports in the styles of common loggers, malformed and large files) in the upload page with a mocked game configuration and compare the preview numbers with expectations; no network import calls are made.

**Acceptance Scenarios**:

1. **Given** a valid log with a header and 1,000 records, **When** dropped onto the page, **Then** the preview shows 1,000 records and the per-month FT8 counts.
2. **Given** a log without a header (first character `<`), **When** parsed, **Then** all records are read.
3. **Given** fields written in lower/mixed case, with line breaks or spaces between fields, and with type indicators (e.g. `<QSO_DATE:8:D>`), **When** parsed, **Then** values are extracted correctly.
4. **Given** a record whose `NAME` or `COMMENT` contains accented or non-Latin text, **When** parsed, **Then** that record and all following records are read correctly.
5. **Given** a record carrying both `GRIDSQUARE` and `MY_GRIDSQUARE`, **When** extracted, **Then** only `GRIDSQUARE` is used as the contacted locator; a record with only `MY_GRIDSQUARE` has no contacted locator.
6. **Given** a log with a malformed tag in record 5 and a truncated last record, **When** parsed, **Then** records 1–4 and 6 onward (except the truncated one) are kept and the preview lists both problems with record numbers.
7. **Given** a 20 MB log, **When** parsed, **Then** a progress indicator advances at least once per second, the page remains usable, and parsing can be cancelled.
8. **Given** a log containing contacts from many months, **When** previewed, **Then** only FT8 contacts in currently open months are selected for sending, at most the game's allowance (earliest first) per month, and other contacts are counted as ignored by reason (not FT8, other month, future month, closed month, station mismatch, invalid).
9. **Given** a `.txt` file or a file over 50 MB, **When** selected, **Then** it is refused with a specific message.

---

### User Story 2 - Submit the import and see my updated game state (Priority: P2)

After confirming the preview, the member's selected contacts are sent in small batches. The server re-validates each contact, stores new ones, recomputes the member's results for each affected month and shows a summary.

**Why this priority**: This is how contacts become shots; depends on US1 output but the server path is independently testable.

**Independent Test**: Post batches directly to the import endpoint in the integration environment and check stored contacts, recomputed results and the response summary.

**Acceptance Scenarios**:

1. **Given** a signed-in member and 250 selected contacts for the open month, **When** submitted, **Then** one batch is sent and the response shows 250 received, inserted count, duplicates, rejections by reason and the updated score, shots, hits, consumed and remaining.
2. **Given** a batch containing a record altered to FT4, one with an invalid callsign and one for another station, **When** the server processes it, **Then** those records are rejected with `NOT_FT8`, `INVALID_CALL` and `STATION_MISMATCH` and the rest are stored.
3. **Given** a record dated in next month, and one in a month whose game is completed, **When** processed, **Then** they are rejected with `FUTURE_MONTH` and `GAME_CLOSED`.
4. **Given** the previous month's game is within its grace period, **When** contacts for that month are submitted, **Then** they are accepted and that game's results are recomputed.
5. **Given** contacts for two open months in one import, **When** processed, **Then** results for both games are recomputed.
6. **Given** a completed import, **When** the member opens their import history, **Then** it lists the import with time, mode, months and counts.

---

### User Story 3 - Repeat, partial, retried and out-of-order imports are safe (Priority: P3)

Members re-upload full logs, upload partial logs in any order, or lose connection mid-import. Nothing is ever counted twice, and earlier contacts uploaded later correctly take their chronological place in the allowance.

**Why this priority**: Prevents duplicate scoring and unfair allowance accounting — an explicit acceptance criterion of the product.

**Independent Test**: In the integration environment, replay the same batches several times, in different orders and split differently, and compare stored contacts and results with a single clean import.

**Acceptance Scenarios**:

1. **Given** a log already imported, **When** uploaded again, **Then** 0 contacts are inserted and results are unchanged.
2. **Given** a batch whose response was lost, **When** the same batch is resent, **Then** the original result is returned and nothing changes.
3. **Given** the second half of a month's log imported before the first half, **When** both are imported, **Then** results equal those of importing the whole log at once.
4. **Given** the same batch identifier resent with different content, **When** processed, **Then** it is refused as a batch conflict.
5. **Given** an interrupted import (network loss or session expiry after batch 2 of 3), **When** the member signs in again in the same tab and resumes, **Then** the import completes without reselecting the file and without duplicates.

---

### User Story 4 - Explicitly correct a month by replacing my contacts (Priority: P4)

A member who corrected their log can choose "replace" for the open month(s): after the whole import arrives, previously stored contacts for those months that are not in the new import are removed and results recomputed.

**Why this priority**: Corrections are rare but must never happen by accident.

**Independent Test**: Import set A, then replace with set B for the same month; stored contacts equal B (for that month) and results equal a clean import of B.

**Acceptance Scenarios**:

1. **Given** stored contacts A for November, **When** the member replaces November with B, **Then** after the final batch only B's contacts remain for November and other months are untouched.
2. **Given** a replace import interrupted before all batches arrive, **When** it stops, **Then** no contacts are deleted (only additions applied).
3. **Given** a replace request for a month whose game is completed, **When** submitted, **Then** it is refused with `GAME_CLOSED`.
4. **Given** the member selects replace, **When** they confirm, **Then** the page first states how many stored contacts may be removed and requires explicit confirmation.

---

### User Story 5 - Clear, recoverable errors (Priority: P5)

When something goes wrong — file too large, malformed content, session expired, daily service quota exhausted, too many requests — the member sees a specific explanation and what to do next.

**Why this priority**: Required for a trustworthy experience on a free-tier service with limits.

**Independent Test**: Trigger each error condition in integration and browser tests and check the error code and message.

**Acceptance Scenarios**:

1. **Given** a batch over the size limit, **When** posted, **Then** the response is `PAYLOAD_TOO_LARGE` or `BATCH_TOO_LARGE` and nothing is stored.
2. **Given** an expired session, **When** a batch is posted, **Then** the response is `UNAUTHENTICATED` (reason: expired) and the page offers sign-in and resume.
3. **Given** the member exceeds the import rate limit, **When** posting, **Then** the response is `RATE_LIMITED` with a retry time, and the page waits/offers retry.
4. **Given** the service's daily database quota is exhausted, **When** posting, **Then** the response is `QUOTA_EXCEEDED` with a message to try again after the daily reset.
5. **Given** a structurally invalid request body, **When** posted, **Then** the response is `VALIDATION_FAILED` with the offending field path.

### Edge Cases

- Empty file or file with header only → `NO_RECORDS` message.
- Field length larger than the remaining file → record discarded as truncated.
- Non-numeric or negative field length → tag skipped, parsing resumes at the next `<`.
- `<EOR>`/`<EOH>` written as `<eor>` or with a length/type (`<EOR:0>`) → recognised.
- Same field twice in a record → first value kept, warning.
- Zero-length field (`<GRIDSQUARE:0>`) → treated as absent.
- Text outside tags (comments, blank lines) → ignored.
- File with Windows/Mac line endings or a UTF-8 byte-order mark → parsed.
- Records missing `CALL`, `QSO_DATE` or `TIME_ON` → counted invalid, not sent.
- Log with > allowance FT8 contacts in a month → only the earliest N (after removing duplicates) are sent; the preview shows how many were left out.
- Member changes the station/alias set while an import is in progress → server decision at batch time is authoritative.
- Import with zero selected contacts → nothing is sent; preview explains why.
- The previous month's grace period ends while an import is in progress → later batches' records for that month are rejected `GAME_CLOSED`; already-stored ones remain.
- A batch arrives after its import has completed (late retry) → stored batch result returned.
- Two browser tabs import for the same member at the same time → one batch at a time wins; the other is refused `CONCURRENT_IMPORT` and retried, so results always reflect all stored contacts.

## Requirements *(mandatory)*

### Functional Requirements

**Parsing (browser)**

- **FR-301**: Members MUST be able to select a log via file picker or drag and drop; only `.adi`/`.adif` (case-insensitive) up to 50 MB are accepted, otherwise `UNSUPPORTED_FILE_TYPE` or `FILE_TOO_LARGE` is shown.
- **FR-302**: Parsing MUST follow ADIF's length-delimited structure: a header exists iff the first character is not `<` and ends at `<EOH>`; each record ends at `<EOR>`; line breaks have no structural meaning.
- **FR-303**: Field names and `EOR`/`EOH` markers MUST be case-insensitive; text and whitespace between fields MUST be ignored; an optional type indicator MUST be accepted and MUST NOT alter the value.
- **FR-304**: Field lengths MUST be interpreted as UTF-8 byte counts; when that interpretation leaves the next non-whitespace content not starting with `<` (and not at end of file) and a character-count interpretation does, the character count MUST be used and a `LENGTH_UNITS_CHARACTERS` warning recorded. Invalid UTF-8 MUST be replaced, never fatal. A leading byte-order mark MUST be ignored.
- **FR-305**: Malformed input MUST be handled per record: an unparsable tag or length → error, skip to next `<`; field extending past end of file or final record without `<EOR>` → record discarded with `TRUNCATED_RECORD`; duplicate field → first value kept with `DUPLICATE_FIELD` warning; zero-length field → absent; unknown fields → ignored and counted.
- **FR-306**: For any input bytes, parsing MUST terminate with a result (records + issues) and MUST NOT throw or hang.
- **FR-307**: Parsing MUST run without blocking the page, report progress (bytes processed / total) at least once per second, and be cancellable.

**Extraction, filtering and preview (browser)**

- **FR-308**: The parser MUST extract `CALL`, `STATION_CALLSIGN`, `OPERATOR`, `QSO_DATE`, `TIME_ON`, `MODE`, `SUBMODE`, `BAND`, `FREQ`, `GRIDSQUARE`; the contacted locator MUST come only from `GRIDSQUARE`; `MY_GRIDSQUARE` and other fields MUST never be used as the contacted locator.
- **FR-309**: Each extracted record MUST be normalised and classified with the same rules the server uses (`001-game-engine-maidenhead-and-scoring` FR-109–FR-115), using the member's callsign and approved aliases.
- **FR-310**: Only eligible FT8 contacts in open games (current month, or a previous month whose submission window — month end + grace days — has not closed) MUST be selected for sending; all other records MUST be counted by reason (invalid, not FT8, station mismatch, other past month, future month) and not sent.
- **FR-311**: Before selecting, duplicates MUST be collapsed by contact identity; then per open game at most `qsoAllowance` contacts MUST be selected, the earliest by the engine's total order (C-5).
- **FR-312**: Before submission the page MUST show: total records, records with issues (count by issue code and the first 20 with record numbers), FT8 contacts per open month, contacts to be sent per month, contacts left out by the allowance cap, locator coverage (% of selected contacts with a valid locator), potential shots (distinct on-board squares among selected contacts), and out-of-board / missing-locator counts. Submission MUST require explicit confirmation.
- **FR-313**: The member MUST choose merge (default) or replace; replace MUST show the months affected and require a second explicit confirmation.

**Import protocol (server)**

- **FR-314**: Selected contacts MUST be sent in sequential batches of at most 500 records and at most 256 KB, each carrying an import token (random UUID per import), batch index (0-based), batch count (at most 10 per import), mode, and the list of target games (1–2 open months); only the ten extracted fields per record are sent.
- **FR-315**: Import requests MUST require an authenticated member session and pass the state-changing request protections defined in `004-player-identity-credentials-and-sessions`.
- **FR-316**: The server MUST re-validate the request schema and every record with the shared rules (FR-309) and the game window; client classifications MUST be ignored; every rejected record MUST get one reason (`NOT_FT8`, `INVALID_CALL`, `INVALID_DATETIME`, `INVALID_BAND`, `STATION_MISMATCH`, `FUTURE_MONTH`, `GAME_CLOSED`, `GAME_NOT_LISTED`); the server MUST NOT accept client-computed results.
- **FR-317**: The server MUST refuse a batch whose records would bring the import's total records for one game above that game's `qsoAllowance` (`IMPORT_LIMIT_EXCEEDED`), and batches over 500 records (`BATCH_TOO_LARGE`) or 256 KB (`PAYLOAD_TOO_LARGE`).
- **FR-318**: Records dated in a future month MUST be rejected `FUTURE_MONTH`; records for a game that is completed or whose submission window has closed MUST be rejected `GAME_CLOSED` (C-1, C-9); records for a game not in the batch's target list MUST be rejected `GAME_NOT_LISTED`.
- **FR-319**: Imports MUST be idempotent: a contact whose identity already exists for the member MUST NOT create another contact; resending a recorded batch (same token and index) MUST return the stored batch result without changes; the same token and index with different content MUST be refused `BATCH_CONFLICT`; reusing a token with different batch count, mode or target games MUST be refused `IMPORT_TOKEN_CONFLICT`.
- **FR-320**: Each batch MUST be applied atomically: stored contacts, the batch record and the recomputed results are committed together or not at all. Results MUST never be committed from a stale view of the member's contacts: if another batch for the same member committed after this batch read the member's contacts, this batch MUST be rolled back and refused as retryable (`CONCURRENT_IMPORT`), and the page MUST retry it automatically.
- **FR-321**: After each batch, the member's results for every affected game MUST be recomputed from all of the member's stored contacts for that game with the game's frozen rules and fleet.
- **FR-322**: In replace mode, once all batches of the import are recorded, the member's stored contacts in the target games that were not received in this import MUST be deleted and results recomputed; until then only additions apply; replace for a closed/completed game MUST be refused `GAME_CLOSED`.
- **FR-323**: Each batch response MUST report received, inserted, duplicates, rejected count by reason (with up to 20 examples: record index and reason) and, per affected game, score, unique shots, hits, machines destroyed, consumed and remaining; the import's status MUST be retrievable by id and members MUST be able to list their recent imports (last 50).
- **FR-324**: The server MUST NOT store uploaded files or raw records; it MUST store only the normalised contact fields needed for replay and audit, and import metadata/counts; no record content MUST appear in logs.
- **FR-325**: Error responses MUST use stable codes with member-facing messages and next steps: client-side `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE`, `NO_RECORDS`; server-side `VALIDATION_FAILED`, `PAYLOAD_TOO_LARGE`, `BATCH_TOO_LARGE`, `IMPORT_LIMIT_EXCEEDED`, `UNAUTHENTICATED` (session missing, expired or revoked, with the reason), `CSRF_REJECTED`, `RATE_LIMITED` (with retry-after seconds), `QUOTA_EXCEEDED`, `IMPORT_TOKEN_CONFLICT`, `BATCH_CONFLICT`, `CONCURRENT_IMPORT` (retried automatically), `GAME_CLOSED`, `ACCOUNT_SUSPENDED`.
- **FR-326**: An interrupted import MUST be resumable in the same browser tab after re-authentication without reselecting the file; resending all batches with the same token MUST be safe; progress MUST show batches completed of total.
- **FR-327**: Final stored contacts and results MUST depend only on the set of contacts received, not on upload order or batch boundaries.
- **FR-328**: When a received contact has the identity of a stored one, the stored locator and station details MUST be updated only according to the deterministic preference of `001-game-engine-maidenhead-and-scoring` FR-115.
- **FR-329**: Import batch submissions MUST be rate limited per member (default 60 batches per 10 minutes, the `import` scope defined in `004-player-identity-credentials-and-sessions`); exceeding it returns `RATE_LIMITED` with the retry delay.

### Key Entities

- **ADIF file**: local only; never uploaded.
- **Parsed record**: extracted field values, record number, issues.
- **Parse issue**: code, severity (error/warning), record number, byte offset, message.
- **Selected contact**: normalised eligible FT8 contact chosen for sending.
- **Import**: one member upload session: token, mode, target games, batch count, status, counts, timestamps.
- **Import batch**: index, content fingerprint, outcome counts.
- **Stored contact**: normalised fields, identity, game, station source, first/last import.
- **Player game result**: recomputed projection per member per game (`001-…` FR-121).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-301**: 100% of a fixture corpus of at least 10 synthetic logs in the styles of common logging programs (incl. header/no-header, mixed case, type indicators, CRLF, BOM, UTF-8 text) parse to the expected field values.
- **SC-302**: A 20 MB log (~100,000 records) is parsed and previewed in ≤ 10 s on a mid-range laptop, with progress updates at least every second.
- **SC-303**: 10,000 randomly mutated/truncated inputs cause 0 crashes and 0 parses over 2 s each.
- **SC-304**: Re-uploading the same log 3 times and retrying any batch yields 0 additional stored contacts and unchanged results.
- **SC-305**: For every tested split/order permutation (≥ 50) of a month's log, results equal a single upload in 100% of cases.
- **SC-306**: A member with a full monthly allowance (250 contacts) completes an import in ≤ 1 batch per open month and under 30 s from file selection on a broadband connection.
- **SC-307**: Every error code listed in FR-325 is exercised by an automated test that checks the code and the member-facing message.
- **SC-308**: Inspection of stored data and logs after the test suite finds 0 raw ADIF fragments or uploaded files.

## Assumptions

- Account registration, sign-in, sessions, origin checks and rate-limit storage are provided by `004-player-identity-credentials-and-sessions`; a first-time member registers there and then imports (the "Join" flow composes both).
- The list of open games with their windows and allowances, and lazy creation of the current game, come from `006-leaderboards-history-and-game-lifecycle` (via the current-game information the page already loads).
- The board/summary views after import are part of `005-game-board-and-member-experience`.
- 50 MB covers multi-decade logs (~250,000 records); larger logs can be trimmed by the member.
- Rate-limit defaults are generous for honest use (a full re-import needs ≤ 4 batches) and are owned by `004-player-identity-credentials-and-sessions`.
