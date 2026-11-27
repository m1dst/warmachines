# War Machines — Product, Technical and Deployment Specification

**Version:** 1.1  
**Date:** 27 November 2026  
**Status:** Implementation brief; game balancing remains provisional  
**Audience:** AI coding agent / future club maintainers  
**Primary objective:** A complete, independently deployable FT8 game running on Cloudflare's Free plan, with automated setup and ongoing deployment.

> **Agent instruction:** Build a working, tested, documented application, not only mock-ups. Use **GitHub Spec Kit** as the mandatory specification-driven development workflow. Do not provision paid infrastructure or deploy into an existing production environment without explicit authorisation.

---

## 1. Product vision

War Machines is a monthly amateur radio club competition. Amateur radio operators upload ADIF logs containing FT8 QSOs. Each valid QSO can reveal a square on a shared 10 × 10 geographical board based on the contacted station's four-character Maidenhead locator. Hidden war machines occupy adjacent squares. A previously unplayed valid square is a shot: it can be a hit or miss. Players score points for hits and destruction bonuses; a monthly leaderboard determines the winner.

The initial competition is a **small, trusted, club-only trial**. QSOs are accepted on the honour system. The system nevertheless protects accounts, prevents accidental duplicate scoring, never trusts client-calculated results, and does not expose hidden fleet locations.

### Goals

- Run on **one Cloudflare Worker serving static assets and JSON APIs**, plus **Cloudflare D1**, within free limits at modest scale.
- Support one-click-like registration when a player first uploads an ADIF file, identified by callsign and issued a private access key.
- Accept repeat imports of complete or partial ADIF logs safely and without duplicate scoring.
- Publish transparent rules, tactical and geographical boards, progress, historical results, and monthly leaderboards.
- Keep initial fleet sizes, scoring, deployment mask and QSO allowance configurable and versioned.
- Provide a fully reproducible deployment into a **different club's own Cloudflare account**: no shared service, licence key, vendor-operated API or manual editing of source code.
- Use **Spec Kit** to manage requirements, technical planning, tasks, implementation evidence, and future changes.

### Non-goals for MVP

Live WSJT-X UDP ingestion, QRZ/LoTW/eQSL verification, public social login, monetary prizes, native mobile applications, real-time attacks between players, paid authentication services and server-side parsing of large ADIF files.

---

## 2. Mandatory GitHub Spec Kit development process

Use **GitHub Spec Kit** (https://github.com/github/spec-kit; official docs: https://github.github.com/spec-kit/) as the primary development and traceability framework. The repository must contain the generated Spec Kit structure and artifacts, not just a standalone requirements document. Follow the current official CLI and integration instructions; command names and agent integrations can evolve.

### Initialisation

On a development machine with `uv` installed, install the Specify CLI and initialise for the actual coding agent:

```bash
uv tool install specify-cli
specify init war-machines --integration codex
```

Replace `codex` with the agent's supported integration as needed; use `specify integration list` to confirm the installed version. If the repository already exists, use Spec Kit's **existing-project adoption** workflow rather than overwriting it. Noninteractive automation should use documented noninteractive CLI flags.

### Required development workflow

1. **Constitution:** Establish and commit `.specify/memory/constitution.md`. Non-negotiable principles: free-tier-first, portable deployments, privacy minimisation, server-authoritative game results, deterministic replay, test-first game engine, immutable completed games, accessibility, and no hardcoded secrets/resource IDs.
2. **Specify:** Split the application into bounded feature specifications, with observable acceptance criteria and user stories.
3. **Clarify:** Resolve ambiguities and document choices; do not silently invent permanent game rules.
4. **Plan:** Document architecture, database, API contracts, deployment, constraints and research.
5. **Checklist:** Validate requirement quality before implementation.
6. **Tasks:** Produce ordered, actionable tasks with dependencies and test requirements.
7. **Analyze:** Check specification, plan and tasks for gaps, duplication and contradictions, and fix any findings.
8. **Implement:** Implement in small reviewable slices with tests and working demonstrations.
9. **Converge:** Verify implemented behaviour against specification and tests, add missing tasks, and repeat until all mandatory acceptance criteria pass.

Depending on integration/version, these agent-invoked steps appear as `/speckit-constitution`, `/speckit-specify`, `/speckit-clarify`, `/speckit-plan`, `/speckit-checklist`, `/speckit-tasks`, `/speckit-analyze`, `/speckit-implement`, `/speckit-converge`, or corresponding dot-delimited command forms. **These are agent commands, not shell commands.** Check the commands installed by `specify init` rather than assuming one naming convention.

### Feature breakdown for Spec Kit

Create separately reviewable feature specifications, for example:

1. `game-engine-maidenhead-and-scoring`
2. `fleet-generation-and-deployment-eligibility`
3. `adif-parsing-and-chronological-imports`
4. `player-identity-credentials-and-sessions`
5. `game-board-and-member-experience`
6. `leaderboards-history-and-game-lifecycle`
7. `organiser-operations-and-data-recovery`
8. `cloudflare-bootstrap-and-github-cicd`
9. `simulation-and-balancing`

Keep requirements (`what/why`) distinct from architectural decisions (`how`). This master file is the **product and operational input** to Spec Kit; generated `spec.md`, `plan.md` and `tasks.md` become the maintained implementation artifacts. Add traceable requirement IDs, acceptance tests and decisions. Update these artifacts when behaviour changes.

### Required documentation of decisions

Provide an `docs/decisions/` directory with short architecture decision records (ADRs), covering at least: choosing Worker Static Assets vs Pages, D1 vs alternatives, ADIF browser parsing, authentication and recovery, deterministic game replay, game-rule versioning, the land/activity eligibility mask, and deployment ownership. Each ADR records status, date, context, alternatives, consequences, and links to relevant Spec Kit feature artifacts. Superseded decisions must link to replacements; never silently overwrite decision history.

### Agent start prompt

> Read `WAR_MACHINES_SPEC.md`. Initialise/adopt GitHub Spec Kit, establish the constitution, and split the requirements into the specified features. Run clarify/plan/checklist/tasks/analyze before implementation. Implement the reusable game engine and deterministic historical simulator first. Then build the Cloudflare app and the fully automated installation path. Run tests and convergence checks after each feature. Do not deploy paid resources or production changes without approval. Deliver a full repository, tested fresh installation, restoration procedure and a requirements-to-tests report.

---

## 3. Technology and Cloudflare architecture

| Concern | Choice | Notes |
|---|---|---|
| UI | React + TypeScript + Vite | Responsive, accessible; no SSR requirement |
| Map | Leaflet or MapLibre; bundled GeoJSON | Avoid billable tiles or external API keys |
| API | TypeScript Cloudflare Worker (Hono optional) | Same origin as static assets |
| Static hosting | Worker Static Assets | Static assets need not invoke Worker for ordinary requests |
| Persistence | Cloudflare D1 / SQLite | Versioned migrations, indexes, backups |
| ADIF | Browser-side TypeScript parser | Send compact, bounded batches |
| Game logic | Pure, independently testable TypeScript package | Shared types, server-authoritative computation |
| Authentication | Callsign + random secret key, secure sessions | No paid identity platform |
| Deployment | Wrangler + GitHub Actions | Account owned by each club |
| Bot mitigation | Optional Turnstile | Verify tokens server-side |
| Testing | Vitest, Workers integration tests, Playwright | Local and deployed smoke tests |
| Optional raw files | R2, disabled by default | Not needed for MVP |

Do not use Cloudflare-specific APIs in pure game-engine logic. Avoid Durable Objects, queues, R2 and KV unless a measured requirement warrants them; unnecessary services increase installation complexity.

### Free-tier constraints

As of November 2026 Cloudflare documents **100,000 Worker requests/day** and **10 ms CPU time per invocation** for Workers Free, subject to plan and product rules. Static asset requests are free and unlimited when served directly through Worker Static Assets. D1 and other products have separate quotas, including storage, read and write limits. **The implementing agent must verify all current quotas from official Cloudflare docs immediately before delivery and include a 25/50/100/250-player capacity estimate.** Do not promise that free services are unlimited or that exceeding an allowance always causes automatic paid billing.

- Parse large ADIF files in-browser, not in Workers.
- Batch imports into small payloads; avoid a network request per QSO.
- Keep Worker work bounded and measure real CPU time.
- Store minimal QSO records and avoid storing full uploaded files.
- Cache public configuration and avoid leaderboard polling storms.
- Provide clear user-facing error messages if quotas or size limits are hit.
- `workers.dev` must work without a paid domain; custom domains are optional.

---

## 4. Gameplay board and geography

### Default region

- **Longitude:** 2°E (west) to 22°E (east).
- **Latitude:** 43°N (south) to 53°N (north).
- **Grid:** 10 columns labelled A–J west to east, and 10 rows labelled 1–10 north to south.
- **One game square:** one complete **4-character Maidenhead square**, 2° of longitude by 1° of latitude.

For a locator `AB12` (conceptual example), compute the lower-left corner with letter indices A = 0:

```typescript
const lon = (firstLetterIndex * 20) - 180 + (thirdDigit * 2);
const lat = (secondLetterIndex * 10) - 90 + fourthDigit;
const col = (lon - region.west) / 2;
const row = region.north - lat - 1;
```

A valid board cell requires integer `col` and `row` in `[0,9]`. Use the first four characters of valid 4-, 6- or 8-character locators for play; validate the full locator format. Verify edge inclusivity and negatives, including 2°E / 22°E and 43°N / 53°N boundaries. Example checks:

| Locator | Board position |
|---|---|
| `JO20` | B3 |
| `JO31` | C2 |
| `JO40` | D3 |
| `JN58` | E5 |
| `JN69` | F4 |

These examples supersede an erroneous mapping table in the initial draft specification.

### Board presentation

- Tactical view: 10×10 grid with labels, status markers and machine silhouettes/icons.
- Geographical view: accurate coastline/country outlines, the identical georeferenced grid, and discoverable locator/bounds metadata.
- Cell states: unplayed, miss, hit, destroyed, ineligible/blocked, with accessible symbols beyond colour.
- Never treat artistic concept maps as geodetically exact geographical evidence.
- Historical games must retain the exact region they used.
- Region definition must be configurable and validated, not hard-coded to Europe; must align with four-character locator boundaries.

### Deployment eligibility

Use a **versioned eligibility mask** per board: 100 flags indicating whether machines may occupy each cell. Generate an initial candidate mask from actual land coverage and historical FT8 activity. Do not classify a square as valid merely because one operator once worked it; don't treat a sea-majority cell as equally playable. Include a visual/manual review process and metadata explaining eligible/blocked decisions. Ship generation must fail clearly if legal contiguous placements are impossible.

---

## 5. Fleet rules and monthly game lifecycle

### Initial fleet (provisional)

| Machine | Connected cells |
|---|---:|
| Tank | 2 |
| Artillery Battery | 2 |
| Fighter Squadron | 3 |
| Missile Launcher | 3 |
| Command Vehicle | 4 |
| **Total** | **14** |

The five-machine theme is desired, but **these lengths are a proposal, not a simulation-verified balance choice**. Earlier research used a 17-cell fleet (2/3/3/4/5), which was exceptionally hard to clear. Fleet size and rewards must stay configurable by game.

### Placement

- Straight contiguous horizontal or vertical cells.
- Entirely inside the board and eligibility mask.
- No overlap; allow an optional no-touch rule, disabled by default.
- Same secret fleet for every player in a given monthly competition.
- Deterministically reproducible from securely generated seed + rules/eligibility version.
- Regeneration permitted only before game starts; configuration immutable afterward.
- Hidden machine coordinates cannot appear in public/player APIs, assets or frontend bundles before permitted reveal.

### Competition schedule

- Calendar months in UTC: `[first-day 00:00, next-month first-day 00:00)`.
- New monthly game can be created via organiser command or idempotent scheduled/first-access lifecycle handler.
- Completed game: persist final leaderboard, immutable rules snapshot, machine layout and geographic eligibility version; optionally reveal fleet.
- A later global configuration change must never alter past results.
- Rules need semantic version or explicit immutable snapshot.

---

## 6. FT8 QSO eligibility and scoring

### Eligible contact for QSO allowance

An FT8 QSO counts toward the monthly allowance when it:

- falls within the competition month by logged UTC date/time;
- belongs to the authenticated station/approved station alias where the log supplies station identity;
- includes a valid worked callsign and supported band/frequency;
- has normalised mode FT8 (not FT4, SSB or a similarly named other mode).

**All eligible FT8 QSOs consume allowance even when outside the board or missing a valid contacted station locator.** Distinguish `eligible FT8 contact` from `valid geographical shot`.

### Monthly limit

Default: **250 earliest eligible FT8 QSOs in UTC chronological order** (experimental; alternatives 100/150/200 should be tested). Do not take the first 250 uploaded rows or the first 250 on-board contacts. Use stable tie-breaking when timestamps match. Recompute if a newly imported contact predates previously counted contacts.

### Shots

- Each unique four-character contacted-station locator on the board yields at most one shot per player per game.
- A later contact in the same locator, even on another band, consumes its QSO allowance if within the first eligible contacts but does not add another shot.
- Outside-board contacts and contacts with missing/invalid locators generate no shot.
- New month resets shot history and allowance.
- Show counters for FT8 used/remaining, on-board valid contacts, distinct shots, duplicates, missing locator, and out-of-board contacts.

### Scoring (provisional)

- New hit on a machine cell: **1 point**.
- Completely destroyed machine: **+5 points** once.
- Miss or repeat-square contact: **0 additional points**.
- Monthly ranking by highest score; then machines destroyed, then number of machine cells hit, then fewer eligible FT8 QSOs required to reach final score, then earlier last-scoring contact timestamp; exact ties remain tied.
- Achievements (not automatic leaderboard wins): first machine destroyed, three machines destroyed, entire fleet destroyed.

Calculate all outcomes on the Worker from persisted contacts and an authoritative secret fleet; never accept client-submitted points, hits, machine coordinates or ranking.

---

## 7. ADIF import requirements

### Browser parser

- Support `.adi` / `.adif`, drag and drop, full-log repeat imports, and large file progress.
- Correctly parse ADIF's length-delimited records and `<EOR>` (not line splitting); support field case, whitespace, optional type indicators, Unicode rules as applicable, malformed/truncated records and unknown fields gracefully.
- Recognise `CALL`, `STATION_CALLSIGN`, `OPERATOR`, `QSO_DATE`, `TIME_ON`, `MODE`, `SUBMODE`, `BAND`, `FREQ`, `GRIDSQUARE`; avoid interpreting `MY_GRIDSQUARE` as the contacted station's locator.
- Preview record count, current-month FT8 count, locator coverage, potential shots, validation errors and import results before submission.
- Validate again server-side; browser processing is a performance measure, not a security boundary.
- Do not upload unrelated historical contacts by default. If user uploads a whole log, locally filter for relevant month(s).

### Reconciliation and idempotency

- Store a stable QSO fingerprint from normalised station identity, contacted callsign, UTC time, band and mode. Decide/record behaviour for exact same-second duplicate contacts; collisions should be handled conservatively.
- Repeat or retried batches cannot duplicate contacts or awards.
- Corrections require an explicit replace/reconcile operation rather than unintentional duplicate insertion.
- Process sorted QSO dates independent of upload order, with stable tie-breaking.
- Recalculate the entire player's derived monthly game state transactionally (or by safe versioned replacement) after imports/corrections.
- Bounded JSON batches with request IDs and resumption, not one request per contact.
- Do not retain full ADIF files by default; store minimum source fields necessary for replay and reasonable auditability.
- Provide clear errors for file too large, malformed records, session expiry, quota and rate limits.

---

## 8. Account and security model

### First upload registration

A new player enters a callsign, selects a log, sees preview, and when registering receives a **server-generated cryptographically random key** (minimum 128 bits entropy). The key is shown once and the player is prompted to save it. A secure session starts; registration and initial import should have a safe resumable workflow. Use atomic checks/unique constraints to prevent concurrent claims of a callsign.

### Subsequent uploads

- Existing account + valid same-browser session: proceed.
- Existing account without session: demand callsign + key, **never** silently issue another key because someone submitted a log.
- Store a cryptographic verifier, not the plaintext key.
- Keep session token only in a `Secure`, `HttpOnly`, `SameSite` cookie; support logout, expiry and revocation.
- Validate CSRF for cookie-based state-changing requests; restrict cross-origin access and set secure headers/CSP.
- Securely handle login, key rotation, first-claim rate limits and optional Turnstile.

### Trust and registration options

Initial club trial may use open first-claim callsign registration, accepting callsign-squatting risk. Provide an **allowlist option** plus the ability to close registration after members join. No mandatory email/LoTW verification; participant honesty is assumed, but server protects accounts and authoritative game state.

A player may have authorised aliases/contest callsigns that are unique across players. Where an ADIF omits station callsign, apply a documented trust-based fallback rather than silently rejecting all such logs.

### Lost key / D1 administration

A club organiser may use Wrangler/D1 CLI maintenance commands instead of an admin UI. **Deleting a credential must not create an open claim on an existing account**. Provide a recovery state with organiser approval and one-time issuance, revoking all sessions while preserving QSOs and scores. No recovery action can erase player scores by default.

### Privacy

Minimise personal/contact information, support exports/deletion and a configurable retention policy; prevent credential/session token logging. Public leaderboard exposure must be configurable (club-only or public). Honour applicable privacy obligations.

---

## 9. Frontend views

1. **Welcome / rules:** Brand, game explanation, current month, concise first-upload action.
2. **Register / login:** Callsign, ADIF upload and key on first registration; key sign-in on later devices.
3. **Upload:** Drag/drop parser, validation preview, import/reimport summary, failure recovery.
4. **My battle board:** Tactical map and optional geographical overlay, uncovered shots, hits/misses, sunk machines, progress, status/legend.
5. **Leaderboard:** Rank, callsign, points, shots, hits, destroyed machines, QSO count and date/month selection.
6. **History:** Final leaderboards and revealed boards for completed months.
7. **Profile:** Callsign/aliases, import history, session logout, export/delete requests.
8. **Information/help:** Rules and FAQ; game-config values must come from active game's snapshot.

Responsive for desktop/tablet/mobile. Accessibility: keyboard navigation, contrast, focus, labels and non-colour status indicators. Prefer local/bundled geographically correct vector layers over dependent public map tiles. Use the supplied War Machines look as visual inspiration, not as the geographic source of truth.

---

## 10. Data model and migrations

Create versioned SQL migrations and explicit foreign keys, uniqueness constraints and indexes. Suggested tables:

| Table | Core fields |
|---|---|
| `players` | id, canonical_callsign unique, display_name, status, created_at |
| `player_aliases` | id, player_id, canonical_callsign unique, approval |
| `credentials` | id, player_id, secret_verifier, created_at, revoked_at, recovery_state |
| `sessions` | id, player_id, token_hash, expiry, revoked_at |
| `games` | id, UTC start/end, state, region and eligibility snapshots, scoring rules JSON, engine version, finalised_at |
| `machines` | id, game_id, type, length, secret cell positions, reveal state |
| `qsos` | id, player_id, station callsign, worked callsign, UTC time, mode, band, locator, fingerprint, imported_at |
| `imports` | id, player_id, idempotency token, status, record counts, errors, timestamp |
| `game_results` | game_id, player_id, consumed QSO count, unique shots, hits, sunk machines, score, recalculated_at |
| `settings` | key, typed JSON value, updated_at |

Never expose the `machines` secret-position fields to unauthorised responses. `game_results` is a rebuildable projection: QSOs + immutable rules/fleet are source of truth. Provide transactional import and a rebuild command. Optimise for lookups by player/month, timestamp, locator and leaderboard.

---

## 11. Versioned API

Use `/api/v1/` with documented typed request/response contracts and stable error codes.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/v1/config` | Public nonsecret configuration |
| GET | `/api/v1/games/current` | Current game metadata/rules |
| GET | `/api/v1/games/history` | Historic game list |
| GET | `/api/v1/games/:id/leaderboard` | Member/public leaderboard |
| GET | `/api/v1/games/:id/rules` | Immutable rules snapshot |
| POST | `/api/v1/auth/register` | Secure first-claim process |
| POST | `/api/v1/auth/login` | Callsign + key authentication |
| POST | `/api/v1/auth/logout` | Revoke current session |
| GET | `/api/v1/auth/me` | Current principal |
| POST | `/api/v1/imports` | Bounded idempotent QSO batch submission |
| GET | `/api/v1/imports/:id` | Import status |
| GET | `/api/v1/me/games/:id` | Current player's revealed game state |
| GET | `/api/v1/me/qsos` | Imported QSO summary |
| POST | `/api/v1/me/games/:id/rebuild` | Authenticated deterministic recompute |
| GET | `/api/v1/health` | Minimal health status |
| GET | `/api/v1/version` | Deployed version and build identifier |

Privileged operations (player suspension, recovery, registration mode, fleet generation, month finalisation, backup and restore) should initially be via secure Wrangler/D1 CLI scripts. If administrative API endpoints are introduced, require explicit organiser authorization and full auditability. Only return data appropriate for each role.

---

## 12. Automated independent deployment

### Core requirement

A person from another club must be able to fork/clone the repository, run one documented setup command and obtain a usable independent War Machines installation in **their own Cloudflare account**. No hard-coded database IDs, account IDs, keys, URLs or source-code edits should be required. First deployment is interactive only for legitimate authentication, club name, and configurable settings.

### Proposed scripts

- `npm run setup`: guided bootstrap and first deployment.
- `npm run dev`: local full-stack development with local D1 bindings.
- `npm run test`: unit/integration tests.
- `npm run test:e2e`: browser tests.
- `npm run simulate`: replay historical/synthetic QSOs over seeded fleets and export CSV/JSON.
- `npm run deploy`: migrations, build, deploy, smoke checks (safe and idempotent).
- `npm run backup`: documented export with encrypted handling where needed.
- `npm run restore`: guarded restoration to a selected new/known environment.
- `npm run doctor`: environment/quota/auth/configuration diagnostics.

### Setup wizard steps

1. Validate Node/npm/Wrangler and optional `uv`/Spec Kit prerequisites.
2. Run a supported Cloudflare login flow and select account.
3. Ask for installation identifier, club name, default board/rules and registration policy.
4. Check for and create D1 database; retrieve actual database ID.
5. Generate **gitignored** environment-specific Wrangler config/bindings safely (while committing reusable templates).
6. Create cryptographically random secrets; store through Cloudflare secrets and local secret manager mechanisms, never repository or stdout logs.
7. Run version-controlled D1 migrations.
8. Seed initial game config and deployment eligibility mask, check it supports the fleet.
9. Initialise organiser/recovery capability without creating public bootstrap backdoors.
10. Build and deploy Worker + assets.
11. Run API, frontend, D1, auth, and game smoke checks.
12. Print URL and operator handover checklist; save a safe installation manifest without secrets.

Re-running `setup` must detect existing state, protect all player data and only make intended changes. Never destroy resources automatically to recover from failure. Document manual steps only where Cloudflare/GitHub permissions make automation impossible.

### GitHub Actions

- PR workflow: install with lockfile, formatting/lint, typecheck, unit/integration tests, production build, migrations validation, security scanning, no secret exposure.
- Main branch: deploy to configured account via minimum-privilege Cloudflare API token stored as GitHub Secrets, apply safe migrations, run smoke tests, report URL/version.
- If possible, provide a GitHub CLI command or documented GitHub UI steps to set CI secrets; connecting accounts requires the new owner's approval.
- Changes to migrations or infrastructure require review and documented rollback.
- Supply a fork/transfer guide and CI setup guide independent of original author.

### Installation portability acceptance test

Run a genuine **clean-room installation** against a separate test account/environment from just the published repository and docs. Confirm the installation works without the original developer's Cloudflare account, DNS, secrets, database or GitHub identity.

---

## 13. Tests and simulation

### Pure game engine tests

- All 100 mapping cells, field transitions, boundary cases, 4/6/8-char locators.
- Correct worked locator vs operator's own locator.
- Duplicate QSO fingerprints, repeated grids across bands and different months.
- Chronological first-N filtering independent of import order, late imports and corrected logs.
- Missing locators and out-of-board FT8 contacts consume quota but generate no shot.
- Straight contiguous non-overlapping eligible machine placements with deterministic seed.
- One-time hit and sunk awards, scoring and deterministic tie-breakers.
- Frozen historic rules and result reproducibility.

### Security/integration tests

- First registration and concurrent claims; logins, forged identity attempts, session expiration/revocation.
- Callsign reset requires organiser authorization, preserves QSO records and revokes sessions.
- API never reveals hidden machine placements.
- Import batching, idempotency, transaction failures and safe retry.
- D1 migration, backup and restore.
- Club-only leaderboard restrictions where configured.

### User tests

- First upload, saved key, returning member, new device, multiple ADIF uploads, monthly rollovers, leaderboard and board accessibility.

### Historical replay and balancing

Use the supplied competition CSV where available for local analysis; never commit identifiable logs without permission. Support synthetic/anonymised fixtures and seed-controlled runs. Test 100, 150, 200 and 250 QSO allowances, alternative fleet lengths, eligible-square masks and thousands of reproducible placements. Report win probabilities, expected hits/sunk machines, effects of QSO volume and geographic diversity, and availability of machine segments on land.

**Prior findings are exploratory, not guarantees:** In earlier analysis of 2026 competition logs, an original 17-cell fleet was difficult to fully destroy; 250 FT8 QSOs yielded far fewer than 250 distinct shots, and an east-shifted central-European board had better observed locator coverage. Do not bake in a conclusion that 14 machine cells or 250 contacts is optimal without fresh reproducible tests.

---

## 14. Operations, security, and support

Document how to:

- Add/disable callsigns and aliases, toggle first-claim/allowlist registration.
- Recover lost keys safely without releasing existing accounts for arbitrary re-registration.
- Rotate credentials, revoke sessions and diagnose suspicious activity.
- Start, finalise, inspect and replay a competition.
- Export and securely restore D1 state; verify that full backups restore credentials, games and QSOs.
- Recompute scores, investigate a disputed record and retain reproducible audit evidence without claiming RF verification.
- Update Cloudflare dependencies and Spec Kit artifacts, maintain ADRs and changelogs.
- Review actual free-tier quotas and troubleshoot exhausted Worker/D1 allowances.
- Remove an installation and its data only through an explicit owner-confirmed destructive procedure.

Apply rate limits, input size limits, structured validation, SQL parameterisation, anti-CSRF protections, security headers/CSP and secure cookies. Keep session/credential hashes, organiser rights and private fleet positions isolated. Do not collect or retain unnecessary personal data. Document terms/privacy appropriate to the local club and data retention/deletion procedures.

---

## 15. Suggested repository layout

```text
war-machines/
  WAR_MACHINES_SPEC.md
  .specify/
    memory/constitution.md
    ... generated Spec Kit artifacts ...
  specs/
    ... numbered Spec Kit feature directories ...
  docs/
    decisions/
    ARCHITECTURE.md
    RULES.md
    INSTALL.md
    OPERATIONS.md
    SECURITY.md
    BACKUP_RESTORE.md
    FREE_TIER_BUDGET.md
  apps/
    web/
    worker/
  packages/
    game-engine/
    adif-parser/
    shared/
  migrations/
  scripts/
    setup.ts
    deploy.ts
    backup.ts
    restore.ts
    doctor.ts
    simulate.ts
  tests/
    fixtures/
    integration/
    e2e/
  .github/workflows/
    ci.yml
    deploy.yml
  wrangler.jsonc.example
  .env.example
  .dev.vars.example
  package.json
  AGENTS.md
  README.md
  LICENSE
```

Avoid requiring users to customise a committed production `wrangler.jsonc` by hand. If a config is generated, it must be safe to regenerate and `.gitignore` rules must not hide reusable source/config templates from the repository.

---

## 16. Phased delivery

1. **Spec Kit foundation:** Constitution; requirements split, clarification, architecture plan, ADRs, tasks and analysis gate.
2. **Engine + simulation:** Validated Maidenhead conversion, QSO selection/deduplication, fleet generation, scoring, historic replay and metrics.
3. **D1 + API:** Migrations, registration/login, imports, result recomputation, public/historical APIs.
4. **Frontend:** Responsive game board, accurate map, preview/upload flow, leaderboard, help and history.
5. **Automated deployment:** Cloudflare setup, migrations, secure secrets, CI/CD, backup/restore, clean-room install.
6. **Trial validation:** Replay real historical logs, decide initial mask/fleet/allowance, acceptance tests and release documentation.

Complete an implementation/checklist/convergence cycle for every major feature. Provide PRs or commits with test evidence and explicit spec/ADR changes.

---

## 17. Acceptance criteria

- [ ] Source repository includes live Spec Kit constitution, feature specs, plans, tasks, analysis/convergence results and documented ADRs.
- [ ] One Cloudflare Free Worker hosts both website/static assets and versioned API; D1 is the only required persistence service.
- [ ] A fresh club can deploy an independent instance without modifying application source or using the original author's cloud assets.
- [ ] Setup detects/creates D1, configures bindings/secrets, applies migrations and deploys with smoke checks.
- [ ] GitHub Actions reliably validates and deploys updates, with documented initial secrets setup.
- [ ] Browser parses real ADIF formats correctly and submits safe bounded batches.
- [ ] First-upload callsign registration issues a one-time secret; repeated/new-device login works; account recovery requires organiser approval.
- [ ] Repeat and out-of-order imports never award duplicate shots or modify the chronological allowance incorrectly.
- [ ] Each valid contacted locator maps to the exact board cell; all 100 cells and boundaries have tests.
- [ ] All player scores are server authoritative; undiscovered machine locations cannot be obtained from normal APIs.
- [ ] Same monthly fleet/rules for all players; past competitions remain immutable and reproducible.
- [ ] User can view board, hits, misses, sunk machines, QSO consumption, monthly leaderboard and historical games.
- [ ] Configurable fleet size, eligibility mask, QSO cap, score scheme, registration policy and region.
- [ ] Historical log simulator is reproducible, exports reports and supports several QSO limits/fleet sizes.
- [ ] Backup/export, secure restore, credential reset and troubleshooting are documented and tested.
- [ ] Independent clean-room installation, security tests, unit/integration/E2E tests, and Spec Kit convergence checks pass.
- [ ] Free-tier budget/limitations and any optional non-free costs are clearly documented.

---

## 18. Source references

Official materials to consult at implementation time (verify current versions and limits):

- GitHub Spec Kit: https://github.com/github/spec-kit
- Spec Kit docs/SDD workflow: https://github.github.com/spec-kit/quickstart
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Worker Static Assets billing and limits: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- Cloudflare D1: https://developers.cloudflare.com/d1/
- Wrangler: https://developers.cloudflare.com/workers/wrangler/

**Important:** Historical QSO analyses were conducted from a club competition dataset supplied in the original conversation; this document does not include or redistribute member QSO records. The implementing agent must use authorised data for validation and keep raw logs out of public repositories.
