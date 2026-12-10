-- Migration 0063: add digested_at to feedback table
-- Rows where digested_at IS NULL are included in the next daily digest.
-- digested_at is set (to unix epoch seconds) only after Mandrill accepts
-- the send. A transport failure leaves rows undigested so they carry forward.

ALTER TABLE feedback ADD COLUMN digested_at INTEGER;
