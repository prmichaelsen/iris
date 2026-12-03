-- Password reset tokens for the forgot-password flow.
-- Tokens are stored as bcrypt hashes; the plaintext is emailed to the user.
CREATE TABLE password_reset_tokens (
  id         TEXT    PRIMARY KEY,
  user_id    TEXT    NOT NULL,
  token_hash TEXT    NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE INDEX idx_prt_token  ON password_reset_tokens(token_hash);
CREATE INDEX idx_prt_user   ON password_reset_tokens(user_id);
