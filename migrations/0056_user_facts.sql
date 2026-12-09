-- 0056: user_facts — per-user memory facts for iris
-- Design: design.iris-user-facts-memory~8e5ea07a

CREATE TABLE user_facts (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL
                 REFERENCES users(id) ON DELETE CASCADE,
  content      TEXT NOT NULL,          -- concise English, ≤120 chars
  created_at   TEXT NOT NULL,          -- ISO 8601 UTC
  updated_at   TEXT NOT NULL,          -- ISO 8601 UTC (last merge)
  last_used_at TEXT,                   -- NULL until first referenced turn
  use_count    INTEGER NOT NULL DEFAULT 0,
  deleted_at   TEXT                    -- NULL = active; soft-delete
);

CREATE INDEX idx_user_facts_active
  ON user_facts(user_id, last_used_at DESC)
  WHERE deleted_at IS NULL;

-- FTS5 for relevance-based selection per turn
CREATE VIRTUAL TABLE user_facts_fts USING fts5(
  content,
  user_id UNINDEXED,
  fact_id UNINDEXED,
  content='user_facts',
  content_rowid='rowid'
);

-- Sync triggers to keep FTS up to date
CREATE TRIGGER user_facts_fts_insert
  AFTER INSERT ON user_facts
BEGIN
  INSERT INTO user_facts_fts(rowid, content, user_id, fact_id)
  VALUES (NEW.rowid, NEW.content, NEW.user_id, NEW.id);
END;

CREATE TRIGGER user_facts_fts_update
  AFTER UPDATE ON user_facts
BEGIN
  DELETE FROM user_facts_fts WHERE rowid = OLD.rowid;
  INSERT INTO user_facts_fts(rowid, content, user_id, fact_id)
  VALUES (NEW.rowid, NEW.content, NEW.user_id, NEW.id);
END;

CREATE TRIGGER user_facts_fts_delete
  AFTER DELETE ON user_facts
BEGIN
  DELETE FROM user_facts_fts WHERE rowid = OLD.rowid;
END;
