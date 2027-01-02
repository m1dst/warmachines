# Data model: Organiser area (stage 1)

## Migration `0008_organisers.sql`

```sql
CREATE TABLE organisers (
  player_id  INTEGER PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  granted_at INTEGER NOT NULL,
  granted_by TEXT    NOT NULL      -- 'organiser' (command line) | 'organiser:<player id>'
);
CREATE INDEX idx_audit_organiser ON audit_log (at) WHERE substr(actor, 1, 9) = 'organiser';
CREATE INDEX idx_audit_organiser_subject ON audit_log (subject, at) WHERE substr(actor, 1, 9) = 'organiser';
CREATE INDEX idx_audit_claimed ON audit_log (at) WHERE action = 'player.claimed';
```

**Rollback**: older code ignores the table and indexes, so going back a version is safe and closes the area. A later migration may drop them; no other table depends on them.

**Backups**: included automatically. Add `organisers` to `COUNTED_TABLES` in `scripts/backup.ts`, so a restore checks its row count.

## Organiser role

| Rule | Where it is enforced |
|---|---|
| Player exists, is active, has a live access key and is not already an organiser | grant precondition (R3) |
| In force only while the player is active | every check joins `players.status = 'active'` |
| At least one active organiser remains | site removal precondition; the CLI may override |
| Goes with the account | explicit `DELETE` in the deletion batch (player rows are anonymised, never deleted, so the cascade does not fire) |

```text
ordinary player --grant--> organiser --remove / give up / delete--> ordinary player or deleted
                               |  ^
                       suspend |  | restore
                               v  |
                       role kept but not in force
```

## Account actions

All are one batch, audit entry first. "Site only" conditions are added to the precondition by the site.

| Action | Needs | Changes | Site only | Audit action |
|---|---|---|---|---|
| Suspend | active | status; all sessions revoked | not self, not an organiser | `player.suspended` |
| Restore | suspended | status | not self | `player.reinstated` |
| Sign out everywhere | not deleted; site: a live session | all sessions revoked | not self, not an organiser | `sessions.revoked` |
| Handicap | not deleted; a different value | `fog_handicap`, `fog_handicap_set_at` | not self | `player.handicap_set`, `player.handicap_removed` |
| Recovery code | active | earlier unused codes revoked; new code's verifier, 72 h; all sessions revoked | not self, not an organiser; own key | `recovery.issued` |
| Delete | not deleted | as the CLI today, plus the `organisers` row | not self, not an organiser; own key; typed callsign | `player.deleted` |
| Make organiser | see above | `organisers` row added | own key | `organiser.granted` |
| Remove organiser | is an organiser | `organisers` row removed | another active organiser remains | `organiser.removed` |

**Audit entry**: `actor` is `organiser` or `organiser:<id>`; `subject` is the callsign, or `player:<id>` for a deletion; `details_json` keeps today's fields, always with `playerId` (new for `sessions.revoked`), and the reason as `note`. From the site, `note` is required (1 to 300 characters after trimming). From the CLI it stays optional and limited to 200.

## Worked out, never stored

| Item | Rule |
|---|---|
| No access key yet | active, and no `credentials` row of any kind (the rule in `claim.ts`) |
| Deletion requested | `deletion_requested_at` set and not deleted |
| Recent claim | `player.claimed` in the last 14 days, account still active |
| Last seen | latest `sessions.last_seen_at`; sessions are removed about a week after they end, so it can be unknown ("Not recently") |
| Signed-in devices | sessions neither revoked nor expired |

## API types (`packages/shared/src/api.ts`)

`Principal` gains `organiser?: true`. New: `OrganiserAccountSummary`, `OrganiserAccountList`, `OrganiserAccount`, `OrganiserAction`, `OrganiserDashboard`, `OrganiserList`, `OrganiserChangeResponse`, `RecoveryCodeResponse`. See [contracts/api.md](contracts/api.md).

`packages/shared/src/errors.ts` gains `ORGANISER_REFUSED` (409).

**Member's export**: `player.organiser` with `grantedAt` and `grantedBy` ("command line" or "another organiser", never a callsign), only for organisers.
