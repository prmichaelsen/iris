-- Provider alert system: balance/quota monitoring and secret expiry tracking.
--
-- provider_alert_log: rate-limit emails to at most 1 per provider_key per
--   window (24h proactive, 1h reactive). provider_key examples:
--   'elevenlabs:low-balance', 'mandrill:quota',
--   'secret:MANDRILL_API_KEY', 'elevenlabs:reactive'
--
-- secret_expiries: registry of expiring secrets with rotation tracking.
--   rotated_at: set after successful rotation (stops reminders).
--   Seed: Mandrill key created 2026-12-03, expires 2027-12-03.

CREATE TABLE provider_alert_log (
  id           TEXT    PRIMARY KEY,
  provider_key TEXT    NOT NULL,
  kind         TEXT    NOT NULL,  -- 'proactive' | 'reactive'
  sent_at      INTEGER NOT NULL
);

CREATE INDEX idx_pal_key_sent ON provider_alert_log(provider_key, sent_at);

CREATE TABLE secret_expiries (
  name        TEXT    PRIMARY KEY,
  expires_at  INTEGER NOT NULL,  -- unix seconds
  rotated_at  INTEGER,           -- unix seconds; set after rotation
  notes       TEXT
);

-- Mandrill API key: created 2026-12-03T00:00:00Z, expires 2027-12-03T00:00:00Z.
-- expires_at = 1827792000 (unix timestamp for 2027-12-03T00:00:00Z)
INSERT INTO secret_expiries (name, expires_at, notes) VALUES (
  'MANDRILL_API_KEY',
  1827792000,
  'Created 2026-12-03. Rotate: (1) create new key in Mandrill UI (Settings -> API Keys, 1-year expiry), (2) run: scripts/rotate-secret.ts MANDRILL_API_KEY --expires <YYYY-MM-DD>.'
);
