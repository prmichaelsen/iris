-- CC BY-SA 4.0 — Wiktionary-derived inflection data, kept in a separate table.
-- Attribution: "Inflection data: Wiktionary contributors, via kaikki.org (CC BY-SA 4.0).
--               https://kaikki.org/dewiktionary/rawdata.html"
--
-- Columns:
--   lemma      — normalized lowercase word (or capitalized noun, e.g. "fahren", "Tüte")
--   lang_code  — ISO 639-1 language code, default 'de'
--   pos        — part of speech: 'verb' | 'noun' | 'adj'
--   forms_json — JSON: { pos, tabs: [{name, rows:[{label,form}], tip}], tags:[{text,warn}] }
--   source     — 'kaikki' | 'claude_generated'
--   created_at — unix seconds

CREATE TABLE IF NOT EXISTS word_forms_wikt (
  lemma      TEXT    NOT NULL,
  lang_code  TEXT    NOT NULL DEFAULT 'de',
  pos        TEXT    NOT NULL,
  forms_json TEXT    NOT NULL,
  source     TEXT    NOT NULL DEFAULT 'claude_generated',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (lemma, lang_code)
);

CREATE INDEX IF NOT EXISTS idx_word_forms_wikt_lemma
  ON word_forms_wikt (lemma);
