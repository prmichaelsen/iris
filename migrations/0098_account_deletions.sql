-- 0098: audit row for each account deletion (no personal data beyond the
-- pseudonymous user id). design.iris-user-facts-memory section 10.2.
CREATE TABLE IF NOT EXISTS account_deletions (
  user_id      TEXT PRIMARY KEY,
  requested_at INTEGER NOT NULL,
  completed_at INTEGER NOT NULL
);
