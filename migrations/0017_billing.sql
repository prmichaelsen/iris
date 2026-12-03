-- Migration 0017: Billing tables
-- turn_usage, credit_lots, credit_ledger

-- one row per conversation turn — usage metering
CREATE TABLE IF NOT EXISTS turn_usage (
  id                          TEXT PRIMARY KEY,
  user_id                     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_id             TEXT,
  language                    TEXT,
  claude_model                TEXT,
  claude_input_tokens         INTEGER NOT NULL DEFAULT 0,
  claude_output_tokens        INTEGER NOT NULL DEFAULT 0,
  tts_chars                   INTEGER NOT NULL DEFAULT 0,
  tts_model                   TEXT,
  stt_seconds                 REAL    NOT NULL DEFAULT 0,
  stt_model                   TEXT,
  provider_cost_microdollars  INTEGER NOT NULL DEFAULT 0,
  credits_charged             INTEGER NOT NULL DEFAULT 0,
  created_at                  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_turn_usage_user ON turn_usage(user_id, created_at DESC);

-- purchased lots — for 12-month refund tracking (non-refundable grants not stored here)
CREATE TABLE IF NOT EXISTS credit_lots (
  id                        TEXT PRIMARY KEY,
  user_id                   TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source                    TEXT    NOT NULL
    CHECK(source IN ('pack_1000','pack_2500','pack_5000','custom')),
  stripe_payment_intent_id  TEXT    NOT NULL UNIQUE,
  amount_credits            INTEGER NOT NULL,
  remaining_credits         INTEGER NOT NULL,
  purchased_at              INTEGER NOT NULL,
  refunded_at               INTEGER,
  created_at                INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_lots_user ON credit_lots(user_id, purchased_at ASC);
CREATE INDEX IF NOT EXISTS idx_credit_lots_refund
  ON credit_lots(user_id, purchased_at)
  WHERE refunded_at IS NULL AND remaining_credits > 0;

-- append-only record of all balance changes
CREATE TABLE IF NOT EXISTS credit_ledger (
  id                        TEXT    PRIMARY KEY,
  user_id                   TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type                      TEXT    NOT NULL
    CHECK(type IN ('grant','topup','debit','refund')),
  credits                   INTEGER NOT NULL,  -- positive = added, negative = spent
  source                    TEXT    NOT NULL,
    -- 'welcome' | 'promo' | 'pack_1000' | 'pack_2500' | 'pack_5000'
    -- | 'custom' | 'turn' | 'refund_12mo'
  lot_id                    TEXT    REFERENCES credit_lots(id),
  stripe_payment_intent_id  TEXT,
  conversation_id           TEXT,
  created_at                INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user
  ON credit_ledger(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_ledger_pi
  ON credit_ledger(stripe_payment_intent_id)
  WHERE stripe_payment_intent_id IS NOT NULL;
