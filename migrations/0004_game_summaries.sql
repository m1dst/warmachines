-- End-of-month summaries ("Month in numbers", spec 014, ADR-0023).
--
-- game_results.shots_json: a compact record of the player's shots while the month is open
-- ({"s": [[cell, hit 0/1, qsoAt], ...], "d": [[ordinal, at], ...]}). It holds no worked callsign
-- and is never sent to any client. The step that finalises a month adds these records up into
-- game_summaries and then sets them to NULL, so a finalised month never holds shot records.
--
-- game_summaries: one row per finalised month, written once in the finalise batch and never
-- updated. summary_json holds player ids (never callsigns); callsigns are resolved on each request.
--
-- Rollback: drop game_summaries and ignore shots_json; only the month-in-numbers detail of months
-- finalised since this migration is lost (standings and results are unaffected).
ALTER TABLE game_results ADD COLUMN shots_json TEXT;

CREATE TABLE game_summaries (
  game_id        TEXT    PRIMARY KEY REFERENCES games (id),
  summary_json   TEXT    NOT NULL,
  engine_version TEXT    NOT NULL,
  created_at     INTEGER NOT NULL
);
