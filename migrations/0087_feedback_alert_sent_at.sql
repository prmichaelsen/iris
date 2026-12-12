-- Migration 0087: add alert_sent_at to feedback table.
-- Tracks which rows have triggered an instant admin email so the
-- per-hour rate limit and crash-dedup queries have something to check.
-- NULL = no alert sent yet (the common case for rows inserted before
-- this migration, and for rows that exceeded the rate limit).

ALTER TABLE feedback ADD COLUMN alert_sent_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_feedback_alert
  ON feedback (user_id, alert_sent_at)
  WHERE alert_sent_at IS NOT NULL;
