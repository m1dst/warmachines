# Quickstart: Validate Player Identity, Credentials and Sessions

**Feature**: [spec.md](spec.md) | Contracts: [auth-api.md](contracts/auth-api.md), [cookie-and-csrf.md](contracts/cookie-and-csrf.md) | Schema: [data-model.md](data-model.md)

## Prerequisites

- Node.js LTS and `npm ci` completed at the repository root.
- Local D1 with migrations: `npx wrangler d1 migrations apply DB --local` (run by `npm run dev`).
- `.dev.vars` (copied from `.dev.vars.example`) containing `IP_HASH_SALT=<64 hex chars>`; leave `TURNSTILE_*` unset unless testing Turnstile (use Cloudflare's documented always-pass test keys).

## Automated validation

```bash
npm test -- apps/worker/src/auth          # unit: key format, normalisation, verifier, rate-limit maths
npm test -- tests/integration/auth tests/integration/privacy tests/integration/schema   # Workers + D1 project
npm run test:e2e -- tests/e2e/auth-join.spec.ts tests/e2e/auth-signin.spec.ts tests/e2e/auth-recovery.spec.ts
```

Expected: all pass; `tests/integration/auth/secret-leak.test.ts` reports 0 matches for key/token patterns in captured logs and D1 dumps.

## Manual scenarios (local, `npm run dev` → http://localhost:8787)

Use `curl` with `-H 'Content-Type: application/json' -H 'Origin: http://localhost:8787' -c jar -b jar`.

| # | Action | Expected |
|---|---|---|
| 1 | `POST /api/v1/auth/register {"callsign":"g4abc"}` | `201`; body has `accessKey` matching `^WM(-[0-9A-HJKMNP-TV-Z]{4}){6}-[0-9A-HJKMNP-TV-Z]{2}$`; cookie `__Host-wm_session` with `HttpOnly; Secure; SameSite=Lax` |
| 2 | `GET /api/v1/auth/me` with jar | `authenticated:true`, callsign `G4ABC`, no key |
| 3 | Repeat step 1 | `409 CALLSIGN_TAKEN`, no `Set-Cookie` |
| 4 | Same POST without `Origin`, or with `Content-Type: text/plain` | `403 CSRF_REJECTED` |
| 5 | `POST /auth/logout`, then `GET /auth/me` | `authenticated:false, reason:"missing"` (cookie cleared) |
| 6 | `POST /auth/login` with key in lower case with spaces | `200`, new cookie |
| 7 | 11 logins with a wrong key | 10× `401 INVALID_CREDENTIALS`, then `429 RATE_LIMITED` with `Retry-After` |
| 8 | `POST /auth/rotate-key {"currentAccessKey": K1}` | new key K2; login with K1 → `401` |
| 9 | Organiser: `npm run admin -- recovery issue G4ABC --local` (007) | prints `WR-…` once; existing sessions now `reason:"revoked"` |
| 10 | `POST /auth/recover {"callsign":"G4ABC","recoveryCode":"WR-…"}` | `200` with new `accessKey`; second redemption → `401 RECOVERY_INVALID` |
| 11 | `npx wrangler d1 execute DB --local --command "SELECT verifier FROM credentials"` | only `sha256:` values |
| 12 | `GET /api/v1/me/export` | JSON `format:"war-machines-export/v1"`; no `verifier`/`token_hash` keys |
| 13 | `POST /me/deletion-request {"confirmCallsign":"G4ABC"}` then organiser `npm run admin -- player delete G4ABC --confirm G4ABC --local` | player row `DELETED-<id>`; registering `G4ABC` again → `201` |
| 14 | `curl -I http://localhost:8787/` and `/api/v1/health` | CSP, HSTS, nosniff, Referrer-Policy, Permissions-Policy present |

## Schema validation

```bash
npx wrangler d1 execute DB --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```
Expected tables: `audit_log, credentials, game_results, games, import_batches, imports, machines, player_aliases, players, qsos, rate_limits, registration_allowlist, sessions, settings` (plus `d1_migrations`, `sqlite_sequence`).
