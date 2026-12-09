-- 0058: tutorial — guided first-session onboarding for new users
--
-- tutorial_memory: plain-English record of what parts of the tutorial
--   Iris has completed so far (~600-char soft cap; enforced by prompt).
-- tutorial_complete: 0 = new user, still in tutorial;
--   1 = tutorial done (or existing user, backfilled below).
--
-- Both columns live on the users row, so account deletion covers them
-- automatically (§10.3 of design.iris-user-facts-memory~8e5ea07a).

ALTER TABLE users ADD COLUMN tutorial_memory TEXT;
ALTER TABLE users ADD COLUMN tutorial_complete INTEGER NOT NULL DEFAULT 0;

-- Backfill: all existing users are marked as complete so only new
-- sign-ups (after this migration) get the tutorial.
UPDATE users SET tutorial_complete = 1;
