# Contract: setup / deploy / doctor / dev command-line interfaces

Common: `--json` (machine output), `--help`. Exit statuses: 0 success, 1 check/step failure,
2 usage/validation error, 3 refused by safety precondition, 4 hosting/Wrangler failure.
Environment overrides: `WM_WRANGLER_BIN` (tests only), `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`.
All output passes through `redact()`.

## `npm run setup -- [flags]`

| Flag | Prompt equivalent | Default |
|---|---|---|
| `--yes` | — (non-interactive; missing required → exit 2 listing flags) | off |
| `--account-id <id>` | account choice | only account if exactly one |
| `--installation-id <id>` | "Installation identifier" | — (required) |
| `--club-name <text>` | "Club name" | — (required) |
| `--rules-preset <name>` | "Rules preset" (lists `config/rules/*.json`) | `default` |
| `--region <id>` | "Board region" (lists `config/regions/*.json`) | `central-europe-v1` |
| `--mask <id>` | "Eligibility mask" (masks for region) | same as region id |
| `--registration <open\|allowlist\|closed>` | "Registration policy" | `open` |
| `--leaderboard <public\|members>` | "Leaderboard visibility" | `public` |
| `--privacy-contact <text>` | "Privacy contact (optional)" | none |
| `--turnstile` / `--no-turnstile` | "Enable Turnstile?" | off |
| `--turnstile-site-key <key>` | "Turnstile site key" | — |
| `--turnstile-secret-from-env` | hidden prompt | reads `WM_TURNSTILE_SECRET_KEY` |
| `--d1-location <hint>` | — | none |
| `--update-settings` | — | off |
| `--rotate-ip-salt` | — | off |
| `--adopt-existing-worker` | confirm | off |
| `--switch-account` | confirm | off |
| `--skip-smoke` | — | off (prints warning) |

Steps and detection (each prints `[nn/12] <title> … DONE|UNCHANGED|SKIPPED|FAILED`):

| # | Step | Detect (unchanged when…) | Act |
|---|---|---|---|
| 1 | Prerequisites | always runs | node ≥ 22, npm, wrangler 4.x; report uv/specify |
| 2 | Login & account | authenticated + account matches manifest | `wrangler login`; choose account; mismatch → exit 3 unless `--switch-account` |
| 3 | Club choices | manifest + flags agree | prompt/flags; validate id pattern |
| 4 | Database | `<id>-db` exists | create; foreign-DB guard (exit 3 `FOREIGN_DATABASE`) |
| 5 | Config | rendered output byte-identical | render `wrangler.jsonc` |
| 6 | Secrets | `IP_HASH_SALT` listed | generate (upload deferred to 10b if no Worker yet) |
| 7 | Migrations | none pending | `wrangler d1 migrations apply <db> --remote` |
| 8 | Settings & feasibility | all keys present & equal | seed; diff; feasibility (exit 3 `FLEET_PLACEMENT_IMPOSSIBLE`) |
| 9 | Organiser capability | — | read-only `SELECT COUNT(*) FROM settings` via `wrangler d1 execute --remote` succeeds (uses `npm run admin -- status --env remote --json` when 007 is installed); no credential created |
| 10 | Build & deploy | — (always deploys, idempotent) | `npm run build`; `wrangler deploy --var WM_BUILD_ID:<sha>`; 10b upload pending secrets |
| 11 | Smoke checks | — | research R8 |
| 12 | Handover | — | write manifest; print URL + checklist |

## `npm run deploy -- [--ci] [--skip-smoke] [--json]`

Order: resolve installation (`.wm/installation.json`, or in `--ci`: `WM_INSTALLATION_ID` + `CLOUDFLARE_ACCOUNT_ID` + `CLOUDFLARE_API_TOKEN` required, else exit 2) → render config (DB looked up by name) → pending migrations? record bookmark → apply → seed missing setting keys → build → deploy (`WM_BUILD_ID` = `GITHUB_SHA` or `git rev-parse HEAD`) → upload missing required secrets? (if `IP_HASH_SALT` absent: generate + upload, warn) → smoke checks → update manifest `lastDeploy` (local) / write `$GITHUB_STEP_SUMMARY` (CI: URL, version, buildId, bookmark, check table). Never prompts.

## `npm run doctor -- [--env remote|local] [--json]`

Checks (each PASS/WARN/FAIL + remediation): `node`, `npm`, `wrangler`, `auth`, `account`, `manifest`, `config` (rendered vs fresh render), `database` (reachable, `SELECT 1`), `migrations` (pending count), `worker` (health URL 200), `secrets` (`IP_HASH_SALT` present; `TURNSTILE_SECRET_KEY` if enabled), `workers-dev` (subdomain registered), `quota` (DB size, 24 h reads/writes where available; WARN ≥ 70 %, FAIL ≥ 95 %). `--env local` skips account/worker/secret/quota checks. Exit 1 if any FAIL.

## `npm run dev -- [flags]`

| Flag | Effect |
|---|---|
| (none) | prepare local env + start `wrangler dev` (8787) and Vite (5173) |
| `--seed-demo` | load `tests/fixtures/synthetic/demo.sql` |
| `--no-serve` | prepare only, exit 0 |
| `--no-vite` | build SPA, serve everything via `wrangler dev` on 8787 (single origin) |
| `--reset` | delete `.wrangler/state` after typed `reset` (non-TTY: `--confirm reset`) |
| `--port <n>` / `--web-port <n>` | override ports |

## Auxiliary (CI)

| Command | Purpose | Exit |
|---|---|---|
| `npm run check:migrations -- [--base <sha>]` | forward-only, naming, fresh apply, FK check | 0/1 |
| `npm run check:rollback-note` | PRs touching `migrations/`, `scripts/`, `wrangler.jsonc.example`, `.github/` must have a non-empty `## Rollback` section in `PR_BODY` | 0/1 |
| `npm run check:portability` | scan tracked files for 32-hex account ids, D1 UUIDs in non-fixture files, `*.workers.dev` hostnames other than placeholders, token patterns | 0/1 (matches printed redacted with path:line) |
