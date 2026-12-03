-- Weblab v2: per-email treatment overrides for testing.
-- A non-revoked row pins the given email to the given treatment,
-- bypassing ramp and default assignment.
CREATE TABLE weblab_email_overrides (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key  TEXT    NOT NULL REFERENCES weblab_features(feature_key),
  email        TEXT    NOT NULL,
  treatment    TEXT    NOT NULL,
  created_by   TEXT    NOT NULL,
  revoked_at   TEXT,
  created_at   TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX weblab_email_overrides_active_uq
  ON weblab_email_overrides (feature_key, email)
  WHERE revoked_at IS NULL;
