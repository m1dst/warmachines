-- Replacement games (spec 015, ADR-0025).
--
-- A month's first game keeps the id YYYY-MM; a game that replaces another part-way through the month
-- is YYYY-MM plus a letter b..i (game 2 to 9). games.replaces_game_id names the game it replaced.
--
-- SQLite cannot change a CHECK in place, so games is rebuilt. D1 always enforces foreign keys, and
-- with them on, dropping a parent table that still has child rows leaves a violation that renaming
-- a new table into place does not clear (defer_foreign_keys only moves the failure to commit).
-- Renaming the old table instead rewrites the children's references to follow it. So every table
-- that references games is rebuilt too, pointing at games_new: the old child tables are dropped
-- first, then the old games (now with nothing referencing it), and renaming games_new to games
-- rewrites the new children's references back to games. Columns, keys and indexes are unchanged.
-- Rows are copied in rowid order, keeping ids (qsos.id is used by result guards).
--
-- Cost: one write per row of games, machines, qsos, game_results and game_summaries (a few thousand
-- per month of play), far inside the Free plan's daily write limit.
--
-- allow-destructive: table rebuild; every row is copied into the new tables before the old ones are dropped (verified by apps/worker/test/migration-0005.test.ts)
--
-- Rollback: forward-only. Restore the backup taken before applying it (npm run restore), or leave it
-- in place: without a replacement, games and results are exactly as before.

PRAGMA defer_foreign_keys = true;

CREATE TABLE games_new (
  id                   TEXT    PRIMARY KEY CHECK (id GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]' OR id GLOB '[0-9][0-9][0-9][0-9]-[01][0-9][b-i]'),
  starts_at            INTEGER NOT NULL,
  ends_at              INTEGER NOT NULL,
  submission_closes_at INTEGER NOT NULL,
  rules_json           TEXT    NOT NULL,                  -- immutable snapshot
  rules_hash           TEXT    NOT NULL,
  engine_version       TEXT    NOT NULL,
  fleet_seed           TEXT    NOT NULL,                  -- SECRET until reveal
  fleet_commitment     TEXT    NOT NULL,
  created_at           INTEGER NOT NULL,
  created_by           TEXT    NOT NULL,
  finalised_at         INTEGER,
  fleet_revealed       INTEGER NOT NULL DEFAULT 0 CHECK (fleet_revealed IN (0, 1)),
  replaces_game_id     TEXT    REFERENCES games_new (id)  -- the game this one replaced (spec 015)
);
INSERT INTO games_new (id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment,
                       created_at, created_by, finalised_at, fleet_revealed)
SELECT id, starts_at, ends_at, submission_closes_at, rules_json, rules_hash, engine_version, fleet_seed, fleet_commitment,
       created_at, created_by, finalised_at, fleet_revealed
  FROM games ORDER BY rowid;

CREATE TABLE machines_new (
  game_id    TEXT    NOT NULL REFERENCES games_new (id) ON DELETE CASCADE,
  ordinal    INTEGER NOT NULL,
  type       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  length     INTEGER NOT NULL,
  cells_json TEXT    NOT NULL,                            -- SECRET until reveal
  PRIMARY KEY (game_id, ordinal)
);
INSERT INTO machines_new (game_id, ordinal, type, name, length, cells_json)
SELECT game_id, ordinal, type, name, length, cells_json FROM machines ORDER BY rowid;

CREATE TABLE qsos_new (
  id               INTEGER PRIMARY KEY,
  player_id        INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  game_id          TEXT    NOT NULL REFERENCES games_new (id),
  fingerprint      TEXT    NOT NULL,
  station_callsign TEXT    NOT NULL,
  station_source   TEXT    NOT NULL CHECK (station_source IN ('station_callsign', 'operator', 'assumed')),
  worked_callsign  TEXT    NOT NULL,
  qso_at           INTEGER NOT NULL,
  band             TEXT    NOT NULL,
  mode             TEXT    NOT NULL,
  locator          TEXT,
  first_import_id  TEXT    NOT NULL,
  last_import_id   TEXT    NOT NULL,
  created_at       INTEGER NOT NULL,
  received_at      INTEGER,                               -- migration 0003 (ADR-0022)
  UNIQUE (player_id, fingerprint)
);
INSERT INTO qsos_new (id, player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator,
                      first_import_id, last_import_id, created_at, received_at)
SELECT id, player_id, game_id, fingerprint, station_callsign, station_source, worked_callsign, qso_at, band, mode, locator,
       first_import_id, last_import_id, created_at, received_at
  FROM qsos ORDER BY id;

CREATE TABLE game_results_new (
  game_id                   TEXT    NOT NULL REFERENCES games_new (id),
  player_id                 INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  eligible_qsos             INTEGER NOT NULL DEFAULT 0,
  consumed_qsos             INTEGER NOT NULL DEFAULT 0,
  on_board_contacts         INTEGER NOT NULL DEFAULT 0,
  unique_shots              INTEGER NOT NULL DEFAULT 0,
  duplicate_square_contacts INTEGER NOT NULL DEFAULT 0,
  missing_locator           INTEGER NOT NULL DEFAULT 0,
  out_of_board              INTEGER NOT NULL DEFAULT 0,
  hits                      INTEGER NOT NULL DEFAULT 0,
  machines_destroyed        INTEGER NOT NULL DEFAULT 0,
  score                     INTEGER NOT NULL DEFAULT 0,
  qsos_to_final_score       INTEGER,
  last_scoring_at           INTEGER,
  achievements_json         TEXT    NOT NULL DEFAULT '[]',
  recalculated_at           INTEGER NOT NULL,
  final_rank                INTEGER,
  display_callsign          TEXT,
  shots_json                TEXT,                         -- migration 0004 (ADR-0023)
  PRIMARY KEY (game_id, player_id)
);
INSERT INTO game_results_new (game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts,
                              missing_locator, out_of_board, hits, machines_destroyed, score, qsos_to_final_score, last_scoring_at,
                              achievements_json, recalculated_at, final_rank, display_callsign, shots_json)
SELECT game_id, player_id, eligible_qsos, consumed_qsos, on_board_contacts, unique_shots, duplicate_square_contacts,
       missing_locator, out_of_board, hits, machines_destroyed, score, qsos_to_final_score, last_scoring_at,
       achievements_json, recalculated_at, final_rank, display_callsign, shots_json
  FROM game_results ORDER BY rowid;

CREATE TABLE game_summaries_new (
  game_id        TEXT    PRIMARY KEY REFERENCES games_new (id),
  summary_json   TEXT    NOT NULL,
  engine_version TEXT    NOT NULL,
  created_at     INTEGER NOT NULL
);
INSERT INTO game_summaries_new (game_id, summary_json, engine_version, created_at)
SELECT game_id, summary_json, engine_version, created_at FROM game_summaries ORDER BY rowid;

-- Children first, so dropping games orphans nothing.
DROP TABLE game_summaries;
DROP TABLE game_results;
DROP TABLE qsos;
DROP TABLE machines;
DROP TABLE games;

ALTER TABLE games_new RENAME TO games;
ALTER TABLE machines_new RENAME TO machines;
ALTER TABLE qsos_new RENAME TO qsos;
ALTER TABLE game_results_new RENAME TO game_results;
ALTER TABLE game_summaries_new RENAME TO game_summaries;

CREATE INDEX idx_qsos_game_player_time ON qsos (game_id, player_id, qso_at);
CREATE INDEX idx_results_board ON game_results (game_id, score DESC, machines_destroyed DESC, hits DESC);
-- One successor per game.
CREATE UNIQUE INDEX uq_games_replaces ON games (replaces_game_id) WHERE replaces_game_id IS NOT NULL;
