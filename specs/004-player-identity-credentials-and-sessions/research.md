# Research: Player Identity, Credentials and Sessions

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-11-27

All Technical Context unknowns are resolved below. Primary ADR: [`docs/decisions/0004-authentication-and-recovery.md`](../../docs/decisions/0004-authentication-and-recovery.md). Related: [`0002-d1-persistence`](../../docs/decisions/0002-d1-persistence.md), [`0008-deployment-ownership`](../../docs/decisions/0008-deployment-ownership.md), [`0009-minimal-dependencies`](../../docs/decisions/0009-minimal-dependencies.md).

## R1 — Access key format and entropy

- **Decision**: 17 bytes from `crypto.getRandomValues`, top 130 bits encoded as 26 Crockford base32 symbols (`0-9A-HJKMNP-TV-Z`), displayed `WM-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX`. Input normalisation: upper-case; drop spaces, hyphens and a leading `WM`; map `O→0`, `I→1`, `L→1`; require exactly 26 valid symbols.
- **Rationale**: 130 bits exceeds the constitution's 128-bit floor; Crockford base32 avoids ambiguous characters and survives handwriting and dictation; the prefix makes keys recognisable to secret scanners and users.
- **Alternatives**: UUIDv4 (122 bits, below floor); BIP-39 word lists (needs a 2048-word bundled list, more UI space); base64url (confusable characters, case-sensitive).

## R2 — Verifier (C-11)

- **Decision**: `verifier = "sha256:" + hex(SHA-256("war-machines/access-key/v1\0" + normalisedKey))`; recovery codes use prefix `war-machines/recovery-code/v1\0`. Comparison uses a constant-time byte comparison. Unknown-callsign sign-ins still compute one hash and compare against a fixed dummy verifier to equalise timing.
- **Rationale**: With 130-bit random secrets, offline brute force of a leaked verifier is infeasible, so a slow KDF adds nothing but CPU (PBKDF2/scrypt/Argon2 at useful cost would exceed the 10 ms Workers Free CPU limit). Domain separation prevents cross-protocol reuse of hashes. No pepper: a pepper secret would have to be migrated with every backup and would silently break restore into a new club account (ADR-0004, ADR-0008).
- **Alternatives**: PBKDF2-SHA256 100k iterations (≈ 50–100 ms CPU; violates budget); HMAC with pepper (restore fragility); storing encrypted keys (reversible, needless).

## R3 — Session token and cookie

- **Decision**: 32 random bytes, base64url (43 chars), cookie `__Host-wm_session=<token>; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`. D1 stores `token_hash = "sha256:" + hex(SHA-256("war-machines/session/v1\0" + token))`. Absolute expiry 30 days (`expires_at = created_at + 30 d`); `last_seen_at` updated at most once per hour. Cleared with `Max-Age=0` on logout.
- **Rationale**: `__Host-` forbids `Domain` and requires `Secure` + `Path=/`, binding the cookie to the exact workers.dev or custom host. `Lax` (not `Strict`) keeps the player signed in when following a link from the club's chat or e-mail; state changes are separately protected by R4. Hashing means a database leak cannot be replayed as sessions.
- **Local development**: `wrangler dev` serves `http://localhost:8787`; Chromium, Firefox and WebKit treat `localhost` as a secure context and accept `Secure`/`__Host-` cookies there, so the same cookie code runs locally and in Playwright.
- **Alternatives**: JWT/stateless tokens (no server-side revocation for logout-all without a denylist); `SameSite=Strict` (breaks inbound links); sliding expiry (spec C-12 requires absolute).

## R4 — CSRF and cross-origin policy

- **Decision**: For every `POST` under `/api/v1/`: require `Content-Type` media type `application/json` and an `Origin` header exactly equal to the request URL's origin, or to `ALLOWED_DEV_ORIGIN` when that variable is set (local `.dev.vars` only). Missing/mismatched → `403 CSRF_REJECTED`. No `Access-Control-Allow-*` headers are ever sent; `OPTIONS` returns `403 CSRF_REJECTED`.
- **Rationale**: Cross-site HTML forms cannot send `application/json`; cross-site `fetch` with JSON triggers a preflight that we never approve; browsers always send `Origin` on cross-origin and on same-origin `POST`. Together with `SameSite=Lax` this is the OWASP-recommended defence-in-depth without token plumbing.
- **Alternatives**: Synchronizer token (needs server state or a second cookie and SPA bootstrapping); double-submit cookie (more moving parts, no benefit given Origin check); `Sec-Fetch-Site` only (not sent by every supported browser version).

## R5 — Atomic callsign claim

- **Decision**: Pre-checks (mode, allowlist, alias collision) give friendly errors; the authoritative claim is one `db.batch()`:
  1. `INSERT INTO players (callsign, …) SELECT ?1, … WHERE NOT EXISTS (SELECT 1 FROM player_aliases WHERE callsign = ?1 AND status = 'approved')`
  2. `INSERT INTO credentials (player_id, kind, verifier, created_at) SELECT id, 'access_key', ?2, ?3 FROM players WHERE callsign = ?1 AND NOT EXISTS (SELECT 1 FROM credentials c WHERE c.player_id = players.id)` — inserts nothing if step 1 inserted nothing.
  3. `INSERT INTO sessions … SELECT …` likewise.
  4. Audit insert.
  A `UNIQUE` violation on `players.callsign` aborts the whole batch (→ `409 CALLSIGN_TAKEN`); if step 1 reports `changes = 0` (alias approved concurrently) steps 2–3 also insert nothing and the handler returns `409 CALLSIGN_TAKEN`.
- **Rationale**: D1 batches run as a single SQLite transaction; `UNIQUE` is the only race-free arbiter across Worker isolates. Cross-table alias uniqueness cannot be a constraint in SQLite, so the conditional insert closes the alias race inside the same transaction.
- **Alternatives**: Read-then-write (racy); Durable Object lock (forbidden by Principle I).

## R6 — Rate limiting

- **Decision**: Table `rate_limits(bucket, window_start, count, expires_at)`. `bucket = "sha256:" + hex(SHA-256(IP_HASH_SALT + "\0" + scope + "\0" + subject))`. Increment via `INSERT … ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1 RETURNING count`. Policies (spec FR-424):

  | Scope | Subject | Limit / window | Counted |
  |---|---|---|---|
  | `register` | ip | 5 / 1 h | every attempt |
  | `login-ip` | ip | 10 / 15 min | failures only (checked before verify, incremented after failure) |
  | `login-call` | callsign | 5 / 15 min | failures only |
  | `recover-ip` | ip | 5 / 1 h | every attempt |
  | `recover-call` | callsign | 5 / 1 h | every attempt |
  | `rotate` | player id | 5 / 1 h | every attempt |
  | `import` | player id | 60 / 10 min | every batch (enforced by 003's import route via the same helper) |

  IPv6 addresses are reduced to their /64 prefix before hashing. Over-limit → `429 RATE_LIMITED`, `Retry-After` seconds to window end, `details.retryAfterSeconds`. If `IP_HASH_SALT` is absent, the helper throws → `500 INTERNAL_ERROR` (fail closed, logged as `config_missing`).
- **Rationale**: D1 is strongly consistent for a single primary and already required; one upsert per attempt is cheap (1 row write). Fixed windows are simplest; the 2× burst at boundaries is acceptable for a club trial.
- **Alternatives**: Workers Rate Limiting binding (per-colo, eventually consistent, extra configuration per installation); KV (eventual consistency, extra product — Principle I); sliding logs (more writes).

## R7 — Optional Turnstile

- **Decision**: Enabled when both `TURNSTILE_SITE_KEY` (var) and `TURNSTILE_SECRET_KEY` (secret) exist. `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` with `secret`, `response`, `remoteip` (raw IP only in that request, never stored). Applies to `/auth/register` and `/auth/recover`. Failure or network error → `403 TURNSTILE_FAILED`. `/api/v1/config` exposes only the site key.
- **Rationale**: Free, no paid service, server-side verification as required by the master spec. One subrequest is well within limits and costs negligible CPU (I/O wait is not CPU time).
- **Alternatives**: hCaptcha/reCAPTCHA (third-party accounts, tracking); proof-of-work (CPU on low-end phones).

## R8 — Key rotation and recovery semantics

- **Decision**: Rotation requires session + `currentAccessKey`; one batch: revoke live access key (`revoked_reason='rotated'`), insert new verifier, revoke all other sessions (`'rotated'`), audit. Recovery codes are generated **on the organiser's workstation** by 007's CLI (`npm run admin -- recovery issue <CALL>`), which writes only the verifier, `expires_at = now + 72 h`, supersedes older live codes and revokes all sessions in one `wrangler d1 execute` transaction — the plaintext never transits the Worker. Redemption (`/auth/recover`) verifies callsign + code, then one batch: mark code used, revoke old key (`'recovered'`), insert new key, create session, audit.
- **Rationale**: Re-entering the key blocks a stolen session from locking out the owner. Generating codes locally avoids any public bootstrap or admin endpoint (ADR-0004).
- **Alternatives**: Rotation with session only (session theft ⇒ account takeover); admin HTTP endpoint for recovery (new attack surface, needs organiser auth).

## R9 — Timestamps and identifiers

- **Decision**: All timestamps are `TEXT` in `YYYY-MM-DDTHH:MM:SSZ` (UTC, second precision, lexicographically sortable); generated via one helper `nowIso()` (injectable clock for tests). Player/credential/session ids are `INTEGER PRIMARY KEY`; import ids are server-generated UUIDs; game ids are `YYYY-MM`.
- **Rationale**: One format avoids mixed-precision comparison bugs; text is human-readable in `wrangler d1 execute` output and backups.
- **Alternatives**: Epoch integers (unreadable in CLI dumps); millisecond precision (unneeded; mixing formats breaks lexicographic comparison).

## R10 — Security headers

- **Decision**: Static assets via `apps/web/public/_headers`; API responses via `apps/worker/src/http/securityHeaders.ts`.
  - SPA CSP: `default-src 'self'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests`.
  - API CSP: `default-src 'none'; frame-ancestors 'none'`.
  - Both: `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`, `Cross-Origin-Opener-Policy: same-origin`.
  - `Cache-Control: no-store` on `/auth/*`, `/me/*`, `/imports*`.
- **Rationale**: Static `_headers` cannot vary per installation, so the Turnstile origin is always allowed (harmless when unused). No inline script means Vite must emit no inline bootstrap (default for production builds).
- **Alternatives**: Nonce-based CSP (requires Worker on every HTML request, costing requests and CPU).

## R11 — Logging and audit without secrets

- **Decision**: `apps/worker/src/http/log.ts` exposes `logRequest({requestId, route, method, status, durationMs, errorCode})` and `logEvent(name, fields)` where `fields` is typed to an allow-list (no free-form objects). Request bodies, headers and cookies are never logged. `audit_log.details_json` accepts only enumerated keys (e.g. `reason`, `sessionsRevoked`) — never callsigns or secrets. A test greps captured logs and D1 dumps for key/token patterns (`WM-`, `WR-`, cookie values).
- **Alternatives**: Generic logger with redaction regexes (fails open on new fields).

## R12 — Deletion, export and retention

- **Decision**: `POST /me/deletion-request` sets `players.deletion_requested_at` and audits; processing is 007's CLI (`npm run admin -- player delete <CALL> --confirm <CALL>`) using the SQL plan in [data-model.md](data-model.md#deletion-processing). Export `GET /me/export` returns `{"format":"war-machines-export/v1", …}` with QSOs paged 5,000 per response (`qsoCursor`). Retention is a settings JSON `{"sessionPurgeDays":30,"auditRetentionDays":180,"qsoRetentionMonths":null}`; purge runs in the daily cron (sessions, rate limits, audit — bounded `DELETE … LIMIT`-style statements) and, for QSOs, only via organiser CLI.
- **Rationale**: Keeps the Worker bounded; destructive QSO purges stay explicit (Principle II). Replay of completed games remains exact for every non-deleted player because per-player results depend only on that player's QSOs and the fleet; deleted/purged players' final rows are frozen (spec Assumptions).
- **Alternatives**: Self-service immediate deletion (irreversible mistakes, no organiser oversight; conflicts with C-14).

## R13 — Single initial migration owning the full schema

- **Decision**: `migrations/0001_initial.sql` creates every table in ARCHITECTURE.md §5 (this feature owns it; others reference [data-model.md](data-model.md)). `PRAGMA foreign_keys` is enforced by D1 by default; FKs are declared without `ON DELETE CASCADE` so deletions are always explicit.
- **Rationale**: One reviewed schema before first deploy; later changes are new forward-only migrations with documented rollback (constitution Engineering Constraints).
- **Alternatives**: Per-feature migrations (ordering conflicts before the first release).
