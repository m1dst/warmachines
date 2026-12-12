-- Fog handicap (spec 018, ADR-0028).
--
-- players.fog_handicap: 'fog' or 'thick', or NULL for none. An organiser puts one player under
-- spec 017's fog or thick fog while everyone else plays the month as its rules say. It changes what
-- the player (and, for thick, everyone looking at the player's results) is shown, never a result.
-- players.fog_handicap_set_at: when it was set (epoch seconds, like every other time column), NULL when none.
-- game_results.fog_handicap: the handicap in force when the month was finalised; written once by
-- the finalise statement, so a finished month's badge and certificate never change.
--
-- Cost: three column additions, no row rewritten.
--
-- Rollback: remove every handicap (`player handicap <call> none`), then a later migration may
-- ALTER TABLE players DROP COLUMN fog_handicap; ALTER TABLE players DROP COLUMN fog_handicap_set_at;
-- ALTER TABLE game_results DROP COLUMN fog_handicap; no result depends on them, and older code
-- never reads them.
ALTER TABLE players ADD COLUMN fog_handicap TEXT CHECK (fog_handicap IN ('fog', 'thick'));
ALTER TABLE players ADD COLUMN fog_handicap_set_at INTEGER;
ALTER TABLE game_results ADD COLUMN fog_handicap TEXT;
