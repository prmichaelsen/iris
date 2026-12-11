-- Migration 0073: Fix seen-only words that are incorrectly marked as due.
--
-- Per the Words-tab redesign (2026-12-11), only words the learner has
-- practiced (first_seen_at IS NOT NULL) or added to the study list can
-- have a due_at. Words Iris merely mentioned in conversation
-- (last_seen_at IS NOT NULL but first_seen_at IS NULL) must not appear
-- in the practice queue.
--
-- This clears due_at for affected rows. No data is permanently lost:
-- last_seen_at, correct_count, and incorrect_count remain. The row
-- re-enters the practice queue the next time the learner drills it.
--
-- Estimated affected rows: words that were only seen via markVocabSeen
-- (never drilled) but somehow received a due_at through the old upsert.

UPDATE user_vocab_progress
SET due_at = NULL
WHERE first_seen_at IS NULL
  AND due_at IS NOT NULL;
