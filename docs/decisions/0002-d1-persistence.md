# ADR-0002: D1 as the only persistence service

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [004](../../specs/004-player-identity-credentials-and-sessions/spec.md), [003](../../specs/003-adif-parsing-and-chronological-imports/spec.md), [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
We need relational data (players, credentials, sessions, QSOs, games, results) with unique
constraints, transactions, backups and migrations, on the Free plan, owned by each club.

## Decision
Use one Cloudflare D1 database per installation, named `<installationId>-db`. All schema changes
are forward-only numbered migrations in `migrations/`, applied with `wrangler d1 migrations apply`.
Atomicity uses `db.batch()`, which runs as one SQL transaction and counts as a single query
towards the 50-queries-per-invocation limit. Bulk inserts pass one JSON parameter to `json_each`
to stay under the limit of 100 bound parameters per statement.

## Alternatives
- **KV**: no constraints or transactions; eventual consistency breaks atomic callsign claims.
- **Durable Objects (SQLite)**: strong consistency, but adds a second product, class migrations
  and complexity.
- **External Postgres (Neon, Supabase)**: external accounts, secrets and a vendor dependency.

## Consequences
- The Free plan allows 500 MB per database, 5 M rows read and 100,000 rows written per day,
  budgeted in `docs/FREE_TIER_BUDGET.md`. Exceeding the limits makes D1 return errors (Free
  accounts are not billed); the API maps them to `QUOTA_EXCEEDED`.
- Backups via `wrangler d1 export`, plus 7-day Time Travel.
- Queries must be index-friendly; integration tests run against local D1 (Miniflare / workerd).
