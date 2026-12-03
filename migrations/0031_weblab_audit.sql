-- Weblab v2: audit log for feature mutations (kill switch, ramp changes, etc.).
-- Append-only; every write to weblab_features emits a row.
CREATE TABLE weblab_audit (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key   TEXT    NOT NULL,
  changed_at    TEXT    NOT NULL,
  changed_by    TEXT    NOT NULL,
  field_changed TEXT    NOT NULL,
  old_value     TEXT,
  new_value     TEXT
);

CREATE INDEX idx_weblab_audit_feature_key
  ON weblab_audit (feature_key, changed_at);
