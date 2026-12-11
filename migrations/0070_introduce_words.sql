-- Migration 0070: Track when vocabulary words were first introduced to a learner.
--
-- Adds first_seen_at to user_vocab_progress. A word is "introduced" when:
--   (a) iris_worker calls introduce_words after teaching it in conversation, OR
--   (b) the word is first drilled (SM-2 upsert sets it via COALESCE).
--
-- Backfill: treat anything already drilled as "seen" so existing users
-- continue to work normally after this migration.

ALTER TABLE user_vocab_progress ADD COLUMN first_seen_at INTEGER;
UPDATE user_vocab_progress SET first_seen_at = last_seen_at WHERE last_seen_at IS NOT NULL;
