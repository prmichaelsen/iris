-- User script display preference: native | romanized | both
-- Primary key (user_id, lang_code) — one preference per user per language.
CREATE TABLE user_script_preferences (
  user_id    TEXT NOT NULL,
  lang_code  TEXT NOT NULL,
  script_mode TEXT NOT NULL
    CHECK (script_mode IN ('native', 'romanized', 'both')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, lang_code)
);
