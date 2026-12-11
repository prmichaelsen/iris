-- Pronunciation check sessions: one row per check_pronunciation tool call.
-- Attempts are stored in content_blocks on the message row (like other widgets)
-- and also in pronunciation_check_attempts for indexed access on reconnect.

CREATE TABLE IF NOT EXISTS pronunciation_check_sessions (
  id              TEXT    PRIMARY KEY,
  conversation_id TEXT    NOT NULL,
  message_id      TEXT    NOT NULL,
  reference_text  TEXT    NOT NULL,
  translation     TEXT    NOT NULL,
  -- 'in_progress' | 'finished' | 'skipped'
  status          TEXT    NOT NULL DEFAULT 'in_progress',
  created_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pronunciation_check_attempts (
  id            TEXT    PRIMARY KEY,
  session_id    TEXT    NOT NULL REFERENCES pronunciation_check_sessions(id),
  attempt_index INTEGER NOT NULL,
  -- JSON: array of { word, score, errorType, syllables? }
  scores_json   TEXT    NOT NULL,
  overall_score REAL    NOT NULL,
  iris_reply    TEXT    NOT NULL,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pcheck_sessions_conv
  ON pronunciation_check_sessions(conversation_id);
CREATE INDEX IF NOT EXISTS idx_pcheck_attempts_session
  ON pronunciation_check_attempts(session_id);
