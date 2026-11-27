# Feature Specification: Cloudflare Bootstrap and GitHub CI/CD

**Feature Branch**: `008-cloudflare-bootstrap-and-github-cicd`

**Created**: 2026-11-27

**Status**: Draft

**Input**: User description: "A club forks the repository, runs one guided setup command and obtains an independent installation in its own hosting account (12 steps, master spec §12): prerequisites, login/account choice, club settings, database create/lookup, generated environment configuration, generated secrets, migrations, settings seeding with fleet feasibility check, no bootstrap backdoor, build and deploy, smoke checks, handover and manifest. Idempotent re-run; never destroys resources. Non-interactive deploy for CI, diagnostics (doctor), local full-stack development. GitHub Actions validation on every PR and automatic deployment from main using minimum-privilege credentials. Install, CI setup and free-tier budget documentation; fork guide; clean-room installation acceptance test; migration rollback policy."

## Clarifications

### Session 2026-11-27

- Q: Which application secrets must setup create and how sensitive are they? → A: Only a random IP-hashing salt (loss is harmless — rate-limit buckets reset) and an optional bot-check (Turnstile) secret; no other mandatory secret exists, so backups restore without extra key material (C-19).
- Q: May this project's own development deploy to a production account to prove setup works? → A: No, not without explicit owner authorisation; the clean-room verification is performed by the installing club or in a dedicated test account; local verification uses the local runtime emulator (C-21).
- Q: How is the monthly lifecycle scheduled? → A: One daily scheduled trigger at 00:05 UTC (`5 0 * * *`) handles game creation, finalisation and retention; the Free plan allows 5 scheduled triggers per account (C-22).
- Q: Where do real club logs live during development? → A: Only in the gitignored `data/private/`; committed fixtures are synthetic (C-10).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - First installation with one guided command (Priority: P1) 🎯

A volunteer from another club forks the repository, runs the setup command, signs in to their own hosting account, answers a few questions (installation identifier, club name, rules preset, board region, registration policy, leaderboard visibility, optional bot check) and receives a working URL plus a handover checklist — without editing any file.

**Why this priority**: Portability is a non-negotiable principle and the master spec's core deployment requirement.

**Independent Test**: In a dedicated test account (or against a simulated hosting CLI in automated tests), run setup from a fresh clone; confirm the database exists, migrations are applied, settings are seeded, the site and API answer all smoke checks, and the manifest contains no secrets.

**Acceptance Scenarios**:

1. **Given** a fresh clone with prerequisites, **When** the operator runs setup and answers the prompts, **Then** the 12 steps run in order and finish with the public URL, the handover checklist and a saved installation manifest.
2. **Given** a missing or too-old prerequisite, **When** setup starts, **Then** it stops at step 1 naming the prerequisite, the required version and how to install it.
3. **Given** the operator's account has several accounts available, **When** setup reaches step 2, **Then** the operator chooses one; with a single account it is selected automatically and shown.
4. **Given** all answers supplied as flags with the non-interactive option, **When** setup runs, **Then** no prompt appears (except hosting login if not already authenticated) and the result equals the interactive run.
5. **Given** a rules preset whose fleet cannot be placed on the chosen eligibility mask, **When** step 8 runs, **Then** setup stops before deploying and names the fleet and mask.
6. **Given** any step, **When** output is produced, **Then** no secret value is printed or written to any file in the repository.

---

### User Story 2 - Safe re-run and recovery from interruption (Priority: P1)

An operator re-runs setup (to change a club setting, after an interrupted first run, or months later on a new laptop). Setup detects the existing installation, performs only missing or explicitly requested changes, and never deletes or recreates resources or player data.

**Why this priority**: The master spec requires that re-running setup protects all player data; a destructive re-run would be catastrophic.

**Independent Test**: Run setup twice against the same environment with player data seeded in between; compare row counts and resource identifiers before and after the second run.

**Acceptance Scenarios**:

1. **Given** a completed installation, **When** setup is re-run with the same answers, **Then** it reports every step as "unchanged" (database, configuration, secret, migrations, settings, deployment refreshed) and player data row counts are identical.
2. **Given** setup interrupted after creating the database, **When** re-run, **Then** it finds the database by name, continues from the first incomplete step and does not create a second database.
3. **Given** existing settings, **When** setup is re-run with a different club name but without the update option, **Then** stored settings are preserved and the difference is reported; with the update option, only the answered keys change.
4. **Given** a manifest for one account while the operator is signed in to a different account, **When** setup is re-run, **Then** it refuses unless the operator explicitly confirms switching accounts.
5. **Given** a database with the expected name that does not contain this application's schema history but contains other tables, **When** setup runs, **Then** it refuses to use it and changes nothing.
6. **Given** a re-run on a new workstation without a local manifest, **When** setup runs, **Then** it reconstructs the manifest from hosting lookups.

---

### User Story 3 - Every change validated automatically (Priority: P2)

Every pull request and every push to the main branch runs automated checks: lockfile install, lint, format check, type check, unit tests, runtime integration tests, production build, migration validation on a fresh local database, browser end-to-end tests, secret scanning and dependency audit — without needing any hosting credentials.

**Why this priority**: Constitution VII requires tests, typecheck, lint and build to pass on every commit to main.

**Independent Test**: Open a pull request that introduces (a) a type error, (b) a modified existing migration file, (c) a committed fake token; each run fails at the corresponding check.

**Acceptance Scenarios**:

1. **Given** a pull request from a fork, **When** validation runs, **Then** all checks run without any repository secrets.
2. **Given** a change that edits or deletes an already-merged migration, **When** validation runs, **Then** migration validation fails ("migrations are forward-only").
3. **Given** a committed credential-like string or hosting account/database identifier, **When** validation runs, **Then** the secret/portability scan fails without printing the full value.
4. **Given** a dependency with a known high or critical vulnerability, **When** validation runs, **Then** the audit step fails.

---

### User Story 4 - Automatic deployment from main (Priority: P2)

After the club adds a minimum-privilege hosting token and its installation identifier to the repository settings, every successful validation on main deploys automatically: configuration regenerated, pending migrations applied (with a recovery bookmark recorded first), build, deploy, smoke checks, and the URL and version reported in the run summary. Forks without these settings skip deployment cleanly.

**Why this priority**: Ongoing deployment is a primary objective; it depends on US1 having created the installation.

**Independent Test**: In a test repository with secrets configured for a test account, merge a change; the deployed version endpoint reports the merged commit. In a fork without secrets, the deploy workflow ends successfully with a "not configured" notice.

**Acceptance Scenarios**:

1. **Given** the token secret and installation-identifier variable are present, **When** validation on main succeeds, **Then** deployment runs non-interactively and reports URL and version.
2. **Given** either is missing, **When** the workflow triggers, **Then** the deploy job is skipped and the run succeeds with a notice explaining how to configure it.
3. **Given** a migration fails during deployment, **When** the job stops, **Then** the new code is not deployed, the recorded recovery bookmark and rollback instructions are in the run summary.
4. **Given** smoke checks fail after deployment, **When** the job ends, **Then** it fails, names the failing check and links to the rollback procedure; nothing is deleted automatically.
5. **Given** two merges in quick succession, **When** deployments trigger, **Then** they run one at a time in order.
6. **Given** the CI setup guide, **When** the operator follows it, **Then** they can create the token with exactly the required permissions and set secrets/variables either with the command-line GitHub client or the web UI.

---

### User Story 5 - Local full-stack development (Priority: P3)

A developer runs one command to get the complete application locally: local database, migrations, seeded settings, optional synthetic demo data, backend and frontend with live reload — without any hosting account.

**Why this priority**: Needed by contributors and by tests (e2e), but not by clubs installing the product.

**Independent Test**: On a fresh clone after dependency install, run the dev command; open the local URL; the welcome page and `/api/v1/health` respond.

**Acceptance Scenarios**:

1. **Given** a fresh clone, **When** the developer runs the dev command, **Then** local configuration and local secrets are generated (gitignored), migrations are applied to a local database, settings are seeded, and both servers start.
2. **Given** the demo option, **When** dev starts, **Then** synthetic players and QSOs are loaded.
3. **Given** a prepare-only option, **When** run, **Then** the local environment is initialised without starting servers (used by tests).
4. **Given** the reset option, **When** confirmed by typing `reset`, **Then** only local state is wiped and recreated.

---

### User Story 6 - Diagnose an installation (Priority: P3)

An operator runs the doctor command to check tools, authentication, configuration, database reachability, pending migrations, deployment health, secret presence and quota usage, each with a pass/warn/fail line and remediation advice.

**Why this priority**: Reduces support burden; not required to install.

**Independent Test**: Seed six misconfigurations (old Node, logged out, missing generated config, unreachable database, pending migration, missing salt secret) one at a time; doctor reports each with a remediation message.

**Acceptance Scenarios**:

1. **Given** a healthy installation, **When** doctor runs, **Then** all checks pass and current database size and daily usage (where available) are shown against Free-plan limits.
2. **Given** a misconfiguration, **When** doctor runs, **Then** the failing check names the cause and the command that fixes it; exit status is non-zero for failures and zero for warnings only.

---

### User Story 7 - Prove portability with a clean-room installation (Priority: P3)

A club (or the project in a dedicated test account) performs the documented clean-room acceptance test: a new person, using only the published repository and documentation, installs into an account unrelated to the original author and confirms everything works; the fork/transfer guide explains how a club takes ownership.

**Why this priority**: Final release gate for portability; depends on all other stories.

**Independent Test**: Follow the documented procedure end-to-end and record a pass/fail result per step.

**Acceptance Scenarios**:

1. **Given** the published repository and docs only, **When** a tester in a separate account follows the procedure, **Then** setup, CI deploy and smoke checks pass with zero source edits and no reference to the original author's account, DNS, secrets, database or GitHub identity.
2. **Given** a club taking over an installation, **When** it follows the transfer guide, **Then** it can move data via backup/restore (feature 007) into its own account and switch CI credentials.

### Edge Cases

- Account has no `workers.dev` subdomain yet: setup detects it and gives the one-time manual step (or the hosting CLI's own registration prompt) before deploying.
- Hosting token lacks a required permission: the failing operation is named with the missing permission.
- The account already uses 5 scheduled triggers: deployment fails with a message explaining the per-account limit and options.
- A worker with the chosen name already exists but no manifest is found: setup requires an explicit adopt option before deploying over it.
- Installation identifier invalid (upper case, too long, leading digit): rejected with the allowed pattern before any hosting call.
- Migration fails half-way during setup or deploy: stop, report the migration, the recovery bookmark, and the rollback policy; no deployment of code that needs the failed migration.
- Network failure mid-step: the step is reported as failed; re-running resumes safely.
- Free-plan database count limit reached: creation failure reported with guidance.
- Windows paths and shells: all scripts work in PowerShell, cmd and POSIX shells.
- Fork pull requests: never receive secrets; deploy never runs for them.
- Secret scan finds synthetic fixture keys: synthetic fixtures under `tests/fixtures/` are explicitly allowlisted; nothing else is.

## Requirements *(mandatory)*

### Functional Requirements

**Setup wizard**

- **FR-801**: The system MUST provide one setup command that produces a working, independent installation in the operator's own hosting account without editing source code or committed configuration; setup, deploy, doctor and dev MUST work on Windows (PowerShell and cmd), macOS and Linux.
- **FR-802**: Step 1 MUST verify Node ≥ 22, npm and the project's pinned hosting CLI (major version 4) and report optional Spec Kit tooling (`uv`, `specify`) as informational only; a failing check MUST stop setup with the required version and installation hint.
- **FR-803**: Interaction MUST be limited to hosting login/account selection and club choices (installation identifier, club name, rules preset, region/mask, registration mode, leaderboard visibility, optional bot check). Every prompt MUST have an equivalent flag; with the non-interactive option a missing required value MUST stop setup listing the missing flags.
- **FR-804**: The installation identifier MUST match `^[a-z][a-z0-9-]{2,39}$`; the worker name MUST equal the identifier and the database name MUST be `<identifier>-db`.
- **FR-805**: Step 4 MUST look up the database by name, create it only if absent, record its actual identifier, and refuse to use an existing database that has user tables but no record of this application's initial migration.
- **FR-806**: Step 5 MUST generate the environment-specific configuration (gitignored) from a committed template; regeneration from the same inputs MUST be byte-identical; the committed template MUST contain no account identifiers, database identifiers, URLs, tokens or club values.
- **FR-807**: Step 6 MUST generate the IP-hashing salt from a cryptographically secure source (≥ 256 bits) and store it only in the hosting secret store — uploaded as soon as the worker exists, at the latest immediately after the first deployment and before smoke checks; an existing salt MUST be kept on re-run unless rotation is explicitly requested; an optional bot-check secret MUST be accepted only via hidden prompt or environment variable. Secret values MUST never be printed, logged, or written to any repository file or the manifest.
- **FR-808**: Step 7 MUST apply only pending version-controlled migrations to the hosted database; a failure MUST stop setup before deployment.
- **FR-809**: Step 8 MUST seed settings insert-if-absent, preserve existing values unless the update option is given (then change only answered keys), and report differences between answers and stored values.
- **FR-810**: Step 8 MUST verify that the chosen rules preset's fleet can be placed on the chosen eligibility mask and stop before deployment otherwise.
- **FR-811**: Step 9 MUST NOT create any organiser account, default password, bootstrap credential or administrative endpoint; it MUST verify organiser capability by performing a read-only query of the hosted database with the operator's own hosting credentials (using the organiser status command of feature 007 when available).
- **FR-812**: Step 10 MUST build the frontend and deploy the worker with static assets and the single daily scheduled trigger at 00:05 UTC, with a build identifier equal to the source revision.
- **FR-813**: Step 11 MUST run smoke checks — health; version (build identifier matches); public configuration; SPA index served for `/` and an unknown client route; current game metadata; anonymous current-principal response — and exit non-zero naming each failing check, without deleting or rolling back resources automatically.
- **FR-814**: Step 12 MUST print the URL and a handover checklist (save manifest, configure CI, take first backup, choose registration policy, review free-tier budget, rehearse key recovery) and write the installation manifest containing no secrets.
- **FR-815**: Re-running setup MUST detect existing state from the manifest and hosting lookups (database, worker, secret presence by name, applied migrations, settings), perform only missing or explicitly requested changes, print a per-step changed/unchanged summary, never delete or recreate resources, and on failure print how to resume.
- **FR-816**: If the manifest's account differs from the authenticated account, setup MUST refuse unless the operator explicitly confirms the switch; if a worker of the chosen name exists without a manifest, setup MUST require an explicit adopt option.
- **FR-817**: Without a local manifest, setup MUST reconstruct it from hosting lookups.

**Deploy, doctor, dev**

- **FR-818**: The deploy command MUST be non-interactive: regenerate configuration, record the database recovery bookmark, apply pending migrations, seed newly introduced setting keys insert-if-absent, build, deploy, run the FR-813 smoke checks, update the manifest's last-deployment record (when present), and be safe to re-run.
- **FR-819**: The deploy command MUST work in CI from environment values only (hosting token, account identifier, installation identifier) without a manifest file.
- **FR-820**: The doctor command MUST check tool versions, authentication and account, manifest and generated configuration consistency, database reachability, pending migrations, worker health, secret presence (names only), `workers.dev` availability, and show database size and daily usage where available against Free-plan limits with links to `docs/FREE_TIER_BUDGET.md`; failures exit non-zero, warnings exit zero.
- **FR-821**: The dev command MUST start a local full stack (local database, migrations, settings seed, generated local secrets, backend and frontend with live reload) without a hosting account, and support demo data, prepare-only, assets-only (single origin, used by e2e) and confirmed local reset options.

**CI/CD**

- **FR-822**: The validation workflow MUST run on pull requests and pushes to main: lockfile install, lint, format check, type check, unit tests, runtime integration tests, production build, migration validation on a fresh local database (all migrations apply; existing migration files unmodified; sequential naming), browser end-to-end tests, secret scan, portability scan and dependency audit failing on high/critical; it MUST need no secrets.
- **FR-823**: The deployment workflow MUST run only after successful validation on main (or manual dispatch), only when the hosting-token secret and installation-identifier variable exist (otherwise skip with a notice and succeed), use the account identifier from repository configuration, run the deploy command, publish URL and version in the run summary, serialise deployments, and never print secrets.
- **FR-824**: Automated deployment MUST succeed with a hosting token holding only Workers Scripts Edit, D1 Edit and Account Settings Read permissions; documentation MUST state these exactly.
- **FR-825**: Documentation MUST give both GitHub CLI commands and web-UI steps for setting the secrets and variables.
- **FR-826**: Migrations MUST be forward-only; changes to migrations, infrastructure scripts or workflows MUST carry a rollback section in the pull request; the rollback policy MUST define rollback as either a new forward migration or a point-in-time restore to the bookmark recorded by deploy, within the provider's point-in-time window (7 days on the Free plan).

**Portability and documentation**

- **FR-827**: A portability scan MUST fail validation if committed files contain hosting account identifiers, database identifiers, deployed URLs of a specific installation, or credential-like strings, except allowlisted synthetic fixtures.
- **FR-828**: The installation MUST work on the free `workers.dev` address without a custom domain; custom domains MUST be documented as optional.
- **FR-829**: `docs/INSTALL.md` MUST cover prerequisites, interactive and non-interactive setup, re-run, troubleshooting, the clean-room acceptance procedure and a link to the removal procedure; `docs/CI_SETUP.md` MUST cover token creation, secrets/variables, fork and transfer guides and the rollback policy; `docs/FREE_TIER_BUDGET.md` MUST list the verified Free-plan limits with verification date and source links, a 25/50/100/250-player capacity estimate, the scheduled-trigger per-account limit and any optional non-free costs.
- **FR-830**: A clean-room installation acceptance test MUST be documented and executed by the installing club or in a dedicated test account (never the project's production account without owner authorisation, C-21), with PASS/FAIL results recorded per step, with date and environment, in this feature's quickstart validation log.

### Key Entities

- **Installation manifest**: non-secret record of one installation — identifier, account, worker name and URL, database name and identifier, club name, chosen presets, timestamps, last deployment (version, build id, recovery bookmark).
- **Configuration template / generated configuration**: committed parameterised hosting configuration and its gitignored, environment-specific rendering.
- **Settings seed**: initial club settings derived from answers and committed defaults.
- **Setup step result**: per-step status (done, unchanged, skipped, failed) with a human message.
- **Smoke check**: named probe with expected outcome.
- **CI configuration**: repository secret (hosting token) and variables (installation identifier, account identifier).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-801**: An operator meeting the prerequisites completes first installation to a working URL in ≤ 20 minutes, answering ≤ 10 prompts (excluding hosting login).
- **SC-802**: Re-running setup on a populated installation results in 0 changed player-data rows and 0 deleted or recreated resources.
- **SC-803**: Non-interactive setup with all flags completes with 0 prompts when already authenticated.
- **SC-804**: Pull-request validation completes in ≤ 15 minutes.
- **SC-805**: From a merge to main to a smoke-checked live version takes ≤ 10 minutes after validation passes.
- **SC-806**: 0 secret values appear in setup/deploy output, CI logs, generated committed files or the manifest (verified by automated scanning of captured output).
- **SC-807**: The clean-room installation passes 100% of smoke checks with 0 source-file edits.
- **SC-808**: Doctor reports each of the 6 seeded misconfigurations with a cause and remediation in 100% of tests.
- **SC-809**: From a fresh clone with dependencies installed, a developer has the local app running in ≤ 5 minutes.

## Assumptions

- The operator can create or use a Cloudflare account on the Free plan and a GitHub account; account creation itself is manual.
- Creating a Turnstile widget (optional) is a manual dashboard step; setup only stores its site key and secret.
- Rules presets, regions and masks are committed under `config/` by features 001 and 002; the worker, migrations and frontend come from features 003–006; organiser status/backup commands from 007-organiser-operations-and-data-recovery.
- Lint and formatting tools are dev-only dependencies chosen under ADR-0009 (minimal dependencies).
- Free-plan quotas are re-verified from official documentation immediately before each release (Constitution I).
