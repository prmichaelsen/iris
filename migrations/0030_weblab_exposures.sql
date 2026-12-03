-- Weblab v2: exposure log. Each row records one evaluate() call result.
-- source identifies which evaluation path determined the treatment.
CREATE TABLE weblab_exposures (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  feature_key  TEXT    NOT NULL,
  entity_type  TEXT    NOT NULL CHECK (entity_type IN ('user','business')),
  entity_id    TEXT    NOT NULL,
  evaluated_at TEXT    NOT NULL,
  bucket       INTEGER,
  treatment    TEXT    NOT NULL,
  source       TEXT    NOT NULL
                 CHECK (source IN (
                   'kill_switch','email_override','entity_grant',
                   'ramp','default','fail_safe'
                 )),
  request_id   TEXT
);

CREATE INDEX idx_weblab_exposures_lookup
  ON weblab_exposures (feature_key, entity_type, entity_id);
