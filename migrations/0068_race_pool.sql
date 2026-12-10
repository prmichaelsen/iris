-- Race pool: races and their questions.
-- Phase 1: static races, one standard 25-question A1→B2 set, solo vs ghosts.
-- Migration 0068. Gate: iris-race-mode weblab (migration 0056).

CREATE TABLE IF NOT EXISTS races (
  id           TEXT NOT NULL PRIMARY KEY,
  title        TEXT NOT NULL,
  difficulty   TEXT NOT NULL DEFAULT 'A1-B2',
  question_count INTEGER NOT NULL DEFAULT 25,
  created_at   INTEGER NOT NULL
);

-- race_questions stores questions in a fixed rising-difficulty order.
-- options is a JSON array of exactly 4 strings.
-- correct_index is 0-3 in the original (unshuffled) options array.
CREATE TABLE IF NOT EXISTS race_questions (
  id            TEXT NOT NULL PRIMARY KEY,
  race_id       TEXT NOT NULL REFERENCES races(id) ON DELETE CASCADE,
  position      INTEGER NOT NULL, -- 0-indexed, fixed for everyone
  prompt        TEXT NOT NULL,
  options       TEXT NOT NULL,    -- JSON array of 4 strings
  correct_index INTEGER NOT NULL, -- 0-3
  cefr_level    TEXT NOT NULL,    -- A1 | A2 | B1 | B2
  UNIQUE(race_id, position)
);

CREATE INDEX IF NOT EXISTS race_questions_race_idx
  ON race_questions(race_id, position);

-- Seed race: 25 questions rising A1 → B2.
-- Questions curated from the iris-race-mode approved mock (commit 710e27a).
INSERT INTO races (id, title, difficulty, question_count, created_at)
VALUES ('race-de-001', 'German Sprint', 'A1-B2', 25, 1733868000);

INSERT INTO race_questions (id, race_id, position, prompt, options, correct_index, cefr_level) VALUES
  ('rq-de-001-00', 'race-de-001',  0, 'What does „der Hund" mean?',                                              '["the dog","the cat","the house","the bread"]',         0, 'A1'),
  ('rq-de-001-01', 'race-de-001',  1, 'What does „das Wasser" mean?',                                           '["the wine","the milk","the water","the juice"]',        2, 'A1'),
  ('rq-de-001-02', 'race-de-001',  2, 'Which article for ___ Frau?',                                            '["der","die","das","den"]',                              1, 'A1'),
  ('rq-de-001-03', 'race-de-001',  3, 'What does „gestern" mean?',                                              '["today","tomorrow","yesterday","always"]',              2, 'A1'),
  ('rq-de-001-04', 'race-de-001',  4, 'Ich ___ aus Berlin.',                                                    '["bin","bist","ist","sind"]',                            0, 'A1'),
  ('rq-de-001-05', 'race-de-001',  5, 'What does „die Wohnung" mean?',                                          '["the flat","the street","the garden","the kitchen"]',   0, 'A2'),
  ('rq-de-001-06', 'race-de-001',  6, 'What does „langsam" mean?',                                              '["loud","slowly","early","quickly"]',                    1, 'A2'),
  ('rq-de-001-07', 'race-de-001',  7, 'What does „der Schlüssel" mean?',                                        '["the key","the door","the lock","the window"]',         0, 'A2'),
  ('rq-de-001-08', 'race-de-001',  8, 'What does „vielleicht" mean?',                                           '["certainly","never","maybe","already"]',                2, 'A2'),
  ('rq-de-001-09', 'race-de-001',  9, 'What does „die Rechnung" mean?',                                         '["the receipt","the bill","the menu","the tip"]',        1, 'A2'),
  ('rq-de-001-10', 'race-de-001', 10, 'Wir haben gestern Pizza ___.',                                           '["gegessen","geessen","gegesst","essen"]',               0, 'B1'),
  ('rq-de-001-11', 'race-de-001', 11, 'Er wartet ___ den Zug.',                                                 '["für","auf","an","mit"]',                               1, 'B1'),
  ('rq-de-001-12', 'race-de-001', 12, 'What does „die Erfahrung" mean?',                                        '["the experience","the education","the explanation","the exception"]', 0, 'B1'),
  ('rq-de-001-13', 'race-de-001', 13, 'What does „unterschreiben" mean?',                                       '["to underline","to sign","to describe","to interrupt"]', 1, 'B1'),
  ('rq-de-001-14', 'race-de-001', 14, 'What does „die Voraussetzung" mean?',                                    '["the prediction","the requirement","the presentation","the precaution"]', 1, 'B1'),
  ('rq-de-001-15', 'race-de-001', 15, 'Wenn ich Zeit ___, würde ich kommen.',                                   '["habe","hätte","hatte","haben"]',                       1, 'B1'),
  ('rq-de-001-16', 'race-de-001', 16, 'Trotz ___ Regens gingen wir spazieren.',                                 '["der","den","des","dem"]',                              2, 'B2'),
  ('rq-de-001-17', 'race-de-001', 17, 'Er tut so, als ___ er nichts gewusst.',                                  '["hat","hätte","habe","hatte"]',                         1, 'B2'),
  ('rq-de-001-18', 'race-de-001', 18, 'What does „beiläufig" mean?',                                            '["casually","accordingly","completely","reluctantly"]',  0, 'B2'),
  ('rq-de-001-19', 'race-de-001', 19, 'What does „die Nachhaltigkeit" mean?',                                   '["sustainability","aftermath","neighbourhood","negligence"]', 0, 'B2'),
  ('rq-de-001-20', 'race-de-001', 20, '___ des schlechten Wetters fand das Spiel statt.',                       '["Wegen","Trotz","Während","Statt"]',                    1, 'B2'),
  ('rq-de-001-21', 'race-de-001', 21, 'Das Buch, ___ Autor ich kenne, ist neu.',                                '["dessen","deren","dem","den"]',                         0, 'B2'),
  ('rq-de-001-22', 'race-de-001', 22, 'Kaum ___ er angekommen, rief er an.',                                    '["war","ist","hatte","wäre"]',                           0, 'B2'),
  ('rq-de-001-23', 'race-de-001', 23, 'What does „zögern" mean?',                                               '["to hesitate","to pull","to grow","to count"]',         0, 'B2'),
  ('rq-de-001-24', 'race-de-001', 24, 'What does „ausgerechnet" mean?',                                         '["of all things","calculated out","exceptionally","entirely"]', 0, 'B2');
