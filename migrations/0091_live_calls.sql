-- 0091: live_calls for iris-live-webrtc unit 2 (call-minute billing)
-- (design.iris-live-webrtc~dd89c0cf, "Billing formula (unit 2)").
--
-- One row per go-live session on the iris-live-webrtc path. Written when
-- the Worker mints the session (id = the session token's tail, the same
-- key the DO uses to tell sessions apart); conversation_id is the
-- ElevenLabs conversation, reported by the page on connect or found by
-- the settle sweep (the page passes id as the ElevenLabs user_id).
--
-- Settling reads ElevenLabs' own charge for the call and writes one
-- credit_ledger debit with id 'livecall_<conversation_id>', so a call is
-- charged at most once. replies / reply_credits count the Claude-only
-- turn debits made during the session (the learner's "Replies").

CREATE TABLE IF NOT EXISTS live_calls (
  id                  TEXT    PRIMARY KEY,
  user_id             TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id     TEXT    UNIQUE,
  started_at          INTEGER NOT NULL,
  ended_at            INTEGER,
  settled_at          INTEGER,
  call_seconds        REAL,
  voice_min           REAL,
  silence_min         REAL,
  iris_speaking_s     REAL,
  platform_usd_micro  INTEGER,
  credits             INTEGER,
  replies             INTEGER NOT NULL DEFAULT 0,
  reply_credits       INTEGER NOT NULL DEFAULT 0,
  settle_attempts     INTEGER NOT NULL DEFAULT 0,
  last_error          TEXT
);
CREATE INDEX IF NOT EXISTS idx_live_calls_user_unsettled
  ON live_calls(user_id, settled_at);
CREATE INDEX IF NOT EXISTS idx_live_calls_unsettled
  ON live_calls(settled_at, started_at);
