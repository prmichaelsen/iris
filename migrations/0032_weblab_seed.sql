-- Weblab v2: seed the iris-barge-in feature.
-- Barge-in allows users to interrupt Iris mid-speech.
-- Starts in 'off' state; test via email override.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-barge-in',
  'Barge-in: allow user to interrupt Iris mid-speech',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-barge-in', 'control', 0),
  ('iris-barge-in', 'T1', 10000);
