-- 0099: the UUID that binds an Apple in-app purchase to its account
-- (design.iris-apple-iap~480d5261). Passed to Apple as appAccountToken.
ALTER TABLE users ADD COLUMN apple_account_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_apple_account_token
  ON users(apple_account_token) WHERE apple_account_token IS NOT NULL;
