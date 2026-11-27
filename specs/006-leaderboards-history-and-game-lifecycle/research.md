# Research: Leaderboards, History and Game Lifecycle

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-11-27

Primary ADR: [`docs/decisions/0012-game-lifecycle-and-grace-period.md`](../../docs/decisions/0012-game-lifecycle-and-grace-period.md). Related: [`0005-deterministic-game-replay`](../../docs/decisions/0005-deterministic-game-replay.md), [`0006-game-rule-versioning`](../../docs/decisions/0006-game-rule-versioning.md), [`0002-d1-persistence`](../../docs/decisions/0002-d1-persistence.md), [`0007-eligibility-mask`](../../docs/decisions/0007-eligibility-mask.md), [`0011-import-batch-protocol`](../../docs/decisions/0011-import-batch-protocol.md), [`0009-minimal-dependencies`](../../docs/decisions/0009-minimal-dependencies.md).

## R1 — Calendar arithmetic

- **Decision**: `apps/worker/src/lifecycle/calendar.ts`: `gameIdFor(instant)` = UTC `YYYY-MM`; `bounds(id)` → `starts_at = Date.UTC(y, m-1, 1)`, `ends_at = Date.UTC(y, m, 1)` (JS rolls December into next January), `submission_closes_at = ends_at + graceDays·86 400 000`. All formatted `YYYY-MM-DDTHH:MM:SSZ` (004 research R9). Clock injected for tests.
- **Rationale**: `Date.UTC` handles leap years and year rollover; no timezone library needed.
- **Alternatives**: Temporal API (not yet in all runtimes); date libraries (dependency).

## R2 — Idempotent, race-safe creation

- **Decision**: `ensureGame(db, id, now, createdBy)`:
  1. `SELECT … FROM games WHERE id = ?` → return if present.
  2. Read settings `default_rules`, `active_region`, `active_mask` (one `IN` query); build and `validateRules()` the snapshot; `rules_hash = sha256(canonicalJson)`.
  3. Seed = 16 random bytes (hex). Compute layout with the engine `placeFleet(seed, rules, mask)` (001/002) and `fleetCommitment` (002 canonical layout).
  4. One `db.batch`:
     - `INSERT OR IGNORE INTO games (…, fleet_seed, fleet_commitment, created_by) VALUES (…)`
     - `INSERT INTO machines (game_id, ordinal, type, name, length, cells_json) SELECT ?1, json_extract(value,'$.ordinal'), … FROM json_each(?2) WHERE (SELECT fleet_seed FROM games WHERE id = ?1) = ?3`
     - `INSERT INTO audit_log (at, actor, event, details_json) SELECT ?4, 'system', 'game.created', json_object('gameId', ?1, 'createdBy', ?5) WHERE (SELECT fleet_seed FROM games WHERE id = ?1) = ?3`
  5. Re-read the game.
  Only the creator whose seed was stored inserts machines and audits (ARCHITECTURE §4). Callers: `GET /games/current`, `POST /imports` (003), `scheduled.ts`, and 007's `npm run admin -- game prepare` (which uses the same statements via `wrangler d1 execute`).
- **Rationale**: Deterministic primary key + `INSERT OR IGNORE` gives a single winner; conditioning dependent inserts on the stored seed prevents orphan or mixed fleets. D1 batches are transactions; writes are serialised by the single primary.
- **Alternatives**: Locks/Durable Objects (forbidden, Principle I); cron-only creation (gap if the trigger is late); creating the fleet lazily on first shot (complex and leak-prone).
- **Cost**: hot path = 1 read (cached in isolate memory for 60 s per id); creation ≈ 3 round trips and < 2 ms CPU for a 14-cell fleet on 100 cells.

## R3 — Effective state, not stored state

- **Decision**: State is derived from `now`, `starts_at`, `ends_at`, `finalised_at` (data-model.md). The only stored transition is finalisation.
- **Rationale**: No dependency on a cron firing at the exact boundary; state is always correct at read time.
- **Alternatives**: Stored `state` column updated by cron (stale if cron is missed; extra writes).

## R4 — Finalisation

- **Decision**: `finaliseIfDue(db, game, now)` when `now ≥ submission_closes_at AND finalised_at IS NULL`:
  1. Read eligible rows: `SELECT gr.* FROM game_results gr JOIN players p ON p.id = gr.player_id WHERE gr.game_id = ? AND p.status = 'active' AND gr.eligible_total > 0`.
  2. `rankResults()` (engine, 001) → `[{playerId, rank}]` (competition ranking, keys per spec FR-612).
  3. One `db.batch`:
     - `UPDATE game_results SET final_rank = (SELECT json_extract(value,'$.rank') FROM json_each(?2) WHERE json_extract(value,'$.playerId') = game_results.player_id) WHERE game_id = ?1 AND EXISTS (SELECT 1 FROM games WHERE id = ?1 AND finalised_at IS NULL)`
     - `UPDATE games SET finalised_at = ?3, fleet_revealed = ?4 WHERE id = ?1 AND finalised_at IS NULL AND submission_closes_at <= ?3`
     - conditional `audit_log` insert `game.finalised` (`WHERE (SELECT finalised_at FROM games WHERE id = ?1) = ?3`).
  `fleet_revealed = rules.revealFleetOnCompletion ? 1 : 0`. Rows not in the JSON keep `final_rank = NULL` (excluded: suspended/deleted/zero-QSO).
- **Race with imports**: 003's import batch guards every QSO and `game_results` write with `EXISTS (SELECT 1 FROM games WHERE id = ? AND finalised_at IS NULL AND submission_closes_at > :now)`. Because both are single transactions on a serialised primary, either the import commits first (finalisation sees its results) or finalisation commits first (the import is refused `GAME_NOT_OPEN`). No result row of a finalised game is ever modified.
- **Triggers**: `scheduled.ts` daily for all due games; lazily from `GET /games/current` (previous month), `/games/history`, `/games/:id`, `/games/:id/leaderboard`, `/games/:id/fleet`, `/me/games/:id`. Lazy trigger cost is one extra batch, once per game.
- **Rationale**: Results are recomputed on every import, so finalisation needs no replay (ARCHITECTURE §4); a single JSON parameter respects the 100-parameter limit for 250+ players.
- **Alternatives**: Replaying every player at finalisation (exceeds CPU budget at scale); finalising only via organiser (forgettable).

## R5 — Leaderboard computation and visibility

- **Decision**: Non-completed games: read the eligible rows (R4 step 1) joined with `players.callsign`, ordered by `game_results_leaderboard_idx`, then assign ranks with `rankResults()`; rows sharing a rank are ordered by callsign. Completed games: `WHERE final_rank IS NOT NULL ORDER BY final_rank, p.callsign`, with `players.status = 'deleted'` rendered as `callsign: null, deleted: true`. Default `limit` 500 (max 500), `offset` 0. Visibility: setting `leaderboard_visibility` read per request (cached 60 s in isolate); `members` ⇒ principal required (`401 UNAUTHENTICATED`, `details.requirement:"members_only"`).
- **Rationale**: ≤ 250 rows per read is within D1 budgets (5 M rows/day ⇒ 20,000 full reads/day). Ranking reuses the engine so ordering is identical to finalisation.
- **Alternatives**: Materialised rank column updated per import (write amplification: every import re-ranks everyone).

## R6 — Caching

- **Decision**: Browser `Cache-Control` only (Workers Cache API is unavailable on `workers.dev`):

  | Resource | Directive |
  |---|---|
  | `/games/:id/rules`, `/games/:id/fleet` (revealed) | `public, max-age=86400, immutable` + `ETag: "<rules_hash or commitment>"` |
  | `/games/:id/leaderboard` completed + public | `public, max-age=3600` |
  | `/games/:id/leaderboard` non-completed + public | `public, max-age=30` |
  | any leaderboard/history when visibility = members | `private, no-store` |
  | `/config`, `/games/current`, `/games/:id`, `/games/history` (public) | `public, max-age=60` |
  | `/version` | `public, max-age=300` |
  | `/health`, `/auth/*`, `/me/*`, `/imports*` | `no-store` |
  | errors | `no-store` |

  When visibility = `members`, `/games/history` also uses `private, no-store` (winners are personalised by sign-in state). All public variable responses include `Vary: Cookie`.
- **Rationale**: Satisfies "cache public configuration and avoid leaderboard polling storms" with zero infrastructure; members-only data never enters shared caches.

## R7 — Fleet reveal and verification

- **Decision**: `GET /games/:id/fleet` returns `seed`, `canonicalLayout` (string format owned by 002), `fleetCommitment`, `rulesHash`, `maskId` and machines with cells (indices and labels) only when `fleet_revealed = 1`; otherwise `404 NOT_FOUND` (same body as a missing game, so existence/reveal state is not probed beyond public game data). Verification: `sha256(seed + canonicalLayout) == fleetCommitment` and `canonicalLayout(placeFleet(seed, rules, mask)) == canonicalLayout`.
- **Rationale**: C-18; anyone can verify with public inputs.

## R8 — Hidden-information guarantee

- **Decision**: Repository functions return DTO-specific column lists; `fleet_seed` and `machines.cells_json` are selected only in `lifecycle/reveal.ts` (guarded by `fleet_revealed = 1`), in creation/rebuild internals, and never serialised elsewhere. `/me/games/:id` includes cells only for machines the player destroyed. A contract test (`tests/integration/games/hidden-info.test.ts`) crawls every route with fixtures and asserts no response contains the seed or any unhit machine cell.
- **Rationale**: Constitution V requires automated proof.

## R9 — Error code list and status mapping

- **Decision**: 19 stable codes (see [contracts/api-v1.md §3](contracts/api-v1.md#3-error-codes)); `packages/shared/src/errors.ts` is the single source; status per code is fixed. Unsupported methods/paths → `404 NOT_FOUND`; content-type/origin violations → `403 CSRF_REJECTED`; D1 "limit exceeded" errors → `503 QUOTA_EXCEEDED`; anything else → `500 INTERNAL_ERROR` with `requestId` only.
- **Alternatives**: RFC 9457 problem+json (more fields than needed; the envelope in ARCHITECTURE §8 is already fixed).

## R10 — Scheduled trigger

- **Decision**: `triggers.crons = ["5 0 * * *"]` in `wrangler.jsonc.example` (00:05 UTC daily). `scheduled.ts`: `ensureGame(current, 'cron')`; if today is the month's last day, `ensureGame(next, 'cron')`; `finaliseIfDue` for every unfinalised game with `submission_closes_at ≤ now`; then 004's `purgeExpired`. Each step is independent and wrapped so one failure does not skip the others; failures are logged with code only.
- **Rationale**: One daily invocation is enough because access-time triggers guarantee correctness; 00:05 avoids boundary clock skew.

## R11 — Player state, QSO listing and rebuild

- **Decision**: `/me/games/:id` reads the player's `game_results` row (shots/destroyed JSON), joins `qsos` for shot `workedCallsign`, the game's machines for destroyed machine cells, and computes the provisional rank via R5 for non-completed games (`final_rank` otherwise). `/me/qsos?game=` replays the engine over that player's QSOs for the game (≤ a few thousand rows) to annotate outcomes. `POST /me/games/:id/rebuild` replays and upserts the row (guarded as in R4), rate-limited `rebuild` 10/h (004 rate-limit helper), refused for completed games.
- **Rationale**: Reuses the same engine path as imports (003), keeping results byte-identical (Principle III).

## R12 — Version endpoint data

- **Decision**: Build-time constants `WM_VERSION`, `WM_COMMIT`, `WM_BUILT_AT` injected by Wrangler `define` (configured by 008); `engineVersion` from `packages/game-engine`.
