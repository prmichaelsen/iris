-- migration 0054: add display_lemma column to word_definitions
--
-- Purpose: separate the lookup key (lemma, always lowercase) from the
-- display form (display_lemma, correctly-cased for the target language).
-- German nouns must be capitalised; other parts of speech stay as written.
--
-- Existing rows: for German entries that have an article (meaning they are
-- nouns), capitalise the first character. All other rows get display_lemma
-- set to NULL, which the application treats as "fall back to lemma".
--
-- New rows written by the application after this migration store the
-- correctly-cased form in display_lemma; the lemma column keeps the
-- lowercase cache key so the UNIQUE index on (lemma, target_lang_code)
-- continues to prevent duplicate entries.

ALTER TABLE word_definitions ADD COLUMN display_lemma TEXT;

-- Back-fill: German nouns (article IS NOT NULL) → capitalise first letter.
UPDATE word_definitions
SET    display_lemma = upper(substr(lemma, 1, 1)) || substr(lemma, 2)
WHERE  target_lang_code = 'de'
  AND  article IS NOT NULL
  AND  length(lemma) > 0;
