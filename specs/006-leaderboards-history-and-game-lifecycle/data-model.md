# Data Model: Games, Results, Leaderboards and Lifecycle

**Feature**: 006-leaderboards-history-and-game-lifecycle | **Date**: 2026-11-27
**Physical schema**: tables `games`, `machines`, `game_results`, `players`, `settings`, `audit_log` are defined in [004 data-model.md](../004-player-identity-credentials-and-sessions/data-model.md) and `migrations/0001_initial.sql`. This document defines the lifecycle semantics, derived entities and invariants this feature implements in `apps/worker/src/lifecycle/*`.

## Game

| Attribute | Source column | Rules |
|---|---|---|
| id | `games.id` | `YYYY-MM` (UTC month) |
| startsAt | `starts_at` | first day 00:00:00Z |
| endsAt | `ends_at` | first day of next month 00:00:00Z (exclusive) |
| submissionClosesAt | `submission_closes_at` | `endsAt + rules.submissionGraceDays` days (grace 0 ⇒ = endsAt) |
| rules | `rules_json` | immutable snapshot (ARCHITECTURE §3.3) validated by engine `validateRules()` |
| rulesHash | `rules_hash` | `sha256:` of canonical JSON of `rules` |
| fleetSeed 🔒 | `fleet_seed` | 128-bit hex; secret until reveal |
| fleetCommitment | `fleet_commitment` | `sha256(seed + canonicalLayout)` (002) |
| createdBy | `created_by` | `cron` \| `access` \| `organiser` |
| finalisedAt | `finalised_at` | set exactly once |
| fleetRevealed | `fleet_revealed` | set with finalisation = `rules.revealFleetOnCompletion` |

### State machine (effective state, derived at read time)

```text
                now ≥ startsAt               now ≥ endsAt                 finalise (now ≥ submissionClosesAt)
 (absent) ──create──▶ scheduled ────────────▶ active ────────────▶ closed ─────────────────────────────────▶ completed
     │                                          ▲                                                           (terminal)
     └──────────── create (current month) ──────┘
```

| State | Condition | Imports for this game | Leaderboard | Fleet | Regeneration (007) |
|---|---|---|---|---|---|
| scheduled | now < startsAt | refused `GAME_NOT_OPEN` | `404` | hidden | allowed if no QSOs |
| active | startsAt ≤ now < endsAt | accepted | provisional | hidden | refused |
| closed | now ≥ endsAt ∧ finalisedAt = NULL | accepted while now < submissionClosesAt; else refused | provisional | hidden | refused |
| completed | finalisedAt ≠ NULL | refused `GAME_NOT_OPEN` | final (frozen) | revealed iff fleetRevealed | refused |

Transition **create** (`ensureGame`): idempotent; triggers = cron (daily; plus next month on a month's last day), access (`/games/current`, `POST /imports`), organiser (`game prepare`).
Transition **finalise** (`finaliseIfDue`): guard `now ≥ submissionClosesAt ∧ finalisedAt IS NULL`; effects: `game_results.final_rank` for ranked rows, `finalised_at = now`, `fleet_revealed`; audit `game.finalised`. Idempotent: second call is a no-op.

Invariants:
- G1: at most one `games` row per month (PK) and machines only for the stored seed (conditional insert).
- G2: `rules_json`, `rules_hash`, `engine_version`, `region_id`, `mask_id`, `starts_at`, `ends_at`, `submission_closes_at` never change after insert; `fleet_seed`/`fleet_commitment`/machines change only by regeneration while scheduled with no QSOs.
- G3: `fleet_revealed = 1 ⇒ finalised_at IS NOT NULL` (CHECK).
- G4: no `qsos`/`game_results` row of a game is inserted or updated after `finalised_at` is set, and no `game_results` row of a completed game is ever deleted. The only permitted change is 004 deletion processing (and organiser QSO retention purge, 007), which deletes the affected player's `qsos` rows in all games while leaving completed games' `game_results` rows intact; replay (SC-603) therefore covers non-deleted players.

## Machine 🔒

`machines(game_id, ordinal, type, name, length, cells_json)` — `ordinal` follows `rules.fleet[]` order; `cells_json` row-major indices. Public projection before reveal: `{ordinal, type, name, length}` only (`fleet[]` in `/me/games/:id`). After reveal: full cells + labels.

## Player result (projection)

`game_results` row per (game, player) — produced by the engine via 003's import recomputation or `/me/games/:id/rebuild`.

| Leaderboard field | Column |
|---|---|
| points | `score` |
| shots | `unique_shots` |
| hits | `hits` |
| destroyed | `machines_destroyed` |
| qsoCount | `consumed` |
| achievements | `achievements_json` |
| tie-break 4 (asc) | `qsos_to_final_score` (NULL treated as equal among zero-score players) |
| tie-break 5 (asc) | `last_scoring_at` (NULL treated as equal among zero-score players) |
| finalRank | `final_rank` |

## Leaderboard entry (derived)

```ts
interface LeaderboardEntry {      // packages/shared/src/api.ts
  rank: number; callsign: string | null; displayName: string | null; deleted: boolean;
  points: number; shots: number; hits: number; destroyed: number; qsoCount: number;
  achievements: AchievementId[];
}
```

Inclusion rules:

| Game state | Included rows | Rank source |
|---|---|---|
| active / closed | `players.status = 'active'` ∧ `eligible_total > 0` | `rankResults()` at read time |
| completed | `final_rank IS NOT NULL` (any current player status) | `final_rank` |

Ranking (`rankResults`, engine 001): sort by `score` ↓, `machines_destroyed` ↓, `hits` ↓, `qsos_to_final_score` ↑, `last_scoring_at` ↑; equal keys ⇒ equal rank; next rank = 1 + number of rows ranked above (competition ranking). Display order within a rank: `callsign` ascending, deleted rows last by player id.

Display: `players.status = 'deleted'` ⇒ `callsign = null`, `displayName = null`, `deleted = true` ("Deleted player" in UI).

## History item (derived)

```ts
interface HistoryItem { id: string; state: GameState; startsAt: string; endsAt: string;
  submissionClosesAt: string; finalisedAt: string | null; final: boolean; playerCount: number;
  winners: { callsign: string | null; deleted: boolean; points: number }[] | null; fleetRevealed: boolean }
```
`playerCount` = number of included leaderboard rows; `winners` = rows with rank 1 (`null` when hidden by members visibility, `[]` if none).

## Fleet reveal (derived)

```ts
interface FleetReveal { gameId: string; seed: string; rulesHash: string; maskId: string;
  canonicalLayout: string; fleetCommitment: string;
  machines: { ordinal: number; type: string; name: string; length: number; cells: number[]; labels: string[] }[] }
```
Available iff state = completed ∧ `fleet_revealed = 1`. Verification: `sha256(seed + canonicalLayout) === fleetCommitment` ∧ `canonicalLayout(placeFleet(seed, rules, mask)) === canonicalLayout`.

## Player game state (derived, owner-only)

Shape in [contracts/api-v1.md §7.5](contracts/api-v1.md#75-get-megamesid). Built from the caller's `game_results` row (`shots_json`, `destroyed_json`), `qsos` (worked callsign per shot), `machines` (cells for destroyed ordinals only) and rank per the table above.

## Settings used

| Key | Use |
|---|---|
| `default_rules`, `active_region`, `active_mask` | snapshot at creation only |
| `leaderboard_visibility` | per-request visibility (isolate cache ≤ 60 s) |
| `club_name`, `registration_mode`, `retention`, `privacy_contact` | `/config` |
