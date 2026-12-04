-- 0037_messages_status.sql
-- Adds status, updated_at, and client_msg_id to messages for the
-- records-model persistence design (design.iris-event-log-persistence~4bef7bd4).
--
-- status: 'streaming' | 'complete' | 'abandoned'
--   streaming  — assistant row is being written right now
--   complete   — turn finished normally
--   abandoned  — was streaming but isolate died; partial content kept
--
-- All existing rows receive status='complete' by default (they were
-- written at turn end and are complete).
--
-- client_msg_id: idempotent user-message deduplication key.
--   Partial index (WHERE client_msg_id IS NOT NULL) so existing NULL
--   rows never conflict with each other.

ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'complete';
ALTER TABLE messages ADD COLUMN updated_at INTEGER;
ALTER TABLE messages ADD COLUMN client_msg_id TEXT;

CREATE UNIQUE INDEX idx_msg_client
  ON messages(client_msg_id)
  WHERE client_msg_id IS NOT NULL;
