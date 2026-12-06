-- Add title and items_json to quiz_attempts so past quizzes can be
-- displayed in read-only results view and re-taken with the same questions.
ALTER TABLE quiz_attempts ADD COLUMN title TEXT;
ALTER TABLE quiz_attempts ADD COLUMN items_json TEXT;
