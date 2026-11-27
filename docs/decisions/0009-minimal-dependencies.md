# ADR-0009: Minimal dependencies — hand-written router and validators

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** all

## Context
Volunteer club members must be able to maintain the project for years. Each dependency adds
upgrade churn, supply-chain risk and bundle size.

## Decision
Runtime dependencies are limited to React and React DOM (frontend). The Worker uses a small
hand-written router, and hand-written validators in `packages/shared` are shared by the browser,
the Worker and the scripts. Dev tooling: TypeScript, Vite, Vitest, Wrangler,
@cloudflare/vitest-pool-workers, Playwright, ESLint, Prettier, tsx.

## Alternatives
- **Hono**: good, but our route table is small; one fewer dependency to track.
- **Zod / Valibot**: convenient, but there are few validators and the shared types are
  hand-maintained anyway.

## Consequences
- Validation code is explicit and unit-tested.
- Adding a dependency requires a justification in the feature plan.
