-- Weblab: iris-speaking-speed gate (Settings > Speaking speed, with its
-- Play sample button). The Settings page and its Text-only switch stay on
-- for every user. Replaces iris-voice-preview, which is retired: its rows
-- stay for the record, nothing reads it.
-- Starts 'off' (everyone gets control: no speed section, default speed).
-- Every account with an active iris-voice-preview T1 pin gets the same pin.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-speaking-speed',
  'Settings: speaking speed control and Play sample',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-speaking-speed', 'control', 0),
  ('iris-speaking-speed', 'T1', 10000);

INSERT INTO weblab_email_overrides (feature_key, email, treatment, created_by)
SELECT 'iris-speaking-speed', email, treatment, 'migration-0095'
FROM weblab_email_overrides
WHERE feature_key = 'iris-voice-preview' AND treatment = 'T1' AND revoked_at IS NULL;
