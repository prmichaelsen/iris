-- 0097: user_facts_fts was declared content='user_facts' with a fact_id
-- column that user_facts does not have, so every UPDATE and DELETE of a fact
-- failed with "no such column: T.fact_id" (deleting a memory, and account
-- deletion). Rebuild it as an ordinary FTS5 table and refill it.
DROP TRIGGER IF EXISTS user_facts_fts_insert;
DROP TRIGGER IF EXISTS user_facts_fts_update;
DROP TRIGGER IF EXISTS user_facts_fts_delete;
DROP TABLE IF EXISTS user_facts_fts;

CREATE VIRTUAL TABLE user_facts_fts USING fts5(
  content,
  user_id UNINDEXED,
  fact_id UNINDEXED
);

INSERT INTO user_facts_fts(rowid, content, user_id, fact_id)
SELECT rowid, content, user_id, id FROM user_facts;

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
