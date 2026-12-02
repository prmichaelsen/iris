-- Quiz attempt storage for the Progress UI.
-- Records each quiz session and individual answers so a user
-- can review past tests in the upcoming Progress page.

CREATE TABLE quiz_attempts (
  id            TEXT    PRIMARY KEY,
  user_id       TEXT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language      TEXT    NOT NULL,
  source        TEXT    NOT NULL DEFAULT 'generate_quiz',
  topic         TEXT,                      -- topicHint passed to generate_quiz
  cefr_level    TEXT,                      -- nullable; from quiz invocation
  started_at    INTEGER NOT NULL,          -- unix seconds: when widget was sent
  completed_at  INTEGER NOT NULL,          -- unix seconds: when answers were received
  score_correct INTEGER NOT NULL DEFAULT 0,
  score_total   INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE INDEX idx_quiz_attempts_user_lang
  ON quiz_attempts(user_id, language, completed_at DESC);

-- Individual answer rows, one per question per attempt
CREATE TABLE quiz_answers (
  id             TEXT    PRIMARY KEY,
  attempt_id     TEXT    NOT NULL REFERENCES quiz_attempts(id) ON DELETE CASCADE,
  question_index INTEGER NOT NULL,
  prompt         TEXT    NOT NULL,  -- display text of the question
  expected       TEXT    NOT NULL,  -- correct answer text
  user_answer    TEXT,              -- what the user typed/selected (NULL = skipped)
  correct        INTEGER NOT NULL DEFAULT 0,  -- 0/1 boolean
  lemma          TEXT,              -- target_lemma from the quiz item, if any
  answered_at    INTEGER NOT NULL
);

CREATE INDEX idx_quiz_answers_attempt
  ON quiz_answers(attempt_id, question_index);
