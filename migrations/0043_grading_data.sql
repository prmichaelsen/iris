-- Migration 0043: add grading_data column to widget_answers
-- Stores JSON blob with grading fields: verdict, wrong_token_start,
-- wrong_token_end, replacement, reason (produced by Haiku grader)
ALTER TABLE widget_answers ADD COLUMN grading_data TEXT;
