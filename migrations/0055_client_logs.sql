-- Diagnostic client event log for go-live / WebSocket debugging.
-- Only populated for the two instrumented user accounts (T1 originator + C test).
-- Drop this table and the /api/client-log endpoint once the fix is confirmed.

CREATE TABLE IF NOT EXISTS client_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id      TEXT    NOT NULL,
  page_load_id TEXT    NOT NULL,
  arm          TEXT    NOT NULL CHECK (arm IN ('C', 'T1')),
  client_ts    INTEGER NOT NULL,  -- Date.now() ms
  event        TEXT    NOT NULL,
  data         TEXT,              -- JSON blob, may be NULL
  created_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX IF NOT EXISTS idx_client_logs_user_ts
  ON client_logs (user_id, client_ts);
