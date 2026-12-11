-- Migration 0080: Clear incorrectly set first_seen_at and due_at for
-- words the learner has never drilled and never added to their study list.
--
-- Root cause: Migration 0070 (introduce_words) backfilled first_seen_at
-- from last_seen_at for ALL user_vocab_progress rows. This included rows
-- created by markVocabSeen (Iris spoke the word in conversation) that had
-- due_at set by the original INSERT. Migration 0073 cleared due_at only
-- for first_seen_at IS NULL, so it missed these backfilled rows.
--
-- A word is "never drilled" when correct_count + incorrect_count = 0 and
-- the word is not on the learner's study list. For such words, neither
-- first_seen_at nor due_at should be set — only last_seen_at tracks that
-- Iris used the word.
--
-- Impact before: 1,638 rows with first_seen_at set, correct_count = 0,
-- appearing in the practice queue and showing incorrect due counts.
-- After: only genuinely practised words remain in the practice queue.
--
-- Data preserved: last_seen_at, correct_count (0), incorrect_count (0).

UPDATE user_vocab_progress
SET first_seen_at = NULL,
    due_at        = NULL
WHERE correct_count + incorrect_count = 0
  AND (first_seen_at IS NOT NULL OR due_at IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1
    FROM user_study_list usl
    JOIN vocab_items vi ON vi.id = user_vocab_progress.vocab_item_id
    WHERE usl.user_id = user_vocab_progress.user_id
      AND usl.lemma   = vi.lemma
  );
