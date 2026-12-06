-- Add second example sentence pair to word_definitions.
-- Needed by WordStudyView which shows two examples per word.
-- Both columns are nullable — existing rows continue to work;
-- new Claude lookups will populate both pairs.

ALTER TABLE word_definitions ADD COLUMN example_de_2 TEXT;
ALTER TABLE word_definitions ADD COLUMN example_en_2 TEXT;
