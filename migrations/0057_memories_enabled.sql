-- 0057: memories_enabled — per-user control for iris memory feature
-- Design: design.iris-user-facts-memory~8e5ea07a
--
-- When memories_enabled = 0, iris skips fact extraction AND fact injection
-- for that user. Turning it off does NOT delete facts; they persist until
-- the user explicitly deletes them.

ALTER TABLE users ADD COLUMN memories_enabled INTEGER NOT NULL DEFAULT 1;
