-- translate_swap_cache: server-side cache for per-block English translations
-- and word maps. Keyed by (message_id, block_index) where message_id is the
-- UUID of the assistant message row in the messages table, and block_index
-- is the 0-based index of the text segment within that message (0 for messages
-- with no tool badges; 0,1,2… for messages whose segments are separated by
-- tool-call badges).
CREATE TABLE IF NOT EXISTS translate_swap_cache (
  message_id  TEXT    NOT NULL,
  block_index INTEGER NOT NULL,
  translation TEXT    NOT NULL,  -- the full English translation of the block
  word_map    TEXT    NOT NULL,  -- JSON: WordMapEntry[]
  created_at  INTEGER NOT NULL,
  PRIMARY KEY (message_id, block_index)
);
