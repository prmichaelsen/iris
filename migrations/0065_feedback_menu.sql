-- Migration 0065: extend feedback table for menu-submitted feedback
-- Adds source, site_version, user_agent, client_ts columns.
-- Rebuilds the table to make conversation_id nullable.
-- Data is preserved via INSERT ... SELECT.

-- Step 1: new table with updated schema
CREATE TABLE IF NOT EXISTS feedback_new (
  id              TEXT    NOT NULL PRIMARY KEY,
  user_id         TEXT    NOT NULL,
  conversation_id TEXT,
  message_id      TEXT,
  kind            TEXT    NOT NULL CHECK (kind IN ('feature_request', 'bug', 'content_gap', 'other')),
  summary         TEXT    NOT NULL,
  user_quote      TEXT    NOT NULL,
  status          TEXT    NOT NULL DEFAULT 'new',
  created_at      INTEGER NOT NULL,
  digested_at     INTEGER,
  source          TEXT    NOT NULL DEFAULT 'iris',
  site_version    TEXT,
  user_agent      TEXT,
  client_ts       INTEGER
);

-- Step 2: copy existing rows
INSERT INTO feedback_new (
  id, user_id, conversation_id, message_id,
  kind, summary, user_quote, status,
  created_at, digested_at
)
SELECT
  id, user_id, conversation_id, message_id,
  kind, summary, user_quote, status,
  created_at, digested_at
FROM feedback;

-- Step 3: replace
DROP TABLE feedback;
ALTER TABLE feedback_new RENAME TO feedback;

-- Step 4: recreate indexes
CREATE INDEX IF NOT EXISTS idx_feedback_user
  ON feedback (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_kind
  ON feedback (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_status
  ON feedback (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_source
  ON feedback (source, created_at DESC);
