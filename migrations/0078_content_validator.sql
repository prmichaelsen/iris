-- Content validator: append-only pass log and materialized state per item+field.
-- Enables background accuracy re-checking of LLM-generated learning content.

CREATE TABLE IF NOT EXISTS content_validator_passes (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  item_kind        TEXT NOT NULL,  -- 'word_definitions' | 'quiz_items' | 'vocab_items'
  item_key         TEXT NOT NULL,  -- e.g. lemma or quiz item id
  field_name       TEXT NOT NULL,  -- 'gloss' | 'example' | 'correct_answer' | ...
  checked_at       INTEGER NOT NULL,
  model            TEXT NOT NULL,
  verdict          TEXT NOT NULL,  -- 'accurate' | 'wrong' | 'error'
  confidence       TEXT,           -- 'high' | 'medium' | 'low'
  issues_json      TEXT,           -- JSON array of issue strings, NULL if accurate
  corrected_value  TEXT,           -- corrected field value, NULL if accurate or N/A
  original_value   TEXT,           -- original field value at check time
  fix_applied      INTEGER DEFAULT 0  -- 0 | 1
);

CREATE INDEX IF NOT EXISTS cvp_item_idx ON content_validator_passes
  (item_kind, item_key, field_name, checked_at DESC);

CREATE TABLE IF NOT EXISTS content_verification_state (
  item_kind                 TEXT NOT NULL,
  item_key                  TEXT NOT NULL,
  field_name                TEXT NOT NULL,
  consecutive_accurate      INTEGER DEFAULT 0,
  total_passes              INTEGER DEFAULT 0,
  last_verdict              TEXT,
  last_checked_at           INTEGER,
  verified_at               INTEGER,     -- set when 3 consecutive high-confidence accurate passes
  flip_flop_count           INTEGER DEFAULT 0,
  human_review_flag         INTEGER DEFAULT 0,  -- 1 = queued for human review
  review_action             TEXT,        -- 'accepted' | 'kept' | 'edited' — set by admin
  review_acted_by           TEXT,        -- user_id of admin who reviewed
  review_acted_at           INTEGER,     -- epoch seconds
  PRIMARY KEY (item_kind, item_key, field_name)
);

CREATE INDEX IF NOT EXISTS cvs_unverified_idx ON content_verification_state
  (verified_at, last_checked_at)
  WHERE verified_at IS NULL AND human_review_flag = 0;

CREATE INDEX IF NOT EXISTS cvs_human_review_idx ON content_verification_state
  (human_review_flag)
  WHERE human_review_flag = 1;
