-- Migration 0053: XP events ledger for idempotent XP awarding.
-- Each row records one discrete award (base, perfect, first_try, quest).
-- Unique constraint on (user_id, source_type, source_id, reason) prevents
-- double-awarding on reconnect, reload, or retry.

CREATE TABLE IF NOT EXISTS xp_events (
  id          TEXT    PRIMARY KEY,
  user_id     TEXT    NOT NULL,
  source_type TEXT    NOT NULL,  -- 'activity' | 'quest'
  source_id   TEXT    NOT NULL,  -- widget_id or quest_id
  amount      INTEGER NOT NULL,
  reason      TEXT    NOT NULL,  -- 'base' | 'perfect' | 'first_try' | 'quest_daily' | 'quest_weekly' | 'quest_regional'
  created_at  INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_xp_events_idempotent
  ON xp_events(user_id, source_type, source_id, reason);

CREATE INDEX IF NOT EXISTS idx_xp_events_user
  ON xp_events(user_id, created_at DESC);
