-- S-WLv2-7: weblab monitor gate table.
-- Ships empty (MVP posture — all rollout steps auto-advance).
-- Monitor functions are registered in code (monitorRegistry in
-- worker/weblab.ts); this table stores which keys are active per feature.
CREATE TABLE IF NOT EXISTS weblab_monitors (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key  TEXT    NOT NULL REFERENCES weblab_features(feature_key),
  monitor_key  TEXT    NOT NULL,
  is_active    INTEGER NOT NULL DEFAULT 1
                 CHECK (is_active IN (0, 1)),
  created_at   TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (feature_key, monitor_key)
);
