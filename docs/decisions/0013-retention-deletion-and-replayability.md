# ADR-0013: Retention, player deletion and the replayability guarantee

- **Status:** Accepted
- **Date:** 2026-11-27
- **Features:** [004](../../specs/004-player-identity-credentials-and-sessions/spec.md), [006](../../specs/006-leaderboards-history-and-game-lifecycle/spec.md), [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
Constitution v1.0.0 Principle IV said completed games remain reproducible by replay. The master
spec (§8) also requires a configurable retention policy and support for deletion requests. The
Spec Kit analysis of feature 007 flagged the conflict as CRITICAL: once raw QSOs are deleted,
replay is impossible.

## Decision
- Final standings (`game_results` rows with `final_rank` and `display_callsign`, plus the game's
  rules snapshot, fleet and seed) are retained **permanently** and are the authoritative record of
  a completed game.
- Raw QSOs of completed games are kept for `retention.qsoMonths` (default 24, configurable 1–240)
  after the game ends. While retained, the game is replayable and `npm run admin -- game verify`
  must match exactly.
- After retention expiry (daily cron or `npm run admin -- retention apply`), or after a processed
  deletion request, the affected game or player is reported as "not replayable" rather than as a
  mismatch. Deleted players appear as "Deleted player" in final standings.
- Constitution amended to v1.0.1 (PATCH clarification).

## Alternatives
- **Never purge QSOs**: violates the retention and deletion requirements and grows storage
  without bound.
- **Purge standings too**: destroys club history, which is a core feature.

## Consequences
- Disputes must be raised within the retention period. This is documented in RULES.md and
  OPERATIONS.md.
- Backups taken before purge retain the raw data; clubs decide how long to keep backups.
