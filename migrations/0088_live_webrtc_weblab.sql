-- Weblab: iris-live-webrtc spike gate (design.iris-live-webrtc~dd89c0cf).
--
-- T1 swaps live mode's audio transport: ElevenLabs ConvAI over WebRTC
-- (turn-taking, echo cancellation, TTS) with the Worker as the agent's
-- custom LLM. Control keeps today's DO WebSocket live mode.
-- Starts 'off' (everyone gets control). The originator's account is
-- enabled by an email override, not by ramp.

INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-live-webrtc',
  'Live mode over ElevenLabs WebRTC with Iris as custom LLM (spike)',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-live-webrtc', 'control', 0),
  ('iris-live-webrtc', 'T1', 10000);
