-- Add lang_code to conversations so each chat is scoped to one language.
-- One ongoing chat per user per language; lang_code is fixed at creation.
ALTER TABLE conversations ADD COLUMN lang_code TEXT;

-- Assign existing conversations to the user's current target language.
-- Users who already have a target language set will have their conversation(s)
-- tagged with it. If a user has multiple conversations and the same lang_code
-- ends up on more than one, getOrCreateConversationForLanguage uses
-- ORDER BY updated_at DESC LIMIT 1 — so only the most recent is "the" chat.
UPDATE conversations
SET lang_code = (
  SELECT target_lang_code FROM users WHERE users.id = conversations.user_id
)
WHERE lang_code IS NULL;

CREATE INDEX idx_conversations_user_lang ON conversations(user_id, lang_code, updated_at DESC);
