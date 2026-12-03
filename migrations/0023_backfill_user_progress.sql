-- Backfill user_progress and user_points for all existing users who lack rows.
-- Uses INSERT OR IGNORE so it is fully idempotent — safe to run multiple times.

INSERT OR IGNORE INTO user_progress (user_id, level, xp_current, xp_to_next_level)
SELECT id, 1, 0, 100
FROM users
WHERE id NOT IN (SELECT user_id FROM user_progress);

INSERT OR IGNORE INTO user_points (user_id, total_earned, current_balance)
SELECT id, 0, 0
FROM users
WHERE id NOT IN (SELECT user_id FROM user_points);
