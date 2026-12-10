-- Race runs: records of completed or timed-out race attempts.
-- Used to track personal best and to eventually promote recorded runs to ghost opponents.
-- Migration 0069.

CREATE TABLE IF NOT EXISTS race_runs (
  id            TEXT NOT NULL PRIMARY KEY,
  race_id       TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  score         INTEGER NOT NULL, -- number of correct answers
  finished      INTEGER NOT NULL DEFAULT 0, -- 1 = answered all questions before time ran out
  time_ms       INTEGER,          -- NULL if ran out of time, else total elapsed milliseconds
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS race_runs_user_race_idx
  ON race_runs(race_id, user_id, created_at DESC);
