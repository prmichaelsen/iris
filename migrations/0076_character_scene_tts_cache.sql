-- TTS cache for character scene lines.
--
-- Cache key = sha256(voice_id || ':' || text_de) stored as hex.
-- audio_b64 holds a base64-encoded MP3 blob returned by ElevenLabs.
--
-- Pre-authored scenes: expires_at IS NULL (permanent).
-- Generated B1+ lines: expires_at = generated_at + 7 days.

CREATE TABLE character_scene_tts_cache (
  cache_key    TEXT PRIMARY KEY, -- hex SHA-256(voice_id || ':' || text_de)
  voice_id     TEXT NOT NULL,
  text_de      TEXT NOT NULL,
  audio_b64    TEXT NOT NULL,    -- base64-encoded MP3
  generated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at   INTEGER           -- NULL = permanent
);

CREATE INDEX idx_scene_tts_expires ON character_scene_tts_cache (expires_at)
  WHERE expires_at IS NOT NULL;
