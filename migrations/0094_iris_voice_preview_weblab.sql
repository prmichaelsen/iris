-- Weblab: iris-voice-preview gate (Settings > Play sample button).
-- The Settings page and speaking speed control are on for every user and no
-- longer use a weblab (iris-settings is retired: its row stays for the
-- record, nothing reads it). Only the voice preview, which was the broken
-- part, stays gated here.
-- Starts 'off' (everyone gets control: Play sample hidden). Every account
-- that has an active iris-settings email override gets the same pin here.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-voice-preview',
  'Settings: Play sample voice preview button',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-voice-preview', 'control', 0),
  ('iris-voice-preview', 'T1', 10000);

INSERT INTO weblab_email_overrides (feature_key, email, treatment, created_by)
SELECT 'iris-voice-preview', email, treatment, 'migration-0094'
FROM weblab_email_overrides
WHERE feature_key = 'iris-settings' AND revoked_at IS NULL;
