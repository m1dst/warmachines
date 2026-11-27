# Quickstart: Validate Leaderboards, History and Game Lifecycle

**Feature**: [spec.md](spec.md) | Contract: [contracts/api-v1.md](contracts/api-v1.md) | Model: [data-model.md](data-model.md)

## Prerequisites

- `npm ci`; `.dev.vars` with `IP_HASH_SALT`; local D1 migrated (`npm run dev` applies migrations).
- Settings seeded (`default_rules`, `active_region`, `active_mask`) by `npm run setup -- --local --yes` (008) or `npx tsx tests/e2e/fixtures/seed.ts --local`.

## Automated validation

```bash
npm test -- apps/worker/src/lifecycle            # calendar, state, snapshot, ranking adapters
npm test -- tests/integration/games tests/integration/contract   # Workers + D1: lifecycle, races, leaderboard, reveal, contract
```
Expected: all pass, including `creation-race.test.ts` (100 concurrent → 1 game), `hidden-info.test.ts` (0 leaks) and `contract/routes.test.ts` (every route in api-v1.md §5).

## Manual scenarios (`npm run dev`, http://localhost:8787)

| # | Action | Expected |
|---|---|---|
| 1 | `curl -s localhost:8787/api/v1/games/current` on empty DB | `200`; `id` = current UTC month; `state:"active"`; `fleetCommitment` present; no `seed`/`cells` anywhere |
| 2 | `npx wrangler d1 execute DB --local --command "SELECT id, created_by, finalised_at FROM games"` | one row, `created_by='access'` |
| 3 | Trigger cron: `curl "localhost:8787/__scheduled?cron=5+0+*+*+*"` (wrangler dev `--test-scheduled`) | no duplicate game; logs `lifecycle.cron` with steps ok |
| 4 | `curl -sI localhost:8787/api/v1/games/<id>/rules` | `Cache-Control: public, max-age=86400, immutable`, `ETag` = rules hash |
| 5 | Seed results with a tie (`seed.ts --scenario tie`) → `GET /games/<id>/leaderboard` | ranks `1,1,3`; zero-QSO player absent |
| 6 | `npm run admin -- settings set leaderboard_visibility members --local` (007) → same request without cookie | `401 UNAUTHENTICATED` `details.requirement:"members_only"`, `Cache-Control: private, no-store` |
| 7 | Seed a previous-month game past its deadline (`seed.ts --scenario due`) → `GET /games/history` | that game now `completed`, `finalisedAt` set, winners listed |
| 8 | `GET /games/<completed-id>/fleet` | seed, canonicalLayout, machines; `node -e` SHA-256(seed+canonicalLayout) equals `fleetCommitment` |
| 9 | `GET /games/<current-id>/fleet` | `404 NOT_FOUND` |
| 10 | `POST /me/games/<completed-id>/rebuild` (signed in) | `409 GAME_COMPLETED` |
| 11 | `POST /imports` with `gameIds:["<completed-id>"]` | `409 GAME_NOT_OPEN` with `submissionClosesAt` |
| 12 | `GET /games/2026-13` / `GET /games/2031-05` | `400 VALIDATION_FAILED` / `404 NOT_FOUND`; no game row created |
| 13 | Change `default_rules` qsoAllowance to 150, then `GET /games/<current-id>/rules` | unchanged allowance; next month's game (prepared later) uses 150 |
