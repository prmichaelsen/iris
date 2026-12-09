-- 0060: per-turn timing + treatment column on turn_usage
-- Enables rolling-median credit-per-exchange and wall-clock estimates
-- that drive self-updating pack/balance labels on the Billing page.
--
-- user_speech_seconds: seconds of user audio (STT audio length estimate)
-- iris_speech_seconds: seconds of Iris audio (TTS chars / ~15 chars/sec)
-- turn_wall_seconds:   wall-clock seconds from turn start to debit call
-- treatment:           weblab treatment path ('T1' = IrisConversationDO,
--                      'C' = legacy handleWebSocket handler)
--
-- All default-safe; existing rows pre-date timing and get 0/C.

ALTER TABLE turn_usage ADD COLUMN user_speech_seconds REAL NOT NULL DEFAULT 0;
ALTER TABLE turn_usage ADD COLUMN iris_speech_seconds  REAL NOT NULL DEFAULT 0;
ALTER TABLE turn_usage ADD COLUMN turn_wall_seconds    REAL NOT NULL DEFAULT 0;
ALTER TABLE turn_usage ADD COLUMN treatment            TEXT NOT NULL DEFAULT 'C';

CREATE INDEX IF NOT EXISTS idx_turn_usage_treatment
  ON turn_usage(treatment, created_at DESC);
