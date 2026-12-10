-- Migration 0056: feedback table
-- Stores user feedback captured via the record_feedback tool.
-- Status defaults to 'new' for later triage.
-- Queryable with: wrangler d1 execute iris --remote --command "SELECT * FROM feedback ORDER BY created_at DESC LIMIT 20"

CREATE TABLE IF NOT EXISTS feedback (
  id              TEXT NOT NULL PRIMARY KEY,
  user_id         TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  message_id      TEXT,
  kind            TEXT NOT NULL CHECK (kind IN ('feature_request', 'bug', 'content_gap', 'other')),
  summary         TEXT NOT NULL,
  user_quote      TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'new',
  created_at      INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feedback_user    ON feedback (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_kind    ON feedback (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_status  ON feedback (status, created_at DESC);
