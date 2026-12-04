-- 0038_widget_sessions.sql
-- New tables for per-exercise persistence under the records model.
-- (design.iris-event-log-persistence~4bef7bd4 §2)
--
-- widget_sessions: one row per exercise widget instance.
-- widget_answers:  one row per user answer to one item (append-only).
--
-- widget_answers references widget_sessions, so both tables ship in
-- a single migration.

CREATE TABLE widget_sessions (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL
    REFERENCES conversations(id),
  message_id      TEXT NOT NULL
    REFERENCES messages(id),
  type            TEXT NOT NULL,
  content         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'in_progress',
  position        INTEGER NOT NULL,
  current_item    INTEGER NOT NULL DEFAULT 0,
  running_score   REAL,
  score           REAL,
  created_at      INTEGER NOT NULL,
  finished_at     INTEGER
);

CREATE INDEX idx_ws_conversation ON widget_sessions(conversation_id);
CREATE INDEX idx_ws_message      ON widget_sessions(message_id);

CREATE TABLE widget_answers (
  id                TEXT PRIMARY KEY,
  widget_session_id TEXT NOT NULL
    REFERENCES widget_sessions(id),
  item_index        INTEGER NOT NULL,
  client_answer_id  TEXT NOT NULL,
  answer            TEXT NOT NULL,
  is_correct        INTEGER,
  created_at        INTEGER NOT NULL
);

CREATE INDEX        idx_wa_session ON widget_answers(widget_session_id);
CREATE UNIQUE INDEX idx_wa_item    ON widget_answers(widget_session_id, item_index);
CREATE UNIQUE INDEX idx_wa_client  ON widget_answers(client_answer_id);
