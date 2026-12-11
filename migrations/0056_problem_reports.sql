-- Migration 0056: problem_reports table for "Report a problem" submissions.
-- Separate from the feedback table (which is AI-invoked mid-conversation).
-- This table is user-invoked from the app menu and optionally carries a
-- client-side event log attachment for debugging.

CREATE TABLE problem_reports (
  id              TEXT PRIMARY KEY,
  user_id         TEXT,
  conversation_id TEXT,
  user_text       TEXT NOT NULL,
  user_agent      TEXT,
  build_id        TEXT,
  page_load_id    TEXT,
  event_log       TEXT,
  status          TEXT NOT NULL DEFAULT 'new',
  created_at      INTEGER NOT NULL
);

CREATE INDEX idx_problem_reports_user_id    ON problem_reports(user_id);
CREATE INDEX idx_problem_reports_created_at ON problem_reports(created_at);

-- NOTE: The client_logs table (migration 0055) is deprecated as of this
-- migration. The in-page ring buffer in client-event-log.ts replaces it
-- for all users. The D1 table is kept for historical rows.
-- Schedule hard-drop after 2027-03-11 (90 days from 2026-12-11).
