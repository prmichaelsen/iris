-- Weblab: iris-character-scenes feature gate.
--
-- Gates the character-scene widget and show_scene tool behind a feature flag.
-- Starts 'off' (all users get default_treatment='control').
-- Enable for specific users via email_override at /admin/weblabs.
-- Launch via rollout when ready for general availability.

INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-character-scenes',
  'Character scenes: recurring cast (Lena, Max, Sophie) for multi-voice example conversations',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-character-scenes', 'control', 0),
  ('iris-character-scenes', 'T1', 10000);
