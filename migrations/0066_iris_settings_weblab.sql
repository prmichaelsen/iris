-- Weblab: iris-settings feature gate.
-- Gates the Settings page (speaking speed + TTS preview) behind a feature
-- flag so a broken settings experience is never visible to all users.
-- Starts 'off' (all users get default_treatment='control', i.e. hidden).
-- Enable for specific users via email_override; launch via rollout when fixed.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-settings',
  'Settings page (speaking speed, TTS preview)',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-settings', 'control', 0),
  ('iris-settings', 'T1', 10000);
