-- War Machines initial schema (D1 / SQLite). Forward-only; see docs/OPERATIONS.md for rollback.
-- All instants are INTEGER Unix seconds (UTC). Secret columns: credentials.verifier,
-- sessions.token_hash, games.fleet_seed, machines.cells_json (until reveal).

CREATE TABLE players (
  id                    INTEGER PRIMARY KEY,
  callsign              TEXT    NOT NULL UNIQUE,            -- base callsign, uppercase
  display_name          TEXT,
  status                TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted')),
  deletion_requested_at INTEGER,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
);

CREATE TABLE player_aliases (
  id         INTEGER PRIMARY KEY,
  player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  callsign   TEXT    NOT NULL UNIQUE,                     -- base callsign, unique across players
  status     TEXT    NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'revoked')),
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_aliases_player ON player_aliases (player_id);

CREATE TABLE credentials (
  id         INTEGER PRIMARY KEY,
  player_id  INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN ('access_key', 'recovery_code')),
  verifier   TEXT    NOT NULL UNIQUE,                     -- 'sha256:<hex>' — never the plaintext
  created_at INTEGER NOT NULL,
  created_by TEXT    NOT NULL DEFAULT 'player',
  expires_at INTEGER,
  used_at    INTEGER,
  revoked_at INTEGER
);
CREATE UNIQUE INDEX uq_live_access_key ON credentials (player_id) WHERE kind = 'access_key' AND revoked_at IS NULL;
CREATE INDEX idx_credentials_player ON credentials (player_id, kind);

CREATE TABLE sessions (
  id           INTEGER PRIMARY KEY,
  player_id    INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  token_hash   TEXT    NOT NULL UNIQUE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at   INTEGER
);
CREATE INDEX idx_sessions_player ON sessions (player_id);
CREATE INDEX idx_sessions_expiry ON sessions (expires_at);

CREATE TABLE registration_allowlist (
  callsign   TEXT PRIMARY KEY,
  note       TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE games (
  id                   TEXT    PRIMARY KEY CHECK (id GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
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
  fleet_revealed       INTEGER NOT NULL DEFAULT 0 CHECK (fleet_revealed IN (0, 1))
);

CREATE TABLE machines (
  game_id    TEXT    NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  ordinal    INTEGER NOT NULL,
  type       TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  length     INTEGER NOT NULL,
  cells_json TEXT    NOT NULL,                            -- SECRET until reveal
  PRIMARY KEY (game_id, ordinal)
);

CREATE TABLE imports (
  id                  TEXT    PRIMARY KEY,
  player_id           INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  client_token        TEXT    NOT NULL,
  mode                TEXT    NOT NULL CHECK (mode IN ('merge', 'replace')),
  replace_games_json  TEXT    NOT NULL DEFAULT '[]',
  source              TEXT,
  status              TEXT    NOT NULL DEFAULT 'receiving' CHECK (status IN ('receiving', 'completed')),
  batch_count         INTEGER NOT NULL,
  records_received    INTEGER NOT NULL DEFAULT 0,
  records_accepted    INTEGER NOT NULL DEFAULT 0,
  records_duplicate   INTEGER NOT NULL DEFAULT 0,
  records_rejected    INTEGER NOT NULL DEFAULT 0,
  records_removed     INTEGER NOT NULL DEFAULT 0,
  affected_games_json TEXT    NOT NULL DEFAULT '[]',
  completion_nonce    TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  completed_at        INTEGER,
  UNIQUE (player_id, client_token)
);
CREATE INDEX idx_imports_player ON imports (player_id, created_at);

CREATE TABLE import_batches (
  import_id    TEXT    NOT NULL REFERENCES imports (id) ON DELETE CASCADE,
  batch_index  INTEGER NOT NULL,
  record_count INTEGER NOT NULL,
  accepted     INTEGER NOT NULL,
  duplicate    INTEGER NOT NULL,
  rejected     INTEGER NOT NULL,
  received_at  INTEGER NOT NULL,
  PRIMARY KEY (import_id, batch_index)
);

CREATE TABLE qsos (
  id               INTEGER PRIMARY KEY,
  player_id        INTEGER NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  game_id          TEXT    NOT NULL REFERENCES games (id),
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
  UNIQUE (player_id, fingerprint)
);
CREATE INDEX idx_qsos_game_player_time ON qsos (game_id, player_id, qso_at);

CREATE TABLE game_results (
  game_id                   TEXT    NOT NULL REFERENCES games (id),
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
  PRIMARY KEY (game_id, player_id)
);
CREATE INDEX idx_results_board ON game_results (game_id, score DESC, machines_destroyed DESC, hits DESC);

CREATE TABLE settings (
  key        TEXT    PRIMARY KEY,
  value_json TEXT    NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  bucket       TEXT    PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);

CREATE TABLE audit_log (
  id           INTEGER PRIMARY KEY,
  at           INTEGER NOT NULL,
  actor        TEXT    NOT NULL,                          -- 'system' | 'organiser' | 'player:<id>'
  action       TEXT    NOT NULL,
  subject      TEXT,
  details_json TEXT    NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_audit_at ON audit_log (at);
