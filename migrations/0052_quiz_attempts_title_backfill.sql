-- Backfill quiz titles from topic for quizzes that predate automatic title
-- generation (before 2026-12-06). New quizzes already receive Haiku-generated
-- short titles stored in the title column. Old quizzes get the raw topic text,
-- truncated at 30 characters, as a best-effort display title.

UPDATE quiz_attempts
SET title = CASE
  WHEN LENGTH(topic) <= 30 THEN topic
  ELSE SUBSTR(topic, 1, 29) || '…'
END
WHERE title IS NULL AND topic IS NOT NULL;
