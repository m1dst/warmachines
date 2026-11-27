-- Shared 15-minute cache of recent on-air activity per board square, fetched on demand from
-- PSKReporter (ADR-0015). One row per Maidenhead square (at most 100 for a 10x10 board); rows are
-- overwritten, never accumulated. Holds only an aggregated summary of public reception reports.
CREATE TABLE activity_cache (
  square       TEXT    PRIMARY KEY CHECK (length(square) = 4),
  fetched_at   INTEGER NOT NULL,
  summary_json TEXT    NOT NULL
);
