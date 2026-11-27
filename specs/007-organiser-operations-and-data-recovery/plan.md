# Implementation Plan: Organiser Operations and Data Recovery

**Branch**: `007-organiser-operations-and-data-recovery` | **Date**: 2026-11-27 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/007-organiser-operations-and-data-recovery/spec.md`

## Summary

Three Node CLI entry points run on the organiser's workstation with `tsx`:
`npm run admin -- <command> [--env local|remote]` (`scripts/admin.ts`), `npm run backup`
(`scripts/backup.ts`) and `npm run restore` (`scripts/restore.ts`). All database access goes through
`scripts/lib/d1.ts`, a thin wrapper that shells out to `wrangler d1 execute|export|time-travel`
against the D1 database named in the generated `wrangler.jsonc` (remote) or `wrangler.dev.jsonc`
(local). There is no admin web UI or endpoint; organiser authority = the Wrangler login for the
club's Cloudflare account (ARCHITECTURE §1, ADR-0004). Game commands (`prepare`, `regenerate`,
`rebuild`, `replay-verify`, `finalise`, `dispute`) import `packages/game-engine` and compute
locally (C-23), writing results back in bounded, guarded batches. Backups use `wrangler d1 export`
→ SQL; `--encrypt` wraps the SQL in a `.wmbak` container (AES-256-GCM, scrypt) using only
`node:crypto`. Restore is guarded (typed confirmation, target classification, pre-restore backup,
count verification). D1 Time Travel is wrapped as a guarded point-in-time restore.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), executed with `tsx`; Node ≥ 22

**Primary Dependencies**: Wrangler 4 (devDependency, invoked as a subprocess); workspace packages `packages/game-engine`, `packages/shared`; Node built-ins only (`node:util` `parseArgs`, `node:readline/promises`, `node:crypto`, `node:child_process`, `node:fs`). No new runtime dependencies (ADR-0009).

**Storage**: Cloudflare D1 (tables per ARCHITECTURE §5: `players`, `player_aliases`, `credentials`, `sessions`, `registration_allowlist`, `games`, `machines`, `qsos`, `imports`, `import_batches`, `game_results`, `settings`, `rate_limits`, `audit_log`); local files in gitignored `backups/` and `.wm/`.

**Testing**: Vitest 4.1 — unit tests (Node) for argument parsing, SQL encoding, `.wmbak` format, manifest, target classification, dispute formatting; integration tests in `tests/integration/ops/` that run the real CLIs against a throw-away local D1 (`wrangler d1 execute --local --persist-to <tmpdir>`), including the end-to-end restore test (FR-732).

**Target Platform**: Organiser workstation (Windows, macOS, Linux) with Node ≥ 22; targets D1 local (Miniflare) or remote.

**Project Type**: CLI tooling inside the existing monorepo.

**Performance Goals**: SC-702 (250 players × 12 months: backup < 5 min, restore + verify < 10 min); rebuild of one month for 250 players < 2 min; dispute < 1 min.

**Constraints**: D1 limits — 100 KB maximum SQL statement length, 100 bound parameters (not usable via CLI; see research R2), 5 M rows read/day and 100 k rows written/day on Free plan; `wrangler d1 export` briefly blocks the database; Time Travel window 7 days (Free). No secret ever printed except the recovery code (FR-706).

**Scale/Scope**: ≤ 250 players, ≤ 12 games/year, ≤ ~300 k QSO rows; 30 commands.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status |
|---|---|---|
| I. Free-Tier First | No new Cloudflare product; heavy work (rebuild, replay, dispute) runs locally (C-23); reads are keyset-paginated to bound rows read; Time Travel is included in the Free plan | PASS |
| II. Portable, Club-Owned | No IDs in code; DB name/ID from `.wm/installation.json` + generated config; destructive commands require typed confirmation (FR-704); restore never auto-overwrites data (FR-728) | PASS |
| III. Server-Authoritative, Deterministic | Rebuild/replay use the identical `packages/game-engine` and the game's stored rules snapshot; results are a projection (FR-720/721); no client input | PASS |
| IV. Immutable Completed Games | Rebuild refuses completed games; regenerate only before start with zero QSOs; finalise idempotent; settings affect future games only | PASS |
| V. Hidden Information | Fleet layout only via explicit audited reveal; seed never printed (FR-706, FR-716); dispute shows outcomes the player already sees | PASS |
| VI. Security & Privacy | Recovery code ≥ 128 bits, verifier only; no secrets in output/audit; C-14 deletion; retention. **SQL parameterisation**: `wrangler d1 execute` accepts no bound parameters — see Complexity Tracking (justified, equivalent control) | PASS (justified) |
| VII. Test-First | Unit + integration tests precede implementation in tasks.md; restore test automated (FR-732) | PASS |
| VIII. Accessible UX | CLI only; plain-text tables plus `--json`; no colour-only signalling (status words printed) | PASS |
| Eng. constraints | TypeScript strict; forward-only migrations untouched (no schema changes in this feature); structured logs without secrets | PASS |
| Workflow | No production deploy by project development (C-21); tests use local D1 | PASS |

Post-design re-check (after data-model/contracts): PASS — no new tables; `audit_log` columns defined in data-model.md match the owning migration `migrations/0001_initial.sql` (created by 004).

## Project Structure

### Documentation (this feature)

```text
specs/007-organiser-operations-and-data-recovery/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── admin-cli.md
│   └── backup-restore-cli.md
├── checklists/
│   ├── requirements.md
│   └── operations.md
├── analysis.md
└── tasks.md
```

### Source Code (repository root)

```text
scripts/
├── admin.ts                     # entry: parseArgs → dispatch to scripts/lib/admin/*
├── backup.ts                    # entry: npm run backup
├── restore.ts                   # entry: npm run restore
└── lib/
    ├── d1.ts                    # wrangler d1 execute/export/time-travel wrapper, JSON result parsing, keyset paging
    ├── sql-chunk.ts             # chunkStatements() (< 90 KB) + validated identifiers; encoders come from sql.ts (008)
    ├── target.ts                # resolve --env → {configPath, databaseName, local persist dir, banner}
    ├── confirm.ts               # typed confirmation (TTY prompt or --confirm value)
    ├── output.ts                # table/JSON rendering, exit codes (EXIT.OK=0 … EXIT.D1=4)
    ├── audit.ts                 # auditStatement(event, playerId, details) → audit_log row (actor 'organiser', operator label)
    ├── inline-statements.ts     # {sql, params}[] (004 builders) → literal SQL via sql.ts; placeholder-count check
    ├── backup-format.ts         # manifest build/parse, sha256, .wmbak encrypt/decrypt (AES-256-GCM, scrypt)
    ├── dump-stats.ts            # per-table INSERT counts from a d1 export SQL file
    ├── restore-plan.ts          # target classification (empty/schema-only/has-data) + confirmation plan
    └── admin/
        ├── status.ts
        ├── players.ts           # list/suspend/unsuspend/delete
        ├── aliases.ts
        ├── registration.ts      # allowlist, registration mode, leaderboard visibility
        ├── recovery.ts          # recovery issue, sessions revoke
        ├── games.ts             # list/inspect/prepare/regenerate/finalise
        ├── rebuild.ts           # rebuild + replay-verify (local engine)
        ├── dispute.ts
        ├── settings.ts
        ├── retention.ts
        ├── retention-plan.ts    # wraps 004 retentionStatements, dry-run counts, QSO category filter
        └── audit-list.ts
apps/worker/src/auth/           # (004) accessKey.ts, verifier.ts, adminStatements.ts, settings.ts — consumed here
apps/worker/src/privacy/retention.ts  # (004) retentionStatements(now, retention) — consumed here
packages/game-engine/src/        # (001/002) replayGame, computePlayerResult, rankPlayers, scorePlayer, generateFleet, checkFleetFeasible, canRegenerateFleet, fleetCommitment, verifyFleetCommitment
docs/
├── OPERATIONS.md
├── BACKUP_RESTORE.md
└── SECURITY.md
tests/
├── unit/scripts/ops/            # *.test.ts (Node)
├── integration/ops/helpers.ts   # temp persist dir, migrate, seed, runCli
├── integration/ops/             # real CLI against local D1 (tmp persist dir)
└── fixtures/ops/                # seed.sql, fixture-keys.ts, generate-large.ts (synthetic only)
```

**Structure Decision**: Scripts live under `scripts/` per ARCHITECTURE §2; command implementations
are split per domain under `scripts/lib/admin/` so each user story is independently implementable.
Shared helpers created by 008-cloudflare-bootstrap-and-github-cicd (`scripts/lib/wrangler.ts`
subprocess runner, `scripts/lib/installation.ts` manifest reader, `scripts/lib/sql.ts` literal encoders, `scripts/lib/prompt.ts` TTY prompts, `scripts/lib/local-env.ts`) are reused,
not duplicated. Statement builders and the retention policy are owned by 004 and reused through
`scripts/lib/inline-statements.ts`, so the CLI and the Worker execute identical SQL.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Constitution VI "all SQL MUST be parameterised" — CLI statements are sent as SQL text via `wrangler d1 execute`, which has no bound-parameter option | ARCHITECTURE mandates organiser access via Wrangler (no admin endpoint, no extra token) | Using the D1 HTTP query API with `params` needs an API token with D1 Edit stored on the workstation (extra secret, weaker than Wrangler OAuth); an admin endpoint contradicts ADR-0004. **Equivalent control:** statements are authored parameterised (004's builders return `{sql, params}`); every value is validated against a strict schema (FR-707) and bound into the text only by `scripts/lib/inline-statements.ts`, which uses the single audited encoder `sqlString()`/`sqlJson()` (single quotes doubled, NUL rejected) and checks placeholder counts, so statement structure is fixed text and values never splice into SQL syntax; fuzz tests cover the encoder (008 T010) and chunking/validators (007 T004). |
