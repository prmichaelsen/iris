-- Migration 0061: add UNIQUE(user_id, quest_id) to user_quests
-- Deduplicates existing rows first (keep the earliest completed_at per pair),
-- then adds the unique index so the INSERT ... ON CONFLICT DO NOTHING
-- in quests.ts correctly prevents double-completion.

-- Step 1: delete duplicates — keep the row with the smallest completed_at
-- (earliest completion) for each (user_id, quest_id) pair.
DELETE FROM user_quests
WHERE id NOT IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY user_id, quest_id
             ORDER BY COALESCE(completed_at, '9999') ASC
           ) AS rn
    FROM user_quests
  ) ranked
  WHERE rn = 1
);

-- Step 2: add the unique index so future INSERTs conflict-deduplicate.
CREATE UNIQUE INDEX IF NOT EXISTS uq_user_quests_user_quest
  ON user_quests (user_id, quest_id);
