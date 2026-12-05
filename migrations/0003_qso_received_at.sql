-- When the server first received each contact from the player (Unix seconds), for months with an
-- upload deadline (rules.uploadWithinHours, ADR-0022). NULL means the deadline does not apply: the
-- contact was loaded by an organiser on the member's behalf (`game load`), which is exempt.
-- Re-uploads and corrections keep the original value (the import upsert never changes it).
ALTER TABLE qsos ADD COLUMN received_at INTEGER;

-- Existing contacts: the time they were first stored, except organiser loads (exempt).
UPDATE qsos SET received_at = created_at
 WHERE first_import_id NOT IN (SELECT id FROM imports WHERE client_token LIKE 'organiser-%');
