-- Weblab v2: add evaluated_at index to weblab_exposures.
-- S-WLv2-5 FR2 requires this index for time-range measurement queries.
-- Was omitted from migration 0030_weblab_exposures.sql.
CREATE INDEX IF NOT EXISTS idx_weblab_exposures_evaluated_at
  ON weblab_exposures (evaluated_at);
