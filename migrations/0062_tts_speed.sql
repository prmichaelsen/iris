-- Migration 0062: add tts_speed user preference
-- Stores the user's preferred ElevenLabs TTS speed (0.7–1.2).
-- Default 1.0 = normal speed. Applies to all TTS on the T1 path.
ALTER TABLE users ADD COLUMN tts_speed REAL NOT NULL DEFAULT 1.0;
