-- iris-multi-language weblab gate.
-- Controls whether multi-language support is visible in the UI and
-- honoured on the server.  Default control = off (German only);
-- T1 = multi-language enabled.  Originates 2026-12-11.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-multi-language',
  'Multi-language mode: show language picker and use stored target language',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-multi-language', 'control', 0),
  ('iris-multi-language', 'T1', 10000);
