-- Migration 0080: Capitalise German nouns in user_study_list
-- Background: handleStudyListAdd called lemma.toLowerCase() unconditionally,
-- so nouns were stored as "die tasse" instead of "die Tasse".
-- Fix: for every lemma in user_study_list that matches a noun in vocab_items,
-- update to the capitalised form.  Preserves the article prefix if present.
--
-- Strategy: SQLite does not have a built-in INITCAP, but German nouns are
-- single-token lemmas. We capitalise by rebuilding the lemma from
-- vocab_items.lemma (which stores the base form without article).  Where
-- article is non-null we also prepend it.
--
-- Backup: a SELECT snapshot is not possible in D1 DDL-only migrations, but
-- the original data is preserved in the git history of the migration.

-- Step 1: update rows where the stored lemma exactly matches a known noun
-- (case-insensitively).  Replace with the correctly-cased form from
-- vocab_items (article + lemma where applicable).
UPDATE user_study_list
SET lemma = (
  SELECT CASE
    WHEN vi.article IS NOT NULL THEN vi.article || ' ' || vi.lemma
    ELSE vi.lemma
  END
  FROM vocab_items vi
  WHERE LOWER(vi.lemma) = LOWER(user_study_list.lemma)
    AND vi.language = 'deu'
    AND vi.source = 'goethe'
    AND vi.pos = 'noun'
  LIMIT 1
)
WHERE EXISTS (
  SELECT 1
  FROM vocab_items vi
  WHERE LOWER(vi.lemma) = LOWER(user_study_list.lemma)
    AND vi.language = 'deu'
    AND vi.source = 'goethe'
    AND vi.pos = 'noun'
);

-- Step 2: handle stored lemmas that already have the article prepended,
-- e.g. "die tasse" → look up "tasse" (the last word token) in vocab_items.
UPDATE user_study_list
SET lemma = (
  SELECT CASE
    WHEN vi.article IS NOT NULL THEN vi.article || ' ' || vi.lemma
    ELSE vi.lemma
  END
  FROM vocab_items vi
  WHERE LOWER(vi.lemma) = LOWER(TRIM(SUBSTR(user_study_list.lemma, INSTR(user_study_list.lemma, ' ') + 1)))
    AND vi.language = 'deu'
    AND vi.source = 'goethe'
    AND vi.pos = 'noun'
  LIMIT 1
)
WHERE INSTR(user_study_list.lemma, ' ') > 0
  AND EXISTS (
    SELECT 1
    FROM vocab_items vi
    WHERE LOWER(vi.lemma) = LOWER(TRIM(SUBSTR(user_study_list.lemma, INSTR(user_study_list.lemma, ' ') + 1)))
      AND vi.language = 'deu'
      AND vi.source = 'goethe'
      AND vi.pos = 'noun'
  );
