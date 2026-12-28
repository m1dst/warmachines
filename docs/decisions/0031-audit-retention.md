# ADR-0031: Audit entries deleted after 180 days, except a month's rule changes

- **Status:** Accepted
- **Date:** 2026-12-28
- **Features:** [004](../../specs/004-player-identity-credentials-and-sessions/spec.md) FR-433, [007](../../specs/007-organiser-operations-and-data-recovery/spec.md)

## Context
FR-433 requires audit entries to be deleted after 180 days, but nothing did it. Entries such as
`player.register` hold a callsign, so a deleted player's callsign stayed for good. The audit log is
also the only source of the rule changes shown publicly for each month (ADR-0014).

## Decision
- The daily cron deletes entries older than 180 days, up to 2,000 a run. `retention apply` deletes
  all of them at once, prints the number and records it.
- `game.set_modes` and `game.set_locator_rule` are never deleted. They name a month, not a player.
- The period is fixed in code (`AUDIT_RETENTION_DAYS`), and the privacy page reads the same value.

## Alternatives
- **Delete every entry.** Past months would silently lose their rule-change notice.
- **Move rule changes to their own table.** Cleaner, but a migration for a handful of rows.
- **Remove the callsign from entries when a player is deleted.** Rewrites the audit log; the limit
  of 180 days is what the spec asks for.

## Consequences
- After 180 days organisers can no longer see who did what. Backups keep older entries.
- Organisers should not name a player in the `--note` of a rule change, because it is kept.

Rollback: revert the change; entries already deleted come back only from a backup.
