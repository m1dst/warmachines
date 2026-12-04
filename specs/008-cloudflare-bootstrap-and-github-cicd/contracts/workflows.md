# Contract: GitHub Actions workflows, inputs and secrets

## `.github/workflows/ci.yml` — name `CI`

- **Triggers**: `pull_request` (all branches), `push` to `main`.
- **Permissions**: `contents: read`. **Secrets used**: none until spec 011; since then only
  `RADIO_KIT_TOKEN`, to check out the private radio-kit before `npm ci` in every job (Worked All
  018; docs/CI_SETUP.md#radio-kit).
- **Concurrency**: `ci-${{ github.ref }}`, cancel in progress for PRs.
- **Node**: `actions/setup-node` with `node-version-file: .nvmrc` (22.x) and npm cache.

| Job | Steps (each fails the job) |
|---|---|
| `validate` | checkout (`fetch-depth: 0`) → `npm ci` → `npm run lint` → `npm run format:check` → `npm run typecheck` → `npm run test:unit:core` (shared, game-engine, adif-parser, web) → `npm run test:integration` → `npm run build` → `npm run check:migrations -- --base <PR base sha \| event.before>` → `npm run check:portability` → `npm run check:kit-pin` (local mode until the kit's tag) → `npm run check:no-duplicates` → (PRs only) `npm run check:rollback-note` with `PR_BODY` = PR body → `npm audit --audit-level=high` |
| `scripts-tests` | `npm ci` → `npm run test:scripts` (admin CLI on isolated local D1, plus the cross-platform guard `scripts/test/cross-platform.test.ts`; ~4 min, so it runs beside `validate`) → `npm run dev -- --setup-only` (renders config, starts wrangler, applies migrations) |
| `e2e` (parallel with validate) | `npm ci` → `npx playwright install --with-deps chromium` → `npm run test:e2e` (starts `npm run dev -- --no-vite --seed-demo` on a fresh local D1) → upload `playwright-report/` on failure |
| `secret-scan` | checkout (`fetch-depth: 0`) → `docker run ghcr.io/gitleaks/gitleaks:<pinned> git --redact --config .gitleaks.toml --exit-code 1` |
| `actionlint` | lint `.github/workflows/*.yml` |


All jobs run on `ubuntu-latest` (ADR-0019). There is no Windows or macOS job: FR-801 is met by
portable-by-construction scripts, enforced on Linux by `scripts/test/cross-platform.test.ts`, and
by running `npm run ci:local` on Windows or macOS before releases.

## `.github/workflows/deploy.yml` — name `Deploy`

- **Triggers**: `workflow_run` of `CI` (`types: [completed]`, `branches: [main]`), `workflow_dispatch`.
- **Permissions**: `contents: read`.
- **Concurrency**: `deploy-main`, `cancel-in-progress: false`.

| Job | Condition | Steps |
|---|---|---|
| `preflight` | `workflow_dispatch` or `workflow_run.conclusion == 'success'` | compute `configured = (secrets.CLOUDFLARE_API_TOKEN != '') && (vars.WM_INSTALLATION_ID != '')`; if false, `::notice::Deployment not configured — see docs/CI_SETUP.md` |
| `deploy` | `needs.preflight.outputs.configured == 'true'` | checkout `workflow_run.head_sha` (or `github.sha`) → setup-node → `npm ci` → `npm run deploy -- --ci` with env below → summary already written by script |

Deploy job environment:

| Variable | Source |
|---|---|
| `CLOUDFLARE_API_TOKEN` | `secrets.CLOUDFLARE_API_TOKEN` |
| `CLOUDFLARE_ACCOUNT_ID` | `vars.CLOUDFLARE_ACCOUNT_ID \|\| secrets.CLOUDFLARE_ACCOUNT_ID` |
| `WM_INSTALLATION_ID` | `vars.WM_INSTALLATION_ID` |
| `GITHUB_SHA` override | `workflow_run.head_sha` |
| `CI` | `true` |

Optional: `environment: production` (if the repository defines it) to add required reviewers.

## Token (minimum privilege)

Custom API token, scoped to the club's account only:

| Permission group | Level |
|---|---|
| Account → Workers Scripts | Edit |
| Account → D1 | Edit |
| Account → Account Settings | Read |

## Setting secrets/variables

```bash
gh secret set CLOUDFLARE_API_TOKEN            # paste token at the prompt (not in shell history)
gh variable set CLOUDFLARE_ACCOUNT_ID --body "<account id>"
gh variable set WM_INSTALLATION_ID --body "<installation id>"
```

UI: Repository → Settings → Secrets and variables → Actions → *Secrets* tab (token) and *Variables*
tab (account id, installation id). Forks: Actions must be enabled in the fork first.

## `.github/pull_request_template.md`

Sections: Summary, Spec/requirement IDs, Tests, **Rollback** (required when `migrations/`,
`scripts/`, `wrangler.jsonc.example` or `.github/` change: forward migration plan or bookmark-based
restore per `docs/CI_SETUP.md#rollback-policy`).
