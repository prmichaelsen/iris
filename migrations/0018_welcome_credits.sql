-- Migration 0018: Welcome credits for existing users
-- Grant 500 credits to every user that has not yet received a welcome grant.
-- New users receive the welcome grant at signup time (see worker/billing.ts).

INSERT OR IGNORE INTO credit_ledger (id, user_id, type, credits, source, created_at)
SELECT
  'welcome_' || id,
  id,
  'grant',
  500,
  'welcome',
  created_at
FROM users
WHERE id NOT IN (
  SELECT user_id FROM credit_ledger WHERE source = 'welcome'
);
