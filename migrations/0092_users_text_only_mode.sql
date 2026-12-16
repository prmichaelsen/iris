-- Text-only mode (text input mock option C, 2026-12-16).
-- Per-user setting: when 1, the chat footer is a text box instead of the
-- mic controls, the microphone gate is never shown, and Iris's replies
-- are not auto-spoken (the play button on each reply still works).
-- Stored server-side so it follows the account across web and iOS.
ALTER TABLE users ADD COLUMN text_only_mode INTEGER NOT NULL DEFAULT 0;
