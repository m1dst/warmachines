# ADR-0023: End-of-month summary built at finalisation

- **Status:** Accepted
- **Date:** 2026-12-07
- **Features:** [014](../../specs/014-end-of-game-moments/spec.md)

## Context
Spec 014 adds a "Month in numbers" panel to a finalised month: squares nobody played, the
most-shot square, the first hit, the machine that survived longest and, in shared and team months,
who destroyed the fleet. These need every player's shots. The obvious way, replaying every player's
stored contacts with the engine, has three problems:

- **CPU.** An individual month can have up to 250 players with 250 counting contacts each.
  Replaying all of them in one request risks the Free plan's 10 ms CPU limit (Principle I).
- **Retention.** The daily cron deletes the raw contacts of finalised months older than the
  retention period (ADR-0013), so a summary built late would be wrong.
- **Timing.** A summary built on first request would depend on when it was asked for, for example
  on players who deleted their accounts in between (Principle IV).

## Decision
- **Shot records while the month is open.** Every result upsert (the Worker's
  `upsertResultStatement` and the admin tool's copy used by `game load` and `game rebuild`) also
  stores a compact record of the player's shots in `game_results.shots_json` (migration 0004):
  cell, hit flag and contact time for each shot, and the machines destroyed with their times. It
  holds no worked callsign and is never sent to a client.
- **Summary at finalisation.** The finalise batch (`maybeFinalise` in the Worker, run by requests
  and the daily cron, and the admin `game finalise`) adds up the ranked players' shot records with
  the pure engine function `summariseMonth` and inserts one `game_summaries` row
  (`INSERT OR IGNORE`). No contact is replayed.
- **Shot records are then cleared.** The same batch sets `shots_json` to NULL for the month, so a
  finalised month keeps no per-contact data and account deletion and retention work as before
  (Principle VI, ADR-0013).
- **Player ids, not callsigns.** The stored summary names players by id. `GET /games/:id/summary`
  resolves them on each request with the standings' rule (`display_callsign`, or "Deleted player"),
  so a later account deletion leaves no callsign behind.
- **Hidden information.** With the fleet unrevealed, the summary names no square (Principle V).
- **Older months.** Months finalised before this change get a summary on first request holding only
  the player count and club average.
- **Upgrade.** After deploying, organisers run `game rebuild` for each month not yet finalised so
  rows saved before the release get shot records.

## Alternatives considered
- Replay all players on first request: CPU risk, wrong after retention, depends on timing.
- Compute in the browser: would need every player's shots, revealing other players' contacts.
- Compute only in the admin CLI: finalisation is usually automatic, so summaries would be missing.

## Consequences
- Finalisation does a little more work: reading up to 250 small rows and one insert. It is
  benchmarked at 25, 50, 100 and 250 players and recorded in the Free-tier budget.
- `game_results` remains a rebuildable projection; `shots_json` is part of it while a month is open.
- Summaries are part of backups and restores (`game_summaries` is a counted table).
