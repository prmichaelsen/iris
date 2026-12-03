-- Weblab v2: entity-level grants (user or business) for targeted assignment.
-- Empty table at this stage; populated when grant-based targeting is needed.
CREATE TABLE weblab_entity_grants (
  id           TEXT    PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  feature_key  TEXT    NOT NULL REFERENCES weblab_features(feature_key),
  entity_type  TEXT    NOT NULL CHECK (entity_type IN ('user','business')),
  entity_id    TEXT    NOT NULL,
  treatment    TEXT    NOT NULL,
  created_at   TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by   TEXT    NOT NULL,
  revoked_at   TEXT,
  revoked_by   TEXT
);

CREATE UNIQUE INDEX weblab_entity_grants_active_uq
  ON weblab_entity_grants (feature_key, entity_type, entity_id)
  WHERE revoked_at IS NULL;
