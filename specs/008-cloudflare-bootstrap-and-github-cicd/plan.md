# Implementation Plan: Cloudflare Bootstrap and GitHub CI/CD

**Branch**: `008-cloudflare-bootstrap-and-github-cicd` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/008-cloudflare-bootstrap-and-github-cicd/spec.md`

## Summary

Four `tsx` entry points — `scripts/setup.ts` (`npm run setup`), `scripts/deploy.ts` (`npm run deploy`),
`scripts/doctor.ts` (`npm run doctor`), `scripts/dev.ts` (`npm run dev`) — built on shared helpers in
`scripts/lib/` that wrap the project-pinned Wrangler 4 binary. Setup is a resumable 12-step runner
(master spec §12) whose every step is "detect → act only if needed → report changed/unchanged".
`wrangler.jsonc.example` (committed) is rendered by `scripts/lib/wrangler-config.ts` into gitignored
`wrangler.jsonc` (remote) and `wrangler.dev.jsonc` (local). State lives in gitignored
`.wm/installation.json`. GitHub Actions: `.github/workflows/ci.yml` (validation, no secrets) and
`.github/workflows/deploy.yml` (`workflow_run` after CI on main, gated on `CLOUDFLARE_API_TOKEN` +
`WM_INSTALLATION_ID`, runs `npm run deploy -- --ci`).

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), executed with `tsx`; Node ≥ 22

**Primary Dependencies**: Wrangler 4 (devDependency, pinned exact version in `package.json`, invoked as subprocess via `node_modules/.bin/wrangler`); Node built-ins (`node:util` parseArgs, `node:readline/promises`, `node:crypto`, `node:child_process`, `node:fs`); workspace `packages/game-engine` (feasibility check), `packages/shared` (settings schema). Dev-only: ESLint 9 + typescript-eslint, Prettier 3, Playwright (owned by 005). CI: `actions/checkout`, `actions/setup-node`, `actions/upload-artifact` (pinned by commit SHA), gitleaks container image (pinned version).

**Storage**: Cloudflare D1 `<installationId>-db`; local D1 via Miniflare in `.wrangler/state`; files `.wm/installation.json`, `wrangler.jsonc`, `wrangler.dev.jsonc`, `.dev.vars` (all gitignored).

**Testing**: Vitest 4.1 unit tests for config rendering, manifest, flag parsing, step detection logic, smoke-check evaluation, portability scanner; integration tests running `setup`/`deploy`/`doctor` end-to-end against a **fake Wrangler shim** (`tests/fixtures/fake-wrangler/`, selected with `WM_WRANGLER_BIN`) that emulates remote account/D1/secret/deploy responses and delegates `--local` D1 commands to the real Wrangler; `dev` tested with `--no-serve` and `--no-vite`; workflows linted with `actionlint` in CI. Clean-room test is manual in a dedicated test account (C-21).

**Target Platform**: Operator workstation (Windows/macOS/Linux) and GitHub-hosted `ubuntu-latest` runners.

**Project Type**: CLI tooling + CI configuration in the monorepo.

**Performance Goals**: SC-801 (≤ 20 min setup), SC-804 (CI ≤ 15 min), SC-805 (deploy ≤ 10 min), SC-809 (dev ≤ 5 min).

**Constraints**: Free plan: 5 cron triggers/account, 10 D1 databases/account, 500 MB per DB, 100 k Worker requests/day; Time Travel 7 days. No secret printed (FR-807). Never destroy resources (Constitution II). No deploy to production by project development (C-21).

**Scale/Scope**: One installation per club; ~12 setup steps; 2 workflows.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | Exactly one Worker + one D1; one cron trigger (C-22); no KV/R2/DO/Queues; quotas documented and checked by doctor | PASS |
| II. Portable, Club-Owned | Committed `wrangler.jsonc.example` has placeholders only; generated config gitignored; DB looked up by name; portability scan in CI (FR-827); idempotent setup/deploy; no destructive automation; adopt/switch require explicit flags | PASS |
| III. Deterministic results | Not affected; feasibility check uses the same engine | PASS |
| IV. Immutable games | Settings seeding is insert-if-absent; updates affect future games only (games snapshot rules) | PASS |
| V. Hidden information | Setup/deploy never read `machines`/`fleet_seed`; smoke checks hit public endpoints only | PASS |
| VI. Security & Privacy | `IP_HASH_SALT` generated with `crypto.randomBytes(32)`, sent via stdin to `wrangler secret bulk`, never printed; Turnstile secret via hidden prompt/env; output redaction; least-privilege token; secret scan; actions pinned by SHA; `permissions: contents: read` | PASS |
| VII. Test-First | Tests precede implementation in tasks.md; CI enforces test/typecheck/lint/build on main | PASS |
| VIII. Accessible UX | CLI text output with explicit PASS/WARN/FAIL words (not colour-only); e2e accessibility checks live in 005 and run in CI | PASS |
| Eng. constraints | Forward-only migrations enforced by CI check; rollback documented (FR-826) | PASS |
| Workflow | Infra/workflow changes require PR rollback section (PR template + CI check) | PASS |

Post-design re-check: PASS (no new runtime services or dependencies; dev-only tooling justified in research R10).

## Project Structure

### Documentation (this feature)

```text
specs/008-cloudflare-bootstrap-and-github-cicd/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── scripts-cli.md
│   └── workflows.md
├── checklists/
│   ├── requirements.md
│   └── deployment.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
├── setup.ts                    # 12-step runner (steps in scripts/lib/setup-steps/)
├── deploy.ts
├── doctor.ts
├── dev.ts
├── check-portability.ts        # CI portability scan (FR-827)
├── check-migrations.ts         # CI: forward-only + naming + fresh-apply (FR-822, FR-826)
├── check-rollback-note.ts      # CI: PR body must contain ## Rollback for infra changes (FR-826)
└── lib/
    ├── wrangler.ts             # spawn pinned wrangler (WM_WRANGLER_BIN override), JSON/ND-JSON output, redaction
    ├── cloudflare.ts           # whoami/accounts, d1 list/create/info, secret list/bulk, deploy (WRANGLER_OUTPUT_FILE_PATH), time-travel info
    ├── installation.ts         # read/write/validate .wm/installation.json (schemaVersion 1)
    ├── wrangler-config.ts      # render wrangler.jsonc.example → wrangler.jsonc / wrangler.dev.jsonc
    ├── prompt.ts               # TTY prompts, hidden input, choice lists; non-interactive guard
    ├── sql.ts                  # sqlString()/sqlJson() literal encoders (shared with 007)
    ├── settings-seed.ts        # answers + config/ defaults → INSERT OR IGNORE / upsert SQL, diff
    ├── feasibility.ts          # engine placement check for preset fleet × mask
    ├── smoke.ts                # FR-813 checks against a base URL
    ├── prereqs.ts              # node/npm/wrangler/uv/specify detection
    ├── redact.ts               # mask secret-like values in any output line
    ├── limits.ts               # Free-plan limit constants (must equal docs/FREE_TIER_BUDGET.md)
    ├── steps.ts                # Step interface {id, title, detect, apply} + runner + summary
    └── setup-steps/
        ├── 01-prerequisites.ts … 12-handover.ts
wrangler.jsonc.example
.dev.vars.example
.env.example
.nvmrc                          # 22
.gitleaks.toml
.github/
├── workflows/ci.yml
├── workflows/deploy.yml
└── pull_request_template.md    # rollback section for migrations/scripts/workflows changes
docs/
├── INSTALL.md
├── CI_SETUP.md
└── FREE_TIER_BUDGET.md
tests/
├── unit/scripts/deploy/        # *.test.ts (CI is Linux-only since ADR-0019; run `npm run ci:local` on Windows/macOS)
├── integration/deploy/         # setup/deploy/doctor/dev end-to-end with fake wrangler
└── fixtures/fake-wrangler/     # wrangler shim (node script + state JSON)
```

**Structure Decision**: Scripts and helpers under `scripts/` per ARCHITECTURE §2/§10 (the config
renderer name `scripts/lib/wrangler-config.ts` is fixed by ARCHITECTURE §10). Setup steps are one
module each so detection/apply logic is individually testable. Generic helpers (`wrangler.ts`,
`installation.ts`, `prompt.ts`, `sql.ts`) are owned here and reused by
007-organiser-operations-and-data-recovery.

## Complexity Tracking

No constitution violations.
