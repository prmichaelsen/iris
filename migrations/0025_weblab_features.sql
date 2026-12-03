-- Weblab v2: feature registry.
-- Each feature_key names an experiment or rollout gate.
-- kill_switch = 1 disables the feature regardless of other state (all callers get null).
-- fail_mode = 'closed' (default) → return default_treatment on DB/eval error.
-- fail_mode = 'open'             → return first treatment on error.
CREATE TABLE weblab_features (
  feature_key         TEXT    PRIMARY KEY,
  description         TEXT    NOT NULL,
  kill_switch         INTEGER NOT NULL DEFAULT 0 CHECK (kill_switch IN (0,1)),
  fail_mode           TEXT    NOT NULL DEFAULT 'closed'
                        CHECK (fail_mode IN ('open', 'closed')),
  default_treatment   TEXT    NOT NULL DEFAULT 'control',
  ramp_bp             INTEGER NOT NULL DEFAULT 0
                        CHECK (ramp_bp BETWEEN 0 AND 10000),
  rollout_state       TEXT    NOT NULL DEFAULT 'off'
                        CHECK (rollout_state IN (
                          'off','experiment','experiment_hold',
                          'launch','full','paused','killed'
                        )),
  rollout_step_index  INTEGER NOT NULL DEFAULT 0,
  rollout_started_at  TEXT,
  rollout_next_step_at TEXT,
  created_at          TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
