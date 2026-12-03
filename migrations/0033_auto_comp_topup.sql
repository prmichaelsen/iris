-- Migration 0033: Per-account automatic complimentary top-up flag
-- Adds auto_comp_topup to users. When set, the billing layer grants
-- 2,500 comp credits whenever the user's balance drops below 500.

ALTER TABLE users ADD COLUMN auto_comp_topup INTEGER NOT NULL DEFAULT 0;
