# War Machines: CI/CD setup

This repository has two GitHub Actions workflows:

| Workflow | File | When | Needs secrets? |
|---|---|---|---|
| **CI** | [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | every pull request and every push to `main` | no |
| **Deploy** | [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) | after CI succeeds for a push to `main`, or run manually on `main` | yes (below) |

CI works in any fork or copy without configuration. Deploy does nothing (it finishes green with
the notice *"Deployment not configured"*) until the secret and variable below are set, so a fork
never deploys by accident.

## 1. What CI checks

| Job | Checks |
|---|---|
| `validate` | `npm ci`, lint, format, typecheck, unit tests (except scripts) + integration tests, production build, migrations (naming, forward-only since the base commit, fresh apply, foreign keys), portability scan, rollback note (PRs only), `npm audit --audit-level=high` |
| `scripts-tests` | the scripts tests (admin CLI on a local database, and the cross-platform guard), then `npm run dev -- --setup-only` |
| `e2e` | Playwright browser tests against a fresh local stack; the report is uploaded if they fail |
| `secret-scan` | gitleaks over the full history ([`.gitleaks.toml`](../.gitleaks.toml)) |
| `actionlint` | the workflow files themselves |

The jobs run in parallel, all on Linux (the cheapest GitHub runner). There is no Windows or
macOS job ([ADR-0019](decisions/0019-linux-only-ci.md)): run `npm run ci:local` on Windows or
macOS before a release to check the scripts there.

All of these can be run locally with the matching `npm run` command (see `package.json`).

## 2. Create a Cloudflare API token

Use a **custom token** scoped to the club's account only, with exactly these permissions:

| Permission group | Level |
|---|---|
| Account → Workers Scripts | Edit |
| Account → D1 | Edit |
| Account → Account Settings | Read |

1. Cloudflare dashboard → **My Profile → API Tokens → Create Token → Create Custom Token**.
2. Name it e.g. `war-machines-github-deploy` and add the three permissions above.
3. **Account Resources**: *Include → the club's account* (not "All accounts").
4. Optional: set a TTL and renew it on a schedule.
5. Create the token and copy it once: Cloudflare will not show it again.

You also need:

- **Account ID**: dashboard → *Workers & Pages* → right-hand sidebar (32 hex characters).
- **Installation ID**: the `installationId` in your `.wm/installation.json` from `npm run setup`
  (e.g. `war-machines-sdarc`). The Worker has this name and the database is `<installationId>-db`.

Run `npm run setup` once from a workstation before enabling deployment: Deploy only updates an
existing installation and fails if the database does not exist.

## 3. Set the secret and variables

Values go in **Settings → Secrets and variables → Actions** of the GitHub repository.

| Name | Kind | Value |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | Secret | the token from step 2 |
| `CLOUDFLARE_ACCOUNT_ID` | Variable (or secret) | the account ID |
| `WM_INSTALLATION_ID` | Variable | the installation ID |
| `WM_CUSTOM_DOMAIN` | Variable (optional) | a custom hostname, e.g. `warmachines.example.org` (see section 7) |

### With the GitHub CLI

```bash
gh secret set CLOUDFLARE_API_TOKEN            # paste the token at the prompt (keeps it out of shell history)
gh variable set CLOUDFLARE_ACCOUNT_ID --body "<account id>"
gh variable set WM_INSTALLATION_ID --body "<installation id>"
```

### In the web UI

1. Repository → **Settings → Secrets and variables → Actions**.
2. **Secrets** tab → *New repository secret* → name `CLOUDFLARE_API_TOKEN`, paste the token.
3. **Variables** tab → *New repository variable* → `CLOUDFLARE_ACCOUNT_ID`, then again for
   `WM_INSTALLATION_ID`.

Then run **Actions → Deploy → Run workflow** (branch `main`) to check it. The run summary shows the
URL, version, build ID, smoke-check result and the D1 bookmark taken before migrations.

### Optional: require approval before deploying

Create an environment under **Settings → Environments** (e.g. `production`) with *Required
reviewers*, move the secret into it, and add `environment: production` to the `deploy` job in
`deploy.yml`.

### radio-kit

War Machines uses the private `radio-kit` (spec 011) from its release tag
(`github:m1dst/radio-kit#v0.1.0` in `package.json`); `npm ci` installs it. Every CI and Deploy job
first gives git a read-only token, through the runner's global settings and never a file in the
repository. That needs one secret:

```bash
gh secret set RADIO_KIT_TOKEN   # a fine-grained token with "Contents: read" on m1dst/radio-kit only
```

Without it the jobs stop at the "radio-kit token" step with a pointer here. A fork's pull request
gets no secrets, so it can be checked only once radio-kit is public. CI runs
`npm run check:kit-pin -- --strict`: only a release tag pinned in the lock file passes.

To work on War Machines locally, git needs the same access: be signed in to GitHub with an account
that can read radio-kit, or run
`git config --global url."https://x-access-token:<token>@github.com/m1dst/radio-kit".insteadOf "https://github.com/m1dst/radio-kit"`.

## 4. Forks

1. Fork the repository. GitHub disables Actions in forks: open the fork's **Actions** tab and
   enable workflows.
2. CI runs immediately; Deploy skips until you configure it.
3. Run `npm run setup` against **your own** Cloudflare account, then follow sections 2–3 in your
   fork. Never reuse another club's token or installation ID.

Deploy only runs for pushes to `main` in the repository that owns the workflow, so pull requests
(including from other forks) never receive these secrets.

## 5. Transferring an installation

To move an installation to another club account or repository:

1. Take an encrypted backup ([BACKUP_RESTORE.md §3](BACKUP_RESTORE.md#3-making-a-backup)).
2. Run `npm run setup` in the new account, restore into it
   ([§4.2](BACKUP_RESTORE.md#42-restore-into-a-new-environment-or-a-brand-new-club-account)) and
   check it with `npm run doctor`.
3. Set the secret and variables (section 3) in the new repository; delete them, and revoke the old
   token, in the old one.
4. Remove the old installation when no longer needed ([OPERATIONS.md §6.5](OPERATIONS.md#65-removing-an-installation)).

## 6. Rollback policy

Migrations are **forward-only**: CI fails if a migration that already exists on the base branch is
modified, renamed or deleted. A pull request that changes `migrations/`, `scripts/`,
`wrangler.jsonc.example` or `.github/` must have a non-empty **`## Rollback`** section (or a
`Rollback: …` line) in its description (enforced by `npm run check:rollback-note`, radio-kit's rule
since spec 011; the PR template has the section).

A rollback is one of:

1. **Forward fix (preferred)**: a new migration and/or a revert PR merged to `main`; Deploy ships
   it like any other change. Data written since the bad deploy is kept.
2. **Point-in-time restore**: every deploy records the D1 Time Travel bookmark *before* applying
   migrations and prints it in the log and the run summary. Restoring to it discards **all** writes
   made after that point:

   ```bash
   npx wrangler d1 time-travel info <installationId>-db                        # note the current bookmark (undo handle)
   npx wrangler d1 time-travel restore <installationId>-db --bookmark <bookmark>
   ```

   Then deploy the matching code (revert the PR, or run Deploy on the previous commit). Time Travel
   keeps **7 days** of history on the Workers Free plan; after that, restore from a backup instead
   ([BACKUP_RESTORE.md §5](BACKUP_RESTORE.md#5-d1-time-travel-point-in-time-recovery)).

If migrations fail during a deploy, nothing is deployed and the log prints the bookmark to restore
to.

## 7. Custom domain (optional)

Without one, the site is served on its free `workers.dev` address. With one, the deploy serves it
**only** on your hostname and turns `workers.dev` off, so Cloudflare rules on your zone (such as a
rate-limiting rule on `/api/*`) cover every request. The domain's DNS must be on Cloudflare **in
the same account** as the Worker.

1. Choose a hostname in that zone, e.g. `warmachines.example.org`. It must **not** already have
   a DNS record: Cloudflare creates the record and the certificate itself. Delete any existing
   record for that exact name first.
2. Give the deploy token access to that zone. Edit the token from section 2 and add, under
   **Zone Resources**, *Include → Specific zone → your zone*:

   | Permission group | Level |
   |---|---|
   | Zone → Workers Routes | Edit |
   | Zone → Zone | Read |
   | Zone → DNS | Edit |
   | Zone → Zone WAF | Edit |

   Zone WAF lets each deploy add the zone's `/api/` rate-limiting rule (below); without it the
   deploy carries on and its log prints the dashboard steps.

   Cloudflare's requirements for custom domains can change; if a deploy fails with a permission
   error, its log shows Cloudflare's own message naming what is missing.
3. Set the variable and deploy:

   ```bash
   gh variable set WM_CUSTOM_DOMAIN --body "warmachines.example.org"
   ```

   For deploys from your workstation, run `npm run setup -- --custom-domain warmachines.example.org`
   once (it is stored in `.wm/installation.json`; `--custom-domain none` removes it).

The first deploy with a new hostname can take a few minutes before it answers (DNS and
certificate). Smoke checks run against the hostname, so that first deploy may report them as
failed; re-run it a few minutes later. To stop using the hostname, delete the variable, remove the
custom domain under **Workers & Pages → your Worker → Settings → Domains & Routes**, and deploy
again: that turns `workers.dev` back on.

With a custom domain, each deploy also makes sure the zone has a rate-limiting rule for `/api/`
paths, a flood guard: 100 requests per 10 seconds from one address, then that address is
blocked for 10 seconds (radio-kit ADR-0006). The Free plan allows one such rule per zone, so
sites sharing a zone share it. If the token lacks Zone WAF, or the zone's one rule is already
used for something else, the deploy carries on and its log and run summary say what to do. You
can tune the rule in the dashboard (Security → Security rules); deploys never change it. Deploys
from your own computer with a Wrangler sign-in (no `CLOUDFLARE_API_TOKEN`) skip the check.
