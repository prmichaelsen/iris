-- Migration 0084: add scene_id column to messages for transcript-native scene lines
--
-- Each row in a scene (start marker, per-line turns, end marker, model note)
-- carries the same scene_id so the client can group them without relying on
-- row order alone.  character values used:
--   '__scene_start__' — scene bar row (SceneStartBlock)
--   'lena'|'max'|'sophie' — per-line character rows (SceneLineBlock)
--   '__scene_end__'   — boundary sentinel row (SceneEndBlock)
--   '__scene_note__'  — user-role model history note (excluded from client)
--
-- Existing rows are unaffected (scene_id defaults to NULL).

ALTER TABLE messages ADD COLUMN scene_id TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_messages_scene_id
  ON messages (conversation_id, scene_id)
  WHERE scene_id IS NOT NULL;

-- Add clip_duration_ms to TTS cache so server-measured durations are
-- preserved for the CSS fill animation (Q-B: store server-side at TTS time).
ALTER TABLE character_scene_tts_cache ADD COLUMN clip_duration_ms INTEGER DEFAULT NULL;
