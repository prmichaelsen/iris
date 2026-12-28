-- @scry.entry
-- id: code.iris-ai-consent-migration~a3021c66
-- kind: code
-- status: active
-- weight: 0.6
-- tags: ["topic:iris", "iris", "topic:consent", "consent", "topic:migration", "migration", "topic:apple", "apple"]
-- summary: >
--   Migration 0096: users.ai_consent_version and ai_consent_at hold the current AI data-sharing acceptance per user; ai_consent_log is the append-only record of every accept and decline. Also: Apple 5.1.2(i), A3, consent timestamp, consent version.
-- rationale: >
--   Apple 5.1.2(i) needs a stored, versioned acceptance with a time; the log keeps the evidence when a later version replaces the stored one.
-- applies: >
--   applying iris migrations, checking where consent is stored, auditing AI sharing acceptances
-- seeded_questions:
--   - "Where does iris store AI consent?"
--   - "ai_consent_log migration 0096"
-- @scry.entry.end
-- A3 (Apple 5.1.2(i)): explicit consent before voice and typed text go
-- to third-party AI. Current state on users (fast read on every connect);
-- every decision also appended to ai_consent_log for the audit record.
-- No SQL-level transaction: wrangler wraps the file (D1 rejects BEGIN).
ALTER TABLE users ADD COLUMN ai_consent_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN ai_consent_at TEXT;

CREATE TABLE IF NOT EXISTS ai_consent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('accept', 'decline')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ai_consent_log_user ON ai_consent_log (user_id, created_at);
