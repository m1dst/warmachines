# Quickstart: Cloudflare Bootstrap and GitHub CI/CD (validation guide)

Interfaces: [contracts/scripts-cli.md](contracts/scripts-cli.md), [contracts/workflows.md](contracts/workflows.md).
Data: [data-model.md](data-model.md). Never point these scenarios at a production account without
the owner's explicit authorisation (C-21).

## Prerequisites

Node ≥ 22, npm, Git; `npm ci` completed. For scenarios C/F: a **dedicated test** Cloudflare account
(Free plan) and a test GitHub repository (fork).

## Scenario A — local development (US5)

```bash
npm run dev -- --no-serve          # generates wrangler.dev.jsonc, .dev.vars; applies migrations; seeds settings
git status --porcelain             # expect: no new tracked/untracked files outside gitignored paths
npm run dev -- --seed-demo         # open http://localhost:5173 ; curl http://localhost:8787/api/v1/health → {"status":"ok"}
```

## Scenario B — setup/deploy/doctor against the fake Wrangler (US1, US2, US6; automated)

```bash
npm test -- tests/integration/deploy
```
Covers: full 12-step run (non-interactive flags), second run all `UNCHANGED` with identical row counts,
interrupted run resume, foreign database refusal, account mismatch refusal, infeasible fleet stop,
secret never in captured output, doctor's six seeded misconfigurations.

## Scenario C — real first install in a test account (US1)

```bash
npm run setup
# answers: installation id wm-test-<initials>, club name "Test Club", defaults for the rest
```
Expected: `[01/12]…[12/12]` all DONE; smoke table all PASS; URL printed; `.wm/installation.json`
present and contains no `salt`/`token`/`secret` fields; `git status` clean.

```bash
npm run setup -- --yes --installation-id wm-test-<initials> --club-name "Test Club"   # expect all UNCHANGED except 10/11
npm run doctor -- --env remote                                                         # expect all PASS
```

## Scenario D — CI validation (US3)

Open PRs in the test repository with: (1) a type error; (2) an edit to `migrations/0001_initial.sql`;
(3) a file containing a fake `CLOUDFLARE_API_TOKEN`-like string; (4) a change under `scripts/` without
`## Rollback`. Expected failures: `typecheck`; `check:migrations` ("forward-only");
`secret-scan`/`check:portability` (value redacted); `check:rollback-note`.

## Scenario E — deploy workflow not configured (US4)

In a fork without secrets, push to `main`. Expected: `CI` passes; `Deploy` run succeeds with notice
"Deployment not configured".

## Scenario F — deploy workflow configured (US4)

Follow `docs/CI_SETUP.md` (token with Workers Scripts Edit, D1 Edit, Account Settings Read; `gh secret
set …`, `gh variable set …`). Merge a trivial change. Expected: run summary shows URL, version, build
id = merge SHA; `curl <url>/api/v1/version` returns the same build id.

## Scenario G — clean-room acceptance (US7)

A person who has not worked on the project follows only `docs/INSTALL.md` and `docs/CI_SETUP.md` in
an unrelated account, then records PASS/FAIL per step in the validation log below.

## Validation log

| Date | Scenario | Environment | Result | Notes |
|---|---|---|---|---|
| — | — | — | — | to be filled during T057/T058 |
