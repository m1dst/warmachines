# ADR-0012: UTC monthly lifecycle with submission grace period

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [006-leaderboards-history-and-game-lifecycle](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md)

## Context
Competitions are calendar months in UTC. Members often upload their logs a few days after the
month ends. Game creation must be idempotent and finalisation must fit the CPU limit.

## Decision
Game id = `YYYY-MM`; window `[first day 00:00Z, next month 00:00Z)`. Imports for that month are
accepted until `ends_at + submissionGraceDays` (default 3 days, snapshotted in the rules). States:
scheduled → active → closed (grace) → completed. Creation is triggered by a daily cron
(`5 0 * * *`), on first access, or by the organiser. It is race-safe: `INSERT OR IGNORE` plus
seed-guarded machine inserts in one transaction. Finalisation ranks the existing projection
without replay, stamps `finalised_at`, and reveals the fleet if configured.

## Alternatives
- **No grace period**: penalises members who upload after the month ends.
- **Manual-only creation**: burden on the organiser; months could be missed.

## Consequences
- The previous month's leaderboard can still change during the grace window and is labelled
  "provisional" until finalised.
- Uses one of the five free cron triggers.
