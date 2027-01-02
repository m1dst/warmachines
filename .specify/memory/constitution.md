# War Machines Constitution

War Machines is a monthly competition for amateur radio clubs, free for non-commercial use. Every club runs
its own independent installation on Cloudflare's Free plan. These principles govern every
specification, plan, task, and line of code in this repository.

## Core Principles

### I. Free-Tier First (NON-NEGOTIABLE)

- The production runtime MUST consist of exactly one Cloudflare Worker (serving static assets and
  the JSON API) plus one Cloudflare D1 database. No other paid or optional Cloudflare product
  (KV, R2, Durable Objects, Queues, Pages Functions) may become a requirement.
- Every request handler MUST be designed to stay within the verified Free-plan limits recorded in
  `docs/FREE_TIER_BUDGET.md` (currently 10 ms CPU per invocation, 50 D1 queries per invocation,
  100 bound parameters per statement, 100,000 Worker requests/day, 5 M D1 rows read/day,
  100,000 D1 rows written/day, 500 MB per database).
- Heavy work (ADIF parsing, whole-season simulation, bulk rebuilds) MUST run in the browser or in
  local Node tooling, never in the Worker.
- Limits MUST be re-verified against official Cloudflare documentation before each release, and
  the capacity estimate (25/50/100/250 players) MUST be kept current.

Rationale: clubs adopt the project only if it costs nothing and cannot surprise them with bills.

### II. Portable, Club-Owned Deployments (NON-NEGOTIABLE)

- A club MUST be able to fork the repository, run `npm run setup`, and obtain a working
  installation in its own Cloudflare account without editing source code.
- Source code and committed configuration MUST NOT contain account IDs, database IDs, URLs,
  API tokens, secrets, or club-specific values. Environment-specific configuration is generated
  into gitignored files from committed templates.
- Setup, deploy, and migration tooling MUST be idempotent and MUST NOT destroy or overwrite
  player data or cloud resources automatically. Destructive operations require an explicit,
  typed owner confirmation.
- No installation may depend on a service, licence, or API operated by the original authors.

### III. Server-Authoritative, Deterministic Game Results (NON-NEGOTIABLE)

- All shots, hits, destructions, scores, and rankings MUST be computed on the server from
  persisted QSO records and the game's immutable rules and fleet. Client-supplied results are
  never accepted.
- The game engine MUST be a pure TypeScript package with no dependency on React, Cloudflare, the
  network, the clock, or random sources other than an injected deterministic seed.
- Given the same QSO set, rules snapshot, and fleet, the engine MUST produce byte-identical
  results regardless of upload order, batch boundaries, or platform. Ordering ties MUST be broken
  by documented stable keys.
- Derived results (`game_results`) are a rebuildable projection; QSOs + rules + fleet are the
  source of truth.

### IV. Immutable Completed Games and Versioned Rules

- Each game MUST store an immutable snapshot of its rules, region, eligibility mask, fleet, and
  engine version at creation. Later configuration changes MUST NOT alter any existing game.
- Fleets MAY be regenerated only before a game starts and before any QSO is attributed to it.
- Sole exception to the frozen snapshot: the counting rules of a game that is not yet completed
  (which modes count, `modes`, and whether contacts without a locator use allowance,
  `locatorRequired`) MAY be changed by an organiser with the audited `game set-modes` and
  `game require-locator` commands. The fleet, its commitment and every other rule stay frozen; the old and new rules
  hashes are recorded in the audit log and results are recomputed (ADR-0014). Before a game
  starts (so it has no contacts), its bands that count (`bands`) MAY also be changed with the
  audited `game set-bands` command, just as its fleet may be regenerated.
- Completed games MUST persist their final standings permanently and MUST remain reproducible
  by replay for as long as their QSO records are retained. Raw QSOs MAY be purged only by the
  documented retention policy (default 24 months) or a processed player deletion request
  (privacy obligations); the persisted final standings then remain the authoritative record
  (ADR-0013). Tooling MUST report such games/players as "not replayable" rather than as
  mismatches.
- Rule semantics changes MUST bump the engine/rules version and be recorded in an ADR.

### V. Hidden Information Stays Hidden

- Undiscovered machine positions, fleet seeds, and unrevealed layouts MUST NOT appear in any
  public or player API response, static asset, frontend bundle, log line, or error message.
- Automated tests MUST assert that player-facing endpoints cannot disclose unhit machine cells.

### VI. Security and Privacy Minimisation

- Access keys MUST be server-generated with at least 128 bits of entropy, shown once, and stored
  only as a one-way verifier. Session tokens MUST live only in `Secure`, `HttpOnly`, `SameSite`
  cookies and be stored only as hashes.
- Deleting or resetting a credential MUST NOT reopen an existing callsign for arbitrary claim.
  Recovery requires organiser approval and one-time issuance.
- All state-changing requests MUST pass CSRF/origin checks; all inputs MUST be validated with
  bounded sizes; all SQL MUST be parameterised; responses MUST carry security headers and a CSP.
- Store the minimum personal data required for play and audit. Never store full uploaded ADIF
  files by default. Never log keys, session tokens, cookies, or verifiers.

### VII. Test-First Game Engine and Verified Acceptance

- Game-engine behaviour (Maidenhead mapping for all 100 cells and boundaries, eligibility,
  chronological allowance, deduplication, placement, scoring, ranking) MUST be specified by
  failing tests before implementation.
- Each feature MUST be verified against its acceptance criteria with automated unit,
  integration (Workers runtime + D1), and end-to-end (browser) tests as applicable. Code
  existing is not evidence of completion.
- `npm test`, typecheck, lint, and production build MUST pass on every commit to `main`.

### VIII. Accessible, Responsive Experience

- Every view MUST work on desktop, tablet, and mobile widths, be fully keyboard operable, meet
  WCAG 2.2 AA contrast, have visible focus, label all controls, and never convey state by colour
  alone (cell states use distinct symbols and text).
- Geographic views MUST be rendered from bundled, georeferenced vector data with no third-party
  tile service or API key. Concept art is never treated as geographic truth.

## Engineering Constraints

- **Language**: TypeScript (strict) for engine, parser, Worker, frontend, and tooling.
- **Dependencies**: minimal; each runtime dependency requires justification in the relevant plan.
  No paid SaaS, external database, or third-party identity provider.
- **Data**: D1 schema changes only through numbered, forward-only, version-controlled
  migrations with documented rollback.
- **API**: versioned under `/api/v1/` with typed contracts and stable error codes.
- **Observability**: structured JSON logs with request IDs; no secrets or personal tokens.
- **Licence**: PolyForm Noncommercial 1.0.0, source public, no commercial use (ADR-0033); bundled third-party data and fonts must carry compatible licences.

## Development Workflow and Quality Gates

- Work follows GitHub Spec Kit: constitution → specify → clarify → plan → checklist → tasks →
  analyze → implement → converge. Spec Kit artifacts in `specs/` MUST reflect the actual
  implementation and be updated with behaviour changes.
- Significant design decisions are recorded as ADRs in `docs/decisions/`. A changed decision is
  recorded in a new ADR that supersedes the old one; history is never silently rewritten.
- Requirements carry stable IDs; `docs/TRACEABILITY.md` maps requirements to tests.
- Changes to migrations, infrastructure scripts, or CI workflows require review and a documented
  rollback path.
- No deployment to a production Cloudflare account and no paid resource provisioning without the
  account owner's explicit authorisation.

## Governance

This constitution supersedes other project practices. Amendments require a pull request that
updates this file, states the semantic version bump (MAJOR: principle removal or redefinition;
MINOR: new principle or material expansion; PATCH: clarification), and updates affected Spec Kit
artifacts and ADRs. Every review and every `/speckit-analyze` run checks compliance; constitution
conflicts are treated as critical findings. Runtime development guidance for agents lives in
`AGENTS.md`.

**Version**: 1.3.0 | **Ratified**: 2026-11-27 | **Last Amended**: 2027-01-02

Amendment log: 1.3.0 (MINOR): the licence is PolyForm Noncommercial 1.0.0
(ADR-0033). 1.2.0 (MINOR): Principle IV also allows changing the bands of a game before it
starts (`game set-bands`). 1.1.0 (MINOR): Principle IV allows changing the counting rules (modes, locator rule) of a
game that is not yet completed through audited admin commands (ADR-0014); the opening line
no longer says FT8-only. 1.0.1 (PATCH) — clarified Principle IV's replayability guarantee against the
retention and deletion obligations in master spec §8 (ADR-0013).
