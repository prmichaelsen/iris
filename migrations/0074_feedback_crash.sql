-- Migration 0074: extend feedback table for crash reports from error boundaries.
-- Adds 'crash' kind, 'menu'/'crash' source values, crash-specific columns,
-- and makes summary + user_quote nullable (crashes may have no user note).
--
-- SQLite does not support ALTER TABLE ... MODIFY / ADD CONSTRAINT, so we
-- rebuild the table to change the CHECK constraints and nullability.
--
-- Queryable after deploy:
--   wrangler d1 execute iris --remote --command \
--     "SELECT id, kind, source, crash_error, created_at FROM feedback
--       WHERE kind='crash' ORDER BY created_at DESC LIMIT 20"

-- Step 1: create new table with updated schema
CREATE TABLE IF NOT EXISTS feedback_v2 (
  id              TEXT    NOT NULL PRIMARY KEY,
  user_id         TEXT    NOT NULL,
  conversation_id TEXT,
  message_id      TEXT,
  -- Added 'crash' to kind values
  kind            TEXT    NOT NULL
                    CHECK (kind IN ('feature_request', 'bug', 'content_gap', 'other', 'crash')),
  summary         TEXT,              -- nullable: auto-crashes may have no summary
  user_quote      TEXT,              -- nullable: auto-crashes may have no note
  status          TEXT    NOT NULL DEFAULT 'new',
  created_at      INTEGER NOT NULL,
  digested_at     INTEGER,
  -- Added 'menu' and 'crash' to source values
  source          TEXT    NOT NULL DEFAULT 'iris'
                    CHECK (source IN ('iris', 'menu', 'crash')),
  site_version    TEXT,
  user_agent      TEXT,
  client_ts       INTEGER,
  -- Crash-specific columns (NULL for non-crash rows)
  crash_error     TEXT,              -- Error.message
  crash_stack     TEXT,              -- React componentStack
  crash_route     TEXT,              -- window.location.pathname at time of crash
  crash_data      TEXT               -- JSON: buildVersion, url, etc.
);

-- Step 2: copy all existing rows
INSERT INTO feedback_v2 (
  id, user_id, conversation_id, message_id,
  kind, summary, user_quote, status,
  created_at, digested_at, source, site_version, user_agent, client_ts
)
SELECT
  id, user_id, conversation_id, message_id,
  kind, summary, user_quote, status,
  created_at, digested_at, source, site_version, user_agent, client_ts
FROM feedback;

-- Step 3: replace
DROP TABLE feedback;
ALTER TABLE feedback_v2 RENAME TO feedback;

-- Step 4: recreate indexes
CREATE INDEX IF NOT EXISTS idx_feedback_user
  ON feedback (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_kind
  ON feedback (kind, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_status
  ON feedback (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_source
  ON feedback (source, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_feedback_crash
  ON feedback (kind, created_at DESC)
  WHERE kind = 'crash';
