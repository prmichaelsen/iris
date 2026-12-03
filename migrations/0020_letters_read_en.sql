-- Mark pen pal letters as read and cache English translations.
-- read_at: set when the user opens a letter, enables unread-dot tracking.
-- content_en: English translation cached after first "Show English" request.

ALTER TABLE pen_pal_letters ADD COLUMN read_at TEXT;
ALTER TABLE pen_pal_letters ADD COLUMN content_en TEXT;

CREATE INDEX IF NOT EXISTS idx_pen_pal_letters_unread
  ON pen_pal_letters(user_id, read_at);
