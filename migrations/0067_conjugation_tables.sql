-- Conjugation table cache: stores pre-generated verb forms by infinitive.
-- Generated via Haiku on first use, then served from cache.
CREATE TABLE IF NOT EXISTS conjugation_tables (
  id TEXT PRIMARY KEY,
  infinitive TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'deu',
  tense TEXT NOT NULL DEFAULT 'present',
  forms_json TEXT NOT NULL, -- JSON object with 6 person keys
  english TEXT,             -- English gloss for the infinitive
  generated_at INTEGER NOT NULL,
  UNIQUE(infinitive, language, tense)
);

CREATE INDEX IF NOT EXISTS idx_conjugation_infinitive
  ON conjugation_tables(infinitive, language, tense);
