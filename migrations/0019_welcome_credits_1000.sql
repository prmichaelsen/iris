-- Migration 0019: Top-up welcome credits to 1,000 per user.
-- Originator decision 2026-12-03: welcome grant is 1,000 credits (~50 min).
-- Migration 0018 granted 500. This migration is idempotent:
--   - Users with the original 500-credit welcome grant get +500 more
--     (ledger id welcome_topup_<user_id> prevents double-grant).
--   - Users who somehow received no welcome grant get the full 1,000
--     (via the existing welcome_<user_id> INSERT OR IGNORE in 0018, plus
--     the topup here; the topup fires for all users who lack welcome_topup_).
-- New signups receive 1,000 credits directly from grantWelcomeCredits()
-- in worker/billing.ts (updated same commit) so no topup is needed for them.

INSERT OR IGNORE INTO credit_ledger (id, user_id, type, credits, source, created_at)
SELECT
  'welcome_topup_' || id,
  id,
  'grant',
  500,
  'welcome',
  created_at
FROM users
WHERE id NOT IN (
  SELECT user_id FROM credit_ledger WHERE source = 'welcome' AND id LIKE 'welcome_topup_%'
);
