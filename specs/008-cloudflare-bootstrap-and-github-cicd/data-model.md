# Data Model: Cloudflare Bootstrap and GitHub CI/CD

No D1 tables are added. This feature defines local/generated artefacts and the settings seed.

## 1. Installation manifest — `.wm/installation.json` (gitignored)

```jsonc
{
  "schemaVersion": 1,
  "installationId": "sdarc-wm",            // ^[a-z][a-z0-9-]{2,39}$
  "accountId": "<32 hex>",                 // Cloudflare account id (not secret, never committed)
  "workerName": "sdarc-wm",                // == installationId
  "workerUrl": "https://sdarc-wm.<subdomain>.workers.dev",
  "databaseName": "sdarc-wm-db",           // == installationId + "-db"
  "databaseId": "<uuid>",
  "clubName": "Example Amateur Radio Club",
  "rulesPreset": "default",                // config/rules/<preset>.json
  "regionId": "central-europe-v1",
  "maskId": "central-europe-v1",
  "turnstile": { "enabled": false, "siteKey": null },
  "createdAt": "2026-11-27T10:00:00.000Z",
  "updatedAt": "2026-11-27T10:20:00.000Z",
  "toolVersion": "1.0.0",
  "lastDeploy": { "at": "…", "buildId": "<git sha>", "version": "1.0.0", "bookmark": "<time-travel bookmark|null>" }
}
```

Validation: unknown `schemaVersion` → refuse with upgrade hint; `workerName`/`databaseName` must
derive from `installationId`; MUST NOT contain keys named like `secret`, `token`, `salt`, `password`
(enforced by writer + unit test). Reconstructed (FR-817) from `wrangler d1 list`, deployment lookup
and D1 `settings` (`club_name`, `default_rules` etc.).

State transitions: absent → `created` (after step 4, partial manifest with `databaseId`) →
complete (after step 12). Each step updates `updatedAt`; a partial manifest is the resume point.

## 2. Configuration template and generated configs

| File | Committed | Contents |
|---|---|---|
| `wrangler.jsonc.example` | yes | placeholders only (research R2) |
| `wrangler.jsonc` | no (gitignored `/wrangler.jsonc`) | remote: real `account_id`, `name`, `database_name`, `database_id`, vars |
| `wrangler.dev.jsonc` | no (gitignored `/wrangler.dev.jsonc`) | local: `name: wm-local`, `database_id: local`, `ALLOWED_DEV_ORIGIN` var |
| `.dev.vars` | no | `IP_HASH_SALT=<random>`, `ALLOWED_DEV_ORIGIN=http://localhost:5173`, optional `TURNSTILE_SECRET_KEY=` |
| `.dev.vars.example`, `.env.example` | yes | variable names with empty values and comments |

Template shape (`wrangler.jsonc.example`):

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "{{WORKER_NAME}}",
  "account_id": "{{ACCOUNT_ID}}",
  "main": "apps/worker/src/index.ts",
  "compatibility_date": "2026-11-01",
  "workers_dev": true,
  "assets": { "directory": "apps/web/dist", "binding": "ASSETS",
              "run_worker_first": ["/api/*"], "not_found_handling": "single-page-application" },
  "d1_databases": [ { "binding": "DB", "database_name": "{{DATABASE_NAME}}",
                      "database_id": "{{DATABASE_ID}}", "migrations_dir": "migrations" } ],
  "triggers": { "crons": ["5 0 * * *"] },
  "vars": { "WM_INSTALLATION_ID": "{{INSTALLATION_ID}}", "TURNSTILE_SITE_KEY": "{{TURNSTILE_SITE_KEY}}" }
}
```

`WM_BUILD_ID` is supplied at deploy time (`--var`), not stored in config.

## 3. Worker secrets (names only; values never stored locally for remote)

| Name | Required | Source | Rotation |
|---|---|---|---|
| `IP_HASH_SALT` | yes | `crypto.randomBytes(32)` base64url | `npm run setup -- --rotate-ip-salt` (harmless: rate-limit buckets reset) |
| `TURNSTILE_SECRET_KEY` | only if Turnstile enabled | hidden prompt / `WM_TURNSTILE_SECRET_KEY` env | re-run setup with `--turnstile-secret-from-env` |

## 4. Settings seed (table `settings(key, value_json, updated_at)`; keys and types owned by 004 data-model)

| Key | Seed value source | Validation |
|---|---|---|
| `club_name` | `--club-name` / prompt | 1–80 chars |
| `registration_mode` | `--registration` / prompt, default `open` | `open\|allowlist\|closed` |
| `leaderboard_visibility` | `--leaderboard` / prompt, default `public` | `public\|members` |
| `default_rules` | `config/rules/<preset>.json` | `validateRules()` (001) |
| `active_region` | `config/regions/<regionId>.json` | region validation (ARCHITECTURE §3.1) |
| `active_mask` | `config/masks/<maskId>.json` | mask matches region; `checkFleetFeasible` (FR-810) |
| `privacy_contact` | `--privacy-contact` / prompt (optional) | string ≤ 200 or null |
| `retention` | `{sessionPurgeDays:30, auditRetentionDays:180, qsoRetentionMonths:null}` (004 defaults) | 004 typed settings |

Behaviour: insert-if-absent by default; `--update-settings` upserts only keys whose answers were
given; deploy inserts missing keys only.

## 5. Setup step result

`{ id: "01-prerequisites"…"12-handover", status: "done" | "unchanged" | "skipped" | "failed", message, durationMs }` — printed as a table at the end and with `--json`.

## 6. CI configuration (GitHub)

| Name | Kind | Required for | Notes |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | repository (or environment) secret | deploy | permissions: Workers Scripts Edit, D1 Edit, Account Settings Read |
| `CLOUDFLARE_ACCOUNT_ID` | repository variable (secret accepted) | deploy | |
| `WM_INSTALLATION_ID` | repository variable | deploy | same as setup's installation id |
