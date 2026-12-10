-- Link quiz attempts back to the original chat widget so the
-- chat-widget results screen can list all attempts for the same quiz.
-- source_widget_id is populated for the FIRST attempt (from widget_finish)
-- and all subsequent retakes (from POST /api/quizzes/:widget_id/retake).
ALTER TABLE quiz_attempts ADD COLUMN source_widget_id TEXT;

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_source_widget
  ON quiz_attempts (source_widget_id)
  WHERE source_widget_id IS NOT NULL;
