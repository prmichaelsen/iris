-- Weblab: iris-gemini-live gate, and the spend ledger for Gemini Live calls.
--
-- T1 runs live-mode voice turns on Gemini Live end to end: Gemini hears the
-- learner, writes the reply, and speaks it. Control keeps today's path
-- (ElevenLabs speech to text, Claude, ElevenLabs text to speech).
-- Starts 'off' (everyone gets control). The originator's account is
-- enabled by an email override, not by ramp.

INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-gemini-live',
  'Live voice turns on Gemini Live end to end (originator-only test)',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-gemini-live', 'control', 0),
  ('iris-gemini-live', 'T1', 10000);

-- One row per usageMetadata block Gemini sends; est_usd is the paid-tier
-- estimate (high reading). The worker refuses a new call once the sum
-- reaches IRIS_GEMINI_LIVE_CAP_USD (default 10).
CREATE TABLE IF NOT EXISTS gemini_live_usage (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL,
  prompt_tokens   INTEGER NOT NULL DEFAULT 0,
  response_tokens INTEGER NOT NULL DEFAULT 0,
  est_usd         REAL NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gemini_live_usage_created ON gemini_live_usage(created_at);
