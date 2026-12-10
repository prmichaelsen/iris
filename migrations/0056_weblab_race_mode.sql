-- Weblab: seed the iris-race-mode feature.
-- Race mode: timed activity where the learner races against ghost opponents.
-- Starts in 'off' state; phase 1 uses ghost runs (stored question sequences).
-- Gated per originator decision 2026-12-10.
INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-race-mode',
  'Race mode: timed activity with ghost-run opponents',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-race-mode', 'control', 0),
  ('iris-race-mode', 'T1', 10000);
