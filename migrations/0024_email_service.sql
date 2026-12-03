-- Email service support: i18n locale on users, email confirmation tokens.
--
-- ui_locale: the user's interface language for email (separate from the
--   language they are learning). Default 'en'. Used to pick the right
--   email catalog. Set at sign-up from Accept-Language; updateable later.
--
-- email_verified_at: unix timestamp when the user confirmed their email.
--   NULL = unconfirmed. Currently non-blocking (users can chat without
--   confirming), but gates future features (refunds, account export).
--
-- email_confirmation_tokens: one-use tokens for the sign-up confirmation
--   email. Same structure as password_reset_tokens.

ALTER TABLE users ADD COLUMN ui_locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;

CREATE TABLE email_confirmation_tokens (
  id         TEXT    PRIMARY KEY,
  user_id    TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,  -- 72 hours from creation
  used_at    INTEGER
);

CREATE INDEX idx_ect_token  ON email_confirmation_tokens(token_hash);
CREATE INDEX idx_ect_user   ON email_confirmation_tokens(user_id);
