# ADR-0001: One Worker with Static Assets instead of Cloudflare Pages

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [008-cloudflare-bootstrap-and-github-cicd](../../specs/008-cloudflare-bootstrap-and-github-cicd/spec.md), [005-game-board-and-member-experience](../../specs/005-game-board-and-member-experience/spec.md)

## Context
The SPA and the JSON API must be served from one origin on the Free plan, deployed by Wrangler
from CI, with minimal setup for other clubs. Cloudflare recommends Workers Static Assets for new
full-stack projects; Pages Functions are a separate product with their own config model.

## Decision
Deploy a single Worker with `assets.directory = apps/web/dist`, `run_worker_first: ["/api/*"]`
and `not_found_handling: "single-page-application"`. Security headers for assets come from a
`_headers` file; API responses set headers in Worker code.

## Alternatives
- **Pages + Pages Functions**: two config models, a different project API, preview semantics
  clubs do not need.
- **Worker serving assets from code (KV / Workers Sites)**: deprecated pattern; every asset
  request would consume Worker requests and CPU.
- **Separate static host + API Worker**: cross-origin cookies/CORS and two deployments.

## Consequences
- Asset requests are free and unlimited and never invoke the Worker; only `/api/*` counts towards
  the 100,000 requests/day limit (verified 2026-11-27).
- `_headers` applies only to assets, so the Worker sets the same security headers on API
  responses (`apps/worker/src/http/headers.ts`).
- `workers.dev` works without a domain; custom domains are optional.
