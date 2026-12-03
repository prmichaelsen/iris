-- Weblab v2: monitor registry (guardrail metrics that can pause a rollout).
-- Empty table at this stage; enables monitor-gate logic once wired.
CREATE TABLE weblab_monitors (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key  TEXT    NOT NULL REFERENCES weblab_features(feature_key),
  monitor_key  TEXT    NOT NULL,
  is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at   TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (feature_key, monitor_key)
);
