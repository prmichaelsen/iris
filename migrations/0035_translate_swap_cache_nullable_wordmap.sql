-- Make word_map nullable so Phase 1 (translation-only) can cache immediately
-- before Phase 2 (word map) completes in the background.
-- D1/SQLite does not support ALTER COLUMN to remove NOT NULL, so recreate the table.
CREATE TABLE translate_swap_cache_new (
  message_id  TEXT    NOT NULL,
  block_index INTEGER NOT NULL,
  translation TEXT    NOT NULL,
  word_map    TEXT,              -- nullable: NULL until Phase 2 completes
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (message_id, block_index)
);
INSERT INTO translate_swap_cache_new
  SELECT message_id, block_index, translation, word_map, created_at
  FROM translate_swap_cache;
DROP TABLE translate_swap_cache;
ALTER TABLE translate_swap_cache_new RENAME TO translate_swap_cache;
