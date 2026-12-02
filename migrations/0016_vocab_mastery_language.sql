-- Add `language` to vocab_mastery PRIMARY KEY to prevent cross-language
-- lemma collisions. Without this, lemmas that share a spelling across
-- languages (e.g. German "die" / English "die", French "pain" / English
-- "pain", German "Rat" / English "rat") would mix mastery stats.
--
-- Finding: vocab_mastery is defined in migration 0008 but has never been
-- written to by any production code path. The only spaced-repetition
-- updates go through user_vocab_progress (migration 0003). The backfill
-- INSERT below is included for correctness but will copy zero rows on any
-- live instance.

CREATE TABLE vocab_mastery_v2 (
  user_id              TEXT NOT NULL,
  language             TEXT NOT NULL,
  lemma                TEXT NOT NULL,
  accuracy_rate        REAL NOT NULL DEFAULT 0.0,
  consistency_score    REAL NOT NULL DEFAULT 0.0,
  retention_strength   REAL NOT NULL DEFAULT 0.0,
  speed_fluency        REAL NOT NULL DEFAULT 0.0,
  context_breadth      REAL NOT NULL DEFAULT 0.0,
  recency_decay_factor REAL NOT NULL DEFAULT 1.0,
  trend_multiplier     REAL NOT NULL DEFAULT 1.0,
  mastery_level        REAL NOT NULL DEFAULT 0.0,
  last_seen_at         TEXT NOT NULL DEFAULT (datetime('now')),
  first_seen_at        TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, language, lemma),
  FOREIGN KEY (user_id) REFERENCES user_progress(user_id)
);

-- Backfill: treat existing rows as German, the only language iris
-- supported when this table was first introduced.
INSERT INTO vocab_mastery_v2 (
  user_id, language, lemma,
  accuracy_rate, consistency_score, retention_strength,
  speed_fluency, context_breadth, recency_decay_factor,
  trend_multiplier, mastery_level, last_seen_at, first_seen_at
)
SELECT
  user_id, 'deu', lemma,
  accuracy_rate, consistency_score, retention_strength,
  speed_fluency, context_breadth, recency_decay_factor,
  trend_multiplier, mastery_level, last_seen_at, first_seen_at
FROM vocab_mastery;

DROP TABLE vocab_mastery;
ALTER TABLE vocab_mastery_v2 RENAME TO vocab_mastery;

-- Rebuild indexes to include the new language dimension
DROP INDEX IF EXISTS idx_vocab_mastery_mastery;
DROP INDEX IF EXISTS idx_vocab_mastery_last_seen;
CREATE INDEX idx_vocab_mastery_mastery
  ON vocab_mastery(user_id, language, mastery_level);
CREATE INDEX idx_vocab_mastery_last_seen
  ON vocab_mastery(user_id, language, last_seen_at);
