-- Organisers on the website (spec 020).
--
-- organisers: players who hold the organiser role. It is in force only while the player is active.
-- granted_by is the audit actor: 'organiser' (the command line) or 'organiser:<player id>', never a
-- callsign, so a deleted organiser's callsign does not stay behind.
--
-- The three partial indexes let the organiser pages read organiser actions and recent claims
-- without scanning every upload's audit entry. SQLite uses a partial index only when a query
-- repeats its WHERE text literally, not as a bound value.
--
-- Cost: one table and three small indexes; an upload's audit entry is in none of them.
--
-- Rollback: nothing to undo. Older code never reads the table or the indexes, and going back a
-- version simply closes the organiser area. A later migration may DROP them.
CREATE TABLE organisers (
  player_id  INTEGER PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  granted_at INTEGER NOT NULL,
  granted_by TEXT    NOT NULL
);
CREATE INDEX idx_audit_organiser ON audit_log (at) WHERE substr(actor, 1, 9) = 'organiser';
CREATE INDEX idx_audit_organiser_subject ON audit_log (subject, at) WHERE substr(actor, 1, 9) = 'organiser';
CREATE INDEX idx_audit_claimed ON audit_log (at) WHERE action = 'player.claimed';
