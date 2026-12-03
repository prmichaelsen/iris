-- Weblab v2: treatment definitions per feature.
-- allocation_bp is the basis-point allocation (0–10000) for ramp-based assignment.
-- Unused until ramp evaluation is wired; present for schema completeness.
CREATE TABLE weblab_treatments (
  feature_key    TEXT    NOT NULL REFERENCES weblab_features(feature_key),
  treatment_key  TEXT    NOT NULL,
  allocation_bp  INTEGER NOT NULL DEFAULT 5000
                   CHECK (allocation_bp BETWEEN 0 AND 10000),
  description    TEXT,
  PRIMARY KEY (feature_key, treatment_key)
);
