-- ================================================================
-- Migration 0051: Goethe vocabulary chapters — A1, A2, B1
-- All chapters staged as is_published=0.
-- Replaces the failed 0050 (A1-only) attempt.
--
-- PDFs used:
--   A1: Goethe SD1 Wortliste (SD1_Wortliste_02.pdf)
--       Goethe Fit1 Wortliste (Fit1_Wortliste.pdf)
--   A2: Goethe-Zertifikat A2 Wortliste
--   B1: Goethe-Zertifikat B1 Wortliste (Zertifikat_B1_Wortliste.pdf)
-- ================================================================

-- Step 1: Remove old A1 staging (0050)
DELETE FROM lesson_vocab WHERE lesson_id IN
  (SELECT id FROM lessons WHERE source = 'goethe-a1');
DELETE FROM lessons WHERE source = 'goethe-a1';

-- Remove any prior redo attempts
DELETE FROM lesson_vocab WHERE lesson_id IN
  (SELECT id FROM lessons WHERE source LIKE 'goethe-chapters-%');
DELETE FROM lessons WHERE source LIKE 'goethe-chapters-%';

-- Step 2: Insert missing Wortgruppen words (source='goethe-wortgruppe').
-- INSERT OR IGNORE skips words already in vocab_items.
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('eins', 'eins', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'one');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('zwei', 'zwei', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'two');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('drei', 'drei', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'three');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('vier', 'vier', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'four');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('fünf', 'fünf', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'five');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sechs', 'sechs', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'six');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sieben', 'sieben', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'seven');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('acht', 'acht', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'eight');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('neun', 'neun', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'nine');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('zehn', 'zehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'ten');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('elf', 'elf', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'eleven');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('zwölf', 'zwölf', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'twelve');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('dreizehn', 'dreizehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'thirteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('vierzehn', 'vierzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'fourteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('fünfzehn', 'fünfzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'fifteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sechzehn', 'sechzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'sixteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('siebzehn', 'siebzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'seventeen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('achtzehn', 'achtzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'eighteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('neunzehn', 'neunzehn', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'nineteen');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('zwanzig', 'zwanzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'twenty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('dreißig', 'dreißig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'thirty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('vierzig', 'vierzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'forty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('fünfzig', 'fünfzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'fifty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sechzig', 'sechzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'sixty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('siebzig', 'siebzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'seventy');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('achtzig', 'achtzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'eighty');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('neunzig', 'neunzig', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'ninety');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('hundert', 'hundert', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'hundred');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('tausend', 'tausend', 'num', 'deu', 'A1', 'goethe-wortgruppe', 'thousand');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('million', 'Million, -en', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'million');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('milliarde', 'Milliarde, -n', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'billion');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('montag', 'Montag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Monday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('dienstag', 'Dienstag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Tuesday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('mittwoch', 'Mittwoch, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Wednesday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('donnerstag', 'Donnerstag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Thursday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('freitag', 'Freitag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Friday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('samstag', 'Samstag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Saturday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sonnabend', 'Sonnabend, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Saturday (N. Germany)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sonntag', 'Sonntag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'Sunday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('wochentag', 'Wochentag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'weekday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('wochenende', 'Wochenende, -n', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'weekend');
-- (skipping 'morgen' A1 — already exists)
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('vormittag', 'Vormittag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'late morning');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('mittag', 'Mittag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'midday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('nachmittag', 'Nachmittag, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'afternoon');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('abend', 'Abend, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'evening');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('nacht', 'Nacht, Nächte', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'night');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('januar', 'Januar, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'January');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('februar', 'Februar, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'February');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('märz', 'März, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'March');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('april', 'April, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'April');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('mai', 'Mai, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'May');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('juni', 'Juni, -s', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'June');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('juli', 'Juli, -s', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'July');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('august', 'August, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'August');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('september', 'September, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'September');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('oktober', 'Oktober, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'October');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('november', 'November, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'November');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('dezember', 'Dezember, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'December');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('frühling', 'Frühling, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'spring');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('frühjahr', 'Frühjahr, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'spring (formal)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sommer', 'Sommer, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'summer');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('herbst', 'Herbst, -e', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'autumn');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('winter', 'Winter, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'winter');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('schwarz', 'schwarz', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'black');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('weiß', 'weiß', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'white');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('grau', 'grau', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'grey');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('rot', 'rot', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'red');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('blau', 'blau', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'blue');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('gelb', 'gelb', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'yellow');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('grün', 'grün', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'green');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('braun', 'braun', 'adj', 'deu', 'A1', 'goethe-wortgruppe', 'brown');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('norden', 'Norden', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'north');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('süden', 'Süden', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'south');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('westen', 'Westen', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'west');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('osten', 'Osten', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'east');
-- (skipping 'vater' A1 — already exists)
-- (skipping 'mutter' A1 — already exists)
-- (skipping 'bruder' A1 — already exists)
-- (skipping 'schwester' A1 — already exists)
-- (skipping 'großmutter' A1 — already exists)
-- (skipping 'großvater' A1 — already exists)
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('großeltern', 'Großeltern (pl.)', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'grandparents');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('tante', 'Tante, -n', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'aunt');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('onkel', 'Onkel, -', 'noun', 'deu', 'A1', 'goethe-wortgruppe', 'uncle');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('lila', 'lila', 'adj', 'deu', 'A2', 'goethe-wortgruppe', 'purple');
-- (skipping 'orange' A2 — already exists)
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('rosa', 'rosa', 'adj', 'deu', 'A2', 'goethe-wortgruppe', 'pink');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('mitternacht', 'Mitternacht', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'midnight');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('feiertag', 'Feiertag, -e', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'public holiday');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('werktag', 'Werktag, -e', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'working day');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('ledig', 'ledig', 'adj', 'deu', 'A2', 'goethe-wortgruppe', 'single (unmarried)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('verheiratet', 'verheiratet', 'adj', 'deu', 'A2', 'goethe-wortgruppe', 'married');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('geschieden', 'geschieden', 'adj', 'deu', 'A2', 'goethe-wortgruppe', 'divorced');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('sohn', 'Sohn, Söhne', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'son');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('tochter', 'Tochter, Töchter', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'daughter');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('enkel', 'Enkel, -', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'grandson');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('enkelin', 'Enkelin, -nen', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'granddaughter');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('cousin', 'Cousin, -s', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'cousin (m)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('cousine', 'Cousine, -n', 'noun', 'deu', 'A2', 'goethe-wortgruppe', 'cousin (f)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('affe', 'Affe, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'monkey');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bär', 'Bär, -en', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'bear');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('biene', 'Biene, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'bee');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('elefant', 'Elefant, -en', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'elephant');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('ente', 'Ente, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'duck');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('fliege', 'Fliege, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'fly');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('giraffe', 'Giraffe, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'giraffe');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('hase', 'Hase, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'hare');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('insekt', 'Insekt, -en', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'insect');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('krokodil', 'Krokodil, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'crocodile');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('löwe', 'Löwe, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'lion');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('mücke', 'Mücke, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'mosquito');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('pinguin', 'Pinguin, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'penguin');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('schaf', 'Schaf, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'sheep');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('schildkröte', 'Schildkröte, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'tortoise');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('schlange', 'Schlange, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'snake');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('schwein', 'Schwein, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'pig');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('demokratie', 'Demokratie, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'democracy');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bundeskanzler', 'Bundeskanzler, -', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'chancellor');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bundespräsident', 'Bundespräsident, -en', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'president');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bürgermeister', 'Bürgermeister, -', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'mayor');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('gemeinde', 'Gemeinde, -n', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'municipality');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('parlament', 'Parlament, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'parliament');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('partei', 'Partei, -en', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'party');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bundesland', 'Bundesland, -länder', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'federal state');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('bundestag', 'Bundestag', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'German parliament');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('kanton', 'Kanton, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'canton (Swiss)');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('violett', 'violett', 'adj', 'deu', 'B1', 'goethe-wortgruppe', 'violet');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('jahrzehnt', 'Jahrzehnt, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'decade');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('jahrhundert', 'Jahrhundert, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'century');
INSERT OR IGNORE INTO vocab_items (lemma, display, pos, language, cefr_level, source, gloss_en) VALUES ('jahrtausend', 'Jahrtausend, -e', 'noun', 'deu', 'B1', 'goethe-wortgruppe', 'millennium');


-- ── A1: 20 chapters, 678 words (catch-all: 41/678 = 6.0%) ──

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 1, 'Familienmitglieder', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=1),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (93,168,222,238,262,337,361,362,363,390,406,445,487,544,577,578,659,687,726,754,758,764);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 2, 'Farben', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=2),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (265,394);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 3, 'Himmelsrichtungen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=3),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (207,403,506,569,608,748);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 4, 'Länder und Nationalitäten', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=4),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (78,79,80,298,389,423,477);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 5, 'Maße und Gewichte', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=5),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (342,355,358,360,405,453,657,716);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 6, 'Tageszeiten', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=6),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (69,398,540);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 7, 'Währungen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=7),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (329);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 8, 'Zahlen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=8),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (116,146,427,521,523,558,565,765,795,811);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 9, 'Zeitangaben', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=9),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (32,34,84,101,111,178,191,192,193,224,234,242,243,302,339,348,416,428,474,478,479,496,533,538,545,548,560,561,574,602,642,646,647,675,686,691,692,710,719,742,776,828,829);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 10, 'Arbeit und Beruf', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=10),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (59,60,61,62,64,109,127,177,179,210,211,270,274,280,388,429,456,459,489,509,511,519,543,579,587,596,597,688,702,735,756,800);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 11, 'Dienstleistungen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=11),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (5,8,9,10,41,42,44,46,47,48,51,77,87,92,104,126,129,149,161,162,204,212,239,240,250,266,289,313,367,380,393,401,407,421,461,582,591,593,595,617,618,620,631,633,640,641,717,718,741,751,752,772,774);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 12, 'Einkaufen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=12),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (28,29,54,91,94,123,134,138,141,159,231,335,336,368,426,438,440,441,448,452,463,465,472,476,551,598,607,653,713,721,759,760,827);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 13, 'Erziehung und Bildung', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=13),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (36,39,52,53,75,82,110,119,120,154,169,171,172,215,227,248,249,261,272,279,291,292,364,387,424,446,450,468,470,473,490,494,495,537,581,586,599,601,621,629,652,654,656,697,698,707,708,709,720,722,723,750,755,763,773,808,815,825);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 14, 'Essen und Trinken', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=14),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (57,58,103,106,139,143,151,165,167,174,175,218,223,241,254,255,281,282,283,303,304,330,341,344,376,412,433,439,454,467,486,508,527,535,536,570,592,611,619,623,625,627,628,635,645,693,715,728,733,787,790,831);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 15, 'Freizeit und Unterhaltung', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=15),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (74,96,131,136,140,157,176,203,232,233,236,252,267,269,273,278,290,296,297,310,319,334,338,343,352,354,356,357,365,379,383,404,408,447,475,481,482,493,500,502,503,510,530,531,584,636,660,661,694,696,712,730,757,775,809,810,812,826,830,844);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 16, 'Person', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=16),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (16,19,24,43,55,63,72,83,88,107,118,121,122,132,133,150,155,158,160,184,187,188,190,194,200,201,202,245,246,247,251,256,263,264,277,293,299,300,309,312,315,316,317,318,328,340,346,353,369,374,375,382,391,396,397,413,414,430,431,432,443,444,449,462,464,471,483,485,492,497,499,501,515,517,518,522,524,541,542,549,554,564,583,605,624,626,632,637,649,663,666,668,673,674,676,677,678,679,680,700,703,711,729,734,745,747,771,781,785,788,789,793,797,798,814,824,840);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 17, 'Reisen und Verkehr', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=17),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3,4,6,37,38,49,86,89,90,97,99,100,163,173,213,214,235,257,258,259,260,284,285,286,287,288,305,323,331,332,351,377,381,410,435,455,457,480,507,529,532,580,585,588,600,604,612,613,614,615,630,665,705,706,714,724,740,753,779,791,792,816,819,820,836,841,842);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 18, 'Umwelt', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=18),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (108,156,206,209,276,411,520,609,610,634,662,690,699,794,799,813);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 19, 'Wohnen', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=19),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (40,56,68,71,76,81,95,102,137,152,180,186,205,219,220,221,230,237,311,378,384,395,399,434,466,469,488,498,504,525,526,534,572,573,606,644,651,685,704,725,727,732,761,762,822,823,832);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A1', 20, 'Kleine Wörter', 'goethe-chapters-a1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=20),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1,2,11,17,25,30,65,66,73,112,144,147,196,197,225,253,306,320,417,425,442,516,528,553,556,568,571,575,681,737,743,746,749,766,767,769,782,784,801,837,846);

-- ── A2: 25 chapters, 1400 words (catch-all: 123/1400 = 8.8%) ──

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 1, 'Familienmitglieder', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=1),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1036,1354,1433,1805,2115,2116);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 2, 'Familienstand', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=2),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1676,1718);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 3, 'Farben', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=3),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1208,1306,1440,1683,2107,2257,2694);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 4, 'Himmelsrichtungen', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=4),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1707,1926,2204,2670,2678);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 5, 'Jahreszeiten', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=5),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1777,2207,2208,2209,2318,2322,2323,2410,2411,2777,2778);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 6, 'Länder und Nationalitäten', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=6),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1002,1666,1750,1881,1883);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 7, 'Maße und Gewichte', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=7),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1159,1269,1309,1625,1628,1663,1973,1974,2001,2170,2349);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 8, 'Schulfächer', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=8),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1420,1593,2021,2431);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 9, 'Tageszeiten', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=9),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1534,2013);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 10, 'Währungen', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=10),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1570);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 11, 'Zahlen', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=11),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (1614,1951,1971,1984,2083,2084,2117,2234,2235,2648,2649,2746,2747,2766,2767,2811);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 12, 'Zeitangaben', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=12),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (907,908,1050,1241,1257,1260,1261,1365,1366,1379,1442,1500,1601,1699,1775,1776,1885,1911,1944,1952,1972,1998,1999,2010,2011,2035,2036,2420,2421,2565,2573,2574,2668,2669,2692,2736,2819,2848,2854);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 13, 'Alltagsleben', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=13),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (865,899,903,915,929,930,939,946,964,966,977,1003,1009,1044,1065,1066,1076,1078,1081,1097,1101,1123,1130,1132,1138,1140,1147,1148,1171,1178,1193,1234,1235,1236,1262,1263,1267,1270,1272,1297,1318,1320,1323,1340,1346,1352,1367,1368,1377,1378,1389,1390,1391,1429,1430,1445,1458,1459,1466,1475,1486,1497,1504,1514,1522,1532,1545,1546,1553,1563,1564,1608,1652,1705,1716,1721,1724,1728,1729,1747,1781,1790,1799,1810,1812,1817,1830,1840,1856,1868,1875,1877,1884,1886,1896,1897,1899,1903,1905,1908,1919,1922,1934,1936,1957,1976,2024,2038,2042,2050,2051,2057,2058,2060,2076,2096,2110,2122,2124,2132,2134,2145,2146,2147,2149,2153,2159,2173,2182,2212,2213,2242,2243,2254,2256,2260,2261,2270,2271,2277,2279,2280,2285,2286,2287,2296,2297,2298,2301,2306,2309,2319,2320,2324,2328,2333,2344,2359,2360,2375,2376,2379,2380,2386,2387,2388,2395,2396,2442,2446,2447,2457,2458,2465,2466,2473,2474,2475,2501,2502,2511,2512,2519,2520,2521,2530,2534,2535,2540,2541,2542,2544,2545,2553,2554,2557,2564,2581,2584,2598)
     OR v.id IN (2607,2617,2618,2619,2620,2631,2632,2635,2638,2639,2640,2645,2646,2654,2666,2667,2672,2674,2679,2683,2684,2697,2698,2709,2710,2712,2713,2734,2735,2751,2752,2755,2803,2805,2809,2817,2818,2826,2827,2829,2831,2832,2833,2850,2857,2865);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 14, 'Arbeit und Beruf', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=14),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (853,859,941,943,944,988,1026,1035,1037,1063,1067,1106,1112,1144,1146,1210,1219,1293,1469,1562,1696,1763,1764,1826,1853,1854,1871,1960,1996,2000,2162,2163,2164,2177,2438,2448,2449,2498,2499,2571,2572,2613,2614,2647,2753,2799,2800);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 15, 'Bildung und Schule', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=15),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (969,990,1068,1151,1169,1170,1174,1199,1200,1204,1205,1339,1341,1388,1396,1431,1447,1491,1492,1559,1575,1594,1637,1672,1802,1806,1874,1909,1910,2077,2139,2179,2180,2198,2199,2240,2273,2335,2336,2341,2342,2343,2351,2434,2453,2454,2469,2470,2471,2487,2488,2516,2559,2560,2568,2570,2589,2597,2621,2622,2643,2644,2772,2773,2780,2781,2828);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 16, 'Einkaufen', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=16),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (891,894,994,1033,1041,1058,1135,1149,1154,1186,1327,1374,1375,1376,1403,1473,1478,1479,1572,1591,1635,1686,1789,1791,1808,1846,1847,1870,1879,1900,1907,1921,1958,2165,2166,2174,2178,2181,2185,2186,2200,2201,2384,2415,2416,2452,2467,2468,2477,2495,2496,2513,2623,2624,2812,2813);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 17, 'Essen und Trinken', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=17),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (937,1038,1054,1152,1155,1168,1180,1183,1195,1197,1213,1214,1215,1224,1316,1355,1359,1414,1415,1463,1470,1474,1502,1503,1530,1536,1573,1578,1604,1610,1623,1646,1655,1677,1730,1773,1774,1787,1788,1823,1862,1863,1864,1927,1928,1979,1980,1983,1987,1997,2082,2091,2102,2103,2143,2155,2156,2171,2215,2236,2237,2238,2244,2263,2267,2268,2269,2275,2283,2312,2313,2325,2348,2426,2478,2481,2483,2494,2500,2508,2509,2526,2528,2548,2549,2550,2706,2733,2810,2839,2840,2847);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 18, 'Freizeit und Sport', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=18),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (867,975,989,997,1025,1053,1055,1059,1060,1220,1277,1291,1328,1329,1342,1343,1436,1453,1454,1518,1519,1588,1592,1606,1609,1715,1744,1746,1765,1807,1814,1842,1887,1893,1920,1932,1947,1956,2020,2044,2125,2130,2141,2194,2224,2225,2247,2249,2352,2353,2354,2391,2392,2397,2398,2414,2417,2422,2424,2427,2428,2429,2432,2433,2479,2480,2489,2490,2503,2504,2510,2515,2525,2536,2537,2538,2539,2592,2593,2595,2596,2658,2690,2691,2754,2782,2783,2815,2816,2838,2841);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 19, 'Gesellschaft', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=19),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (862,909,910,948,1056,1084,1095,1100,1113,1120,1175,1181,1237,1238,1239,1240,1245,1249,1250,1278,1279,1285,1286,1303,1344,1382,1384,1385,1386,1397,1398,1399,1400,1401,1402,1410,1411,1438,1448,1450,1460,1462,1499,1527,1528,1544,1554,1555,1569,1587,1612,1613,1617,1619,1621,1622,1629,1630,1665,1673,1682,1698,1719,1720,1749,1767,1768,1801,1809,1820,1827,1839,1866,1867,1872,1906,1913,1918,1929,1930,1978,2006,2007,2009,2029,2030,2066,2069,2071,2081,2089,2128,2129,2140,2154,2192,2202,2210,2228,2294,2295,2393,2394,2445,2451,2462,2463,2543,2611,2612,2615,2616,2629,2630,2676,2677,2685,2744,2745,2757,2775,2776,2824,2825);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 20, 'Gesundheit', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=20),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (938,1094,1392,1393,1394,1395,1464,1471,1472,1602,1603,1624,1731,1844,1848,1849,1851,1852,1941,1961,2016,2101,2195,2196,2250,2278,2315,2316,2347,2486,2529,2602,2603,2627,2628,2726,2814);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 21, 'Medien und Kommunikation', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=21),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (868,918,921,922,923,924,925,926,927,932,934,935,950,1000,1001,1019,1071,1073,1110,1114,1117,1153,1165,1176,1189,1190,1216,1217,1218,1222,1223,1247,1255,1300,1301,1302,1321,1322,1360,1361,1362,1363,1364,1412,1413,1455,1456,1457,1465,1487,1488,1490,1552,1599,1631,1634,1649,1658,1659,1697,1722,1732,1738,1739,1740,1751,1753,1780,1837,1838,1859,1860,1889,1925,1942,1943,1966,1968,1969,2003,2031,2032,2045,2056,2078,2079,2080,2104,2136,2157,2160,2175,2176,2187,2189,2190,2191,2205,2206,2252,2253,2264,2265,2290,2291,2337,2382,2383,2425,2435,2436,2441,2485,2505,2506,2507,2514,2523,2551,2599,2600,2601,2708,2774,2801,2820,2821,2822,2852,2856);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 22, 'Persönliche Angaben', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=22),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (864,880,884,936,949,982,1012,1029,1062,1177,1179,1191,1242,1356,1435,1444,1494,1516,1517,1520,1526,1547,1549,1550,1597,1643,1650,1656,1679,1695,1726,1745,1756,1757,1769,1772,1804,1815,1816,1843,1845,1915,1940,1954,1955,1975,2019,2039,2040,2123,2161,2167,2245,2246,2339,2340,2464,2484,2493,2552,2671,2729);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 23, 'Reisen und Verkehr', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=23),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (856,885,911,914,1006,1022,1030,1031,1046,1048,1049,1108,1125,1198,1201,1212,1333,1334,1335,1336,1337,1338,1404,1406,1407,1421,1422,1423,1424,1425,1427,1428,1476,1477,1480,1481,1482,1483,1485,1506,1508,1509,1510,1580,1585,1616,1654,1727,1742,1743,1766,1782,1783,1825,1855,1962,2014,2015,2112,2113,2119,2121,2126,2131,2211,2216,2217,2218,2219,2220,2221,2222,2223,2232,2239,2251,2259,2281,2282,2292,2293,2307,2355,2356,2357,2363,2439,2440,2459,2460,2461,2497,2517,2518,2531,2532,2533,2566,2567,2577,2587,2590,2594,2604,2606,2625,2626,2636,2637,2642,2681,2688,2722,2723,2823,2851,2860);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 24, 'Wohnen und Haushalt', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=24),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (972,980,981,993,1042,1043,1052,1104,1143,1284,1294,1317,1325,1326,1349,1350,1351,1371,1381,1387,1452,1542,1543,1586,1596,1647,1648,1657,1660,1667,1670,1671,1681,1694,1712,1797,1798,1861,1865,1880,1901,1902,1914,1981,1982,2002,2017,2049,2090,2094,2108,2109,2142,2184,2197,2214,2226,2229,2230,2274,2289,2300,2304,2305,2310,2311,2317,2331,2366,2374,2377,2403,2450,2455,2456,2472,2491,2492,2522,2524,2527,2546,2547,2556,2579,2583,2633,2634,2703,2704,2705,2730,2791,2792,2793,2794,2795,2834,2835);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'A2', 25, 'Kleine Wörter', 'goethe-chapters-a2', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=25),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (848,849,869,874,876,878,887,896,901,952,954,963,984,1015,1017,1018,1087,1092,1127,1156,1162,1164,1226,1230,1232,1244,1251,1253,1265,1266,1280,1287,1288,1296,1311,1313,1330,1357,1372,1408,1417,1511,1537,1556,1560,1582,1644,1687,1690,1692,1701,1708,1714,1733,1734,1754,1758,1759,1760,1762,1793,1794,1832,1890,1949,1963,1988,2004,2008,2023,2025,2047,2054,2063,2068,2073,2087,2092,2098,2099,2326,2364,2367,2378,2381,2399,2404,2406,2408,2409,2412,2561,2575,2585,2591,2651,2656,2659,2662,2664,2686,2700,2701,2714,2724,2732,2737,2740,2741,2748,2749,2750,2759,2768,2779,2784,2787,2789,2797,2798,2842,2859,2868);

-- ── B1: 25 chapters, 2792 words (catch-all: 182/2792 = 6.5%) ──

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 1, 'Familienmitglieder', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=1),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2996,3465,3499,3500,3716,3717,3718,3810,3828,3829,4005,4348,4430,4801,5372,5395,5428,5462,5564,5565,5566,6049,6051,6168,6421,6510,6723,6882,6883);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 2, 'Familienstand', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=2),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3715,4006,4342,4535,5073,5661,5939,5941,6779,7224);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 3, 'Farben', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=3),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3409,3477,3655,3978,4520,5570);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 4, 'Himmelsrichtungen', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=4),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2913,3065,3124,3126,4324,4948,5142,5144,5525,5777,5778,5779,5841,6920,6930);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 5, 'Länder und Nationalitäten', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=5),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3104,3105,3106,4532,5015,5792,5794,6263);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 6, 'Maße und Gewichte', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=6),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3455,3456,3658,3703,4064,4066,4369,4431,4586,4835,4845,4945,4995,5024,5027,5253,5266,6113,6362,6949,7095,7225);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 7, 'Politische Begriffe', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=7),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2910,3213,3231,3303,3348,4052,4129,4144,4254,4313,4326,4327,4352,4366,4448,4646,4648,4673,4748,4890,4893,4950,4954,5232,5414,5537,5539,5546,5670,5671,5672,5673,5678,5731,5732,5775,5776,5785,5837,6343,6344,6345,6434,6435,6720,6742,6743,6750,6751,6755,6775,6876,6877,6878,6879,6880,6881,6967,6970);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 8, 'Schulfächer', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=8),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3372,3951,4340,6233);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 9, 'Tiere', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=9),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3244,4134,4201,5852,6492,6493);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 10, 'Wochentage', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=10),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (4015);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 11, 'Zahlen', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=11),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (3383,3609,3610,3668,3671,3796,3933,4329,4334,4425,4475,5211,5228,5230,5243,5286,5509,5588,5772,5800,5829,5850,5878,6396,6865,7045,7101,7171,7173,7174,7180);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 12, 'Zeitangaben', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=12),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2987,2993,3085,3175,3217,3218,3240,3279,3382,3522,3528,3544,3545,3546,3547,3569,3612,3813,3815,3819,3822,3942,3943,3986,4153,4160,4165,4207,4212,4358,4395,4401,4500,4559,4563,4589,4622,4655,4676,4678,4699,4700,4734,5002,5028,5035,5037,5114,5195,5213,5245,5305,5313,5316,5339,5383,5390,5457,5490,5492,5494,5552,5669,5740,5780,5788,5980,6089,6100,6203,6210,6264,6381,6470,6604,6635,6688,6763,6790,6832,6913,6922,6924,6925,6927,6955,7194,7203,7208,7209,7242,7247,7264,7266,7267,7285);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 13, 'Arbeit und Ausbildung', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=13),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2903,2904,2911,2912,2960,2985,3031,3034,3041,3060,3067,3069,3093,3115,3137,3152,3184,3196,3197,3198,3211,3229,3245,3272,3273,3277,3285,3286,3287,3292,3294,3314,3334,3335,3336,3337,3338,3341,3342,3355,3357,3429,3481,3491,3492,3587,3590,3620,3758,3779,3783,3839,3841,3877,3879,3880,3882,3883,3886,3944,3950,3953,3954,3955,4014,4025,4050,4063,4071,4073,4103,4104,4105,4111,4150,4151,4172,4179,4182,4237,4267,4299,4320,4368,4419,4434,4437,4480,4511,4524,4642,4656,4751,4765,4777,4778,4813,4863,4864,4866,4868,4886,4900,4902,4908,4912,4978,4981,5011,5069,5078,5079,5081,5097,5099,5100,5102,5154,5178,5199,5217,5247,5272,5301,5302,5327,5645,5646,5652,5657,5659,5662,5676,5692,5708,5709,5710,5711,5724,5745,5789,5832,5843,5845,5921,5930,5966,6092,6093,6117,6118,6194,6195,6218,6219,6297,6354,6355,6387,6436,6444,6446,6448,6459,6571,6607,6608,6620,6648,6661,6682,6683,6696,6697,6698,6759,6781,6889,6896,6911,6919,6936,6943,7060,7061,7062,7071,7123,7124,7281,7293);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 14, 'Essen und Trinken', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=14),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (5907,6402);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 15, 'Freizeit und Kultur', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=15),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2878,2923,2924,2961,3057,3062,3089,3139,3155,3162,3166,3188,3189,3290,3327,3329,3332,3367,3421,3468,3475,3476,3478,3488,3542,3543,3564,3621,3787,3830,3853,3893,3965,3982,3983,3995,4007,4012,4013,4042,4045,4059,4083,4108,4112,4130,4197,4203,4244,4263,4315,4331,4339,4371,4386,4411,4461,4498,4513,4514,4582,4613,4658,4732,4763,4806,4808,4821,4830,4840,4848,4854,4869,4905,4923,4940,4955,4969,4970,4982,4986,4987,5038,5039,5040,5058,5082,5095,5130,5131,5201,5202,5260,5328,5356,5357,5360,5362,5363,5402,5567,5571,5584,5601,5610,5641,5642,5651,5683,5702,5705,5719,5721,5728,5729,5735,5742,5756,5759,5826,5828,5831,5858,5860,5880,5901,5905,5906,5935,5936,5954,6018,6056,6058,6121,6122,6123,6124,6126,6137,6196,6201,6211,6212,6222,6226,6228,6229,6230,6231,6235,6236,6237,6238,6250,6257,6266,6279,6314,6317,6409,6417,6422,6423,6460,6461,6462,6463,6472,6482,6494,6495,6505,6506,6507,6508,6515,6543,6677,6679,6692,6729,6731,6737,6754,6769,6770,6800,6804,6805,6846,6897,6929,6945,6985,6986,7072,7107,7108,7125)
     OR v.id IN (7188,7189,7213,7222,7227,7286,7287);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 16, 'Gesundheit und Körper', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=16),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2881,2955,2956,3084,3116,3159,3161,3179,3225,3239,3288,3315,3345,3393,3394,3404,3417,3418,3439,3466,3485,3580,3602,3640,3677,3678,3768,3769,3891,3897,3899,3918,3920,3926,4039,4040,4057,4062,4170,4195,4345,4353,4359,4361,4424,4462,4523,4538,4556,4615,4616,4618,4619,4637,4822,4849,4850,4906,4913,4929,4931,4933,4934,4935,4936,4937,4938,4967,5087,5146,5190,5191,5220,5224,5346,5353,5364,5411,5439,5463,5499,5542,5558,5569,5574,5622,5623,5631,5637,5638,5639,5643,5755,5761,5762,5833,5847,5866,5897,5911,5962,5964,5984,6033,6042,6043,6059,6252,6256,6284,6308,6328,6359,6385,6390,6393,6395,6411,6439,6486,6511,6512,6521,6536,6710,6711,6752,6795,6797,6835,6839,6888,6891,6950,6960,7020,7155,7183,7184,7205,7252);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 17, 'Medien und Kommunikation', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=17),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2883,2893,2896,2897,2917,2918,2925,3002,3007,3011,3012,3016,3017,3018,3019,3020,3021,3027,3029,3048,3050,3070,3078,3079,3101,3199,3200,3223,3251,3283,3284,3295,3296,3297,3302,3313,3316,3318,3368,3387,3388,3403,3424,3425,3426,3428,3437,3449,3501,3568,3572,3582,3594,3595,3604,3613,3643,3646,3666,3688,3739,3778,3811,3849,3851,3907,4021,4022,4024,4047,4107,4109,4110,4113,4356,4392,4399,4414,4441,4443,4446,4488,4545,4554,4555,4578,4579,4588,4596,4603,4607,4638,4640,4643,4675,4711,4712,4725,4744,4789,4829,4855,4857,4881,4896,4911,4957,4959,4985,5056,5061,5112,5189,5194,5219,5240,5249,5252,5261,5309,5343,5385,5417,5426,5437,5447,5450,5455,5502,5505,5541,5545,5675,5688,5696,5720,5722,5751,5771,5781,5782,5814,5815,5869,5871,5890,5932,5944,5948,6007,6010,6011,6012,6044,6062,6099,6106,6108,6110,6125,6213,6376,6404,6430,6431,6464,6466,6475,6476,6481,6496,6498,6614,6646,6668,6762,6786,6863,6887,6939,6942,6946,6990,7081,7186,7190,7210,7211,7261,7262,7263);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 18, 'Medien und Kultur', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=18),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (6114);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 19, 'Natur und Umwelt', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=19),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2900,2902,3185,3280,3373,3374,3375,3395,3405,3407,3414,3415,3459,3583,3606,3608,3626,3628,3803,3808,3809,3824,3852,3864,3867,3990,4017,4033,4035,4079,4088,4089,4128,4145,4158,4233,4235,4287,4375,4384,4385,4415,4473,4569,4581,4593,4601,4602,4612,4653,4736,4743,4858,4924,4928,4984,4988,5019,5020,5168,5226,5269,5283,5342,5412,5416,5419,5421,5560,5587,5598,5629,5630,5644,5754,5790,5791,5798,5861,5904,5918,5919,5920,5929,5975,5976,6036,6037,6041,6060,6061,6176,6178,6232,6255,6295,6296,6309,6332,6384,6416,6469,6489,6558,6563,6578,6633,6647,6659,6660,6670,6718,6807,6836,6952,6981,6988,7004,7024,7042,7074,7077,7078,7097,7099,7105,7106,7142,7143,7217,7226);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 20, 'Persönliches und Gesellschaft', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=20),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2875,2880,2898,2905,2915,2916,2921,2922,2936,2943,2951,2978,2980,2984,2997,2998,3000,3014,3030,3054,3118,3121,3127,3208,3215,3216,3220,3221,3222,3227,3247,3249,3259,3261,3263,3268,3275,3298,3299,3326,3343,3362,3430,3467,3479,3480,3490,3493,3523,3530,3531,3535,3536,3552,3559,3586,3614,3650,3652,3683,3689,3709,3711,3712,3713,3721,3730,3731,3741,3742,3743,3754,3759,3760,3775,3789,3791,3792,3807,3834,3842,3844,3845,3847,3854,3856,3859,3869,3871,3872,3873,3896,3909,3911,3912,3913,3915,3949,3974,3976,3988,4038,4054,4072,4077,4078,4092,4095,4096,4118,4121,4122,4131,4132,4135,4138,4139,4140,4143,4154,4156,4192,4194,4236,4242,4243,4245,4246,4247,4248,4249,4251,4253,4255,4268,4269,4298,4300,4302,4304,4314,4338,4344,4349,4355,4374,4376,4378,4380,4400,4403,4406,4409,4412,4416,4417,4435,4440,4450,4492,4496,4508,4515,4517,4533,4534,4540,4546,4549,4550,4558,4576,4590,4594,4597,4598,4610,4635,4644,4645,4659,4661,4662,4663,4664,4666,4668,4670,4671,4672,4679,4713,4714,4715,4717,4724,4745,4746,4782,4793)
     OR v.id IN (4805,4812,4826,4885,4888,4925,4956,4961,4971,4973,4983,5003,5005,5010,5057,5063,5067,5084,5089,5117,5121,5124,5127,5149,5152,5171,5173,5174,5176,5188,5239,5258,5259,5263,5279,5281,5285,5303,5304,5335,5347,5370,5371,5378,5394,5406,5408,5409,5429,5441,5443,5456,5493,5495,5503,5507,5543,5544,5578,5581,5590,5606,5609,5618,5626,5633,5640,5654,5655,5660,5680,5681,5686,5697,5698,5706,5730,5757,5758,5760,5766,5767,5819,5830,5867,5872,5875,5916,5946,5958,5994,6002,6003,6023,6026,6039,6045,6097,6101,6112,6130,6133,6143,6146,6147,6182,6184,6192,6265,6267,6321,6329,6331,6337,6339,6341,6356,6357,6358,6380,6397,6406,6433,6500,6501,6514,6525,6527,6529,6531,6537,6545,6548,6555,6580,6602,6610,6611,6613,6622,6627,6629,6630,6642,6689,6690,6691,6701,6708,6709,6717,6732,6734,6735,6738,6739,6740,6757,6761,6764,6765,6772,6776,6777,6778,6787,6798,6813,6814,6816,6818,6824,6825,6828,6830,6831,6837,6843,6852,6855,6859,6860,6861,6862,6874,6875,6885,6904,6917,6923,6926,6934,6935,6938,6948,6972,6977,6989,7023,7026)
     OR v.id IN (7029,7040,7104,7156,7158,7160,7162,7164,7167,7170,7214,7215,7238,7239,7245,7249,7253,7256,7276,7277,7292,7294,7296,7298,7302,7303,7304,7307);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 21, 'Reisen und Mobilität', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=21),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2876,2891,2899,2906,2907,2959,3003,3005,3023,3024,3026,3036,3074,3077,3082,3103,3133,3145,3148,3149,3169,3170,3171,3172,3173,3174,3212,3219,3267,3306,3350,3352,3370,3397,3423,3457,3458,3464,3470,3486,3596,3624,3642,3708,3781,3786,3806,3833,3958,3963,3964,3966,3969,3970,3972,3973,4019,4074,4084,4085,4086,4176,4177,4181,4199,4200,4220,4270,4321,4346,4347,4402,4420,4472,4479,4502,4529,4609,4617,4716,4727,4747,4766,4767,4785,4798,4865,4872,4927,4949,4993,5021,5023,5050,5051,5161,5271,5321,5322,5323,5324,5344,5345,5400,5401,5404,5586,5592,5594,5602,5604,5611,5613,5614,5635,5636,5649,5748,5749,5750,5764,5765,5799,5810,5811,5816,5818,5825,5836,5862,5863,5864,5865,5882,5895,5955,5956,6020,6070,6128,6186,6216,6258,6261,6262,6272,6273,6274,6280,6311,6312,6319,6322,6338,6346,6347,6349,6350,6418,6420,6441,6487,6520,6522,6524,6540,6541,6542,6544,6553,6565,6586,6597,6601,6605,6606,6609,6650,6655,6687,6712,6716,6727,6745,6747,6784,6785,6792,6794,6821,6827,6842,6890,6909,6914,6921,6937,6947,6965,7013)
     OR v.id IN (7032,7044,7187,7199,7202,7212,7257,7259,7272);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 22, 'Sprache und Bildung', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=22),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2873,2874,2877,2894,2895,2908,2919,2928,2949,2968,2981,2994,2995,3010,3046,3051,3071,3092,3111,3114,3120,3135,3136,3154,3186,3202,3204,3214,3241,3262,3300,3308,3309,3319,3324,3353,3354,3363,3402,3411,3471,3472,3573,3576,3577,3579,3581,3615,3616,3634,3714,3719,3733,3734,3744,3745,3747,3750,3785,3799,3800,3861,3863,3875,3876,3885,3894,3900,3903,3905,3956,4002,4009,4010,4055,4080,4093,4097,4098,4099,4102,4106,4116,4289,4294,4308,4312,4381,4501,4507,4526,4580,4657,4665,4752,4779,4796,4804,4814,4831,4832,4834,4882,4884,4904,4915,4917,4965,4966,4990,4991,4992,5080,5106,5107,5108,5109,5118,5141,5147,5148,5164,5166,5209,5233,5237,5270,5289,5292,5315,5334,5336,5354,5380,5384,5388,5452,5477,5479,5500,5585,5599,5621,5648,5718,5733,5734,5737,5768,5769,5770,5784,5787,5802,5838,5908,6014,6015,6027,6030,6031,6032,6054,6055,6103,6104,6119,6131,6132,6165,6220,6240,6241,6242,6243,6244,6249,6276,6277,6313,6316,6367,6369,6371,6372,6373,6375,6407,6410,6412,6437,6438,6478,6479,6483,6484,6485,6583,6587,6588)
     OR v.id IN (6616,6617,6618,6619,6662,6699,6700,6702,6703,6704,6707,6715,6719,6767,6833,6844,6845,6848,6898,6908,6974,6980,7030,7037,7054,7079,7093,7094,7109,7110,7112,7117,7120,7122,7152,7153,7154,7193,7198,7218,7282,7283);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 23, 'Wirtschaft und Konsum', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=23),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2938,2957,2958,2969,2970,2971,3008,3022,3045,3088,3112,3141,3142,3143,3150,3158,3190,3191,3193,3194,3195,3201,3252,3258,3265,3274,3307,3312,3321,3333,3361,3364,3365,3371,3422,3436,3438,3444,3450,3462,3463,3469,3474,3487,3494,3497,3575,3625,3641,3696,3724,3755,3756,3793,3795,3836,3887,3888,3890,3917,3945,3947,3975,3981,3993,4032,4043,4044,4053,4070,4082,4101,4215,4216,4225,4227,4232,4241,4291,4297,4317,4336,4363,4373,4382,4387,4410,4418,4449,4471,4474,4486,4487,4528,4552,4553,4625,4636,4647,4654,4733,4757,4758,4764,4784,4786,4787,4788,4792,4794,4807,4809,4891,4894,4897,4899,4919,4921,4922,4942,4944,4952,4975,4977,4989,5008,5062,5070,5072,5092,5132,5133,5140,5156,5157,5208,5215,5234,5236,5264,5288,5310,5325,5338,5355,5365,5382,5473,5508,5522,5523,5529,5531,5561,5593,5600,5624,5664,5682,5684,5685,5691,5693,5695,5701,5707,5714,5715,5717,5725,5727,5746,5747,5752,5773,5774,5783,5795,5803,5809,5822,5824,5827,5854,5856,5868,5889,5894,5896,5899,5900,5914,5925,5927,5934,5942,5960,5983,5985,6025)
     OR v.id IN (6105,6115,6174,6197,6199,6217,6307,6310,6360,6400,6426,6480,6517,6535,6539,6557,6579,6623,6625,6631,6656,6658,6705,6706,6725,6749,6782,6783,6806,6840,6857,6858,6944,6959,7007,7028,7052,7063,7064,7067,7068,7114,7115,7116,7144,7169,7176,7179,7221,7223,7241,7289);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 24, 'Wohnen und Alltag', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=24),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2901,2914,2926,2937,2967,3001,3039,3044,3053,3058,3064,3076,3083,3107,3146,3157,3164,3168,3178,3180,3181,3183,3187,3205,3207,3210,3224,3266,3269,3291,3346,3359,3360,3416,3419,3434,3440,3453,3483,3489,3496,3513,3549,3551,3584,3622,3631,3647,3664,3679,3681,3691,3693,3695,3697,3700,3737,3748,3770,3772,3774,3776,3802,3826,3831,3868,3914,3929,3931,3932,3984,3996,3997,4018,4037,4048,4067,4069,4087,4147,4152,4167,4168,4202,4204,4214,4217,4219,4222,4224,4226,4240,4292,4305,4306,4325,4343,4383,4388,4391,4421,4422,4423,4439,4481,4490,4503,4510,4512,4527,4530,4531,4543,4547,4570,4592,4599,4608,4620,4621,4689,4690,4694,4728,4749,4750,4753,4755,4762,4776,4790,4791,4799,4800,4810,4811,4818,4820,4823,4825,4841,4843,4844,4851,4852,4859,4860,4887,4916,4962,4964,4968,5013,5041,5074,5076,5105,5119,5134,5139,5150,5153,5162,5192,5198,5210,5227,5257,5268,5273,5275,5277,5282,5290,5317,5318,5349,5351,5352,5389,5397,5398,5405,5425,5430,5521,5528,5535,5547,5572,5576,5577,5596,5615,5625,5628,5632,5650,5663,5665)
     OR v.id IN (5726,5736,5743,5753,5763,5786,5796,5806,5807,5813,5834,5846,5853,5855,5857,5883,5884,5887,5898,5909,5922,5937,5947,5951,5953,5961,5969,5977,6001,6022,6034,6035,6074,6090,6134,6136,6139,6141,6160,6162,6185,6214,6215,6221,6253,6282,6283,6285,6288,6289,6290,6301,6324,6325,6327,6333,6334,6335,6342,6353,6361,6377,6379,6401,6415,6424,6427,6428,6442,6449,6451,6452,6455,6467,6473,6477,6497,6502,6513,6518,6533,6550,6552,6556,6561,6568,6577,6644,6671,6672,6673,6680,6722,6773,6808,6810,6811,6812,6820,6823,6886,6933,6983,6987,6999,7001,7003,7010,7011,7059,7135,7138,7139,7140,7141,7185,7206,7219,7220,7240,7250,7251,7254,7260,7269,7297,7299,7306);

INSERT INTO lessons (language, cefr_level, ordinal, theme, source, is_published)
  VALUES ('deu', 'B1', 25, 'Kleine Wörter', 'goethe-chapters-b1', 0);
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=25),
    v.id,
    ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.id IN (2870,2884,2929,2932,2933,2940,2946,2948,2962,2973,2977,3073,3094,3128,3131,3232,3237,3349,3376,3389,3502,3510,3515,3517,3520,3521,3526,3529,3538,3565,3567,3574,3592,3597,3623,3637,3660,3672,3684,3686,3687,3704,3706,3725,3727,3751,3761,3777,3838,3860,3921,3936,3994,4090,4184,4256,4264,4322,4464,4548,4564,4568,4571,4573,4577,4583,4627,4634,4649,4650,4651,4677,4681,4691,4693,4695,4701,4702,4703,4705,4710,4759,4772,5042,5158,5204,5206,5296,5319,5330,5366,5374,5379,5410,5422,5435,5458,5465,5469,5476,5480,5515,5517,5524,5532,5533,5554,5647,5903,5987,6071,6075,6087,6094,6095,6148,6159,6161,6163,6167,6169,6170,6171,6175,6179,6187,6188,6190,6191,6278,6566,6567,6590,6596,6598,6621,6632,6639,6643,6649,6651,6653,6663,6665,6667,6674,6684,6685,6870,6892,6899,6905,6978,6992,6994,6998,7012,7016,7018,7027,7035,7038,7048,7049,7050,7069,7083,7089,7100,7126,7129,7131,7133,7145,7150,7151,7228,7270,7271,7290,7300,7309);

-- Step 4: Link newly inserted Wortgruppen words to their chapters.
-- (These lemmas weren't in vocab_items at assignment time.)
-- A1 new wortgruppe words for 'Familienmitglieder'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=1),
    v.id,
    22 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('großeltern','tante','onkel') AND v.cefr_level = 'A1';
-- A1 new wortgruppe words for 'Farben'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=2),
    v.id,
    2 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('schwarz','weiß','grau','rot','blau','gelb','grün','braun') AND v.cefr_level = 'A1';
-- A1 new wortgruppe words for 'Himmelsrichtungen'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=3),
    v.id,
    6 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('norden','süden','westen','osten') AND v.cefr_level = 'A1';
-- A1 new wortgruppe words for 'Tageszeiten'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=6),
    v.id,
    3 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('vormittag','mittag','nachmittag','abend','nacht') AND v.cefr_level = 'A1';
-- A1 new wortgruppe words for 'Zahlen'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a1' AND ordinal=8),
    v.id,
    10 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('eins','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf','dreizehn','vierzehn','fünfzehn','sechzehn','siebzehn','achtzehn','neunzehn','zwanzig','dreißig','vierzig','fünfzig','sechzig','siebzig','achtzig','neunzig','hundert','tausend','million','milliarde') AND v.cefr_level = 'A1';
-- A2 new wortgruppe words for 'Familienmitglieder'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=1),
    v.id,
    6 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('sohn','tochter','enkel','enkelin','cousin','cousine') AND v.cefr_level = 'A2';
-- A2 new wortgruppe words for 'Familienstand'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=2),
    v.id,
    2 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('ledig','verheiratet','geschieden') AND v.cefr_level = 'A2';
-- A2 new wortgruppe words for 'Farben'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=3),
    v.id,
    7 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('lila','rosa') AND v.cefr_level = 'A2';
-- A2 new wortgruppe words for 'Tageszeiten'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-a2' AND ordinal=9),
    v.id,
    2 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('mitternacht') AND v.cefr_level = 'A2';
-- B1 new wortgruppe words for 'Farben'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=3),
    v.id,
    6 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('violett') AND v.cefr_level = 'B1';
-- B1 new wortgruppe words for 'Politische Begriffe'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=7),
    v.id,
    59 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('demokratie','bundeskanzler','bundespräsident','bürgermeister','gemeinde','parlament','partei','bundesland','bundestag','kanton') AND v.cefr_level = 'B1';
-- B1 new wortgruppe words for 'Tiere'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=9),
    v.id,
    6 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('affe','bär','biene','elefant','ente','fliege','giraffe','hase','insekt','krokodil','löwe','mücke','pinguin','schaf','schildkröte','schlange','schwein') AND v.cefr_level = 'B1';
-- B1 new wortgruppe words for 'Zeitangaben'
INSERT INTO lesson_vocab (lesson_id, vocab_item_id, position)
  SELECT
    (SELECT id FROM lessons WHERE language='deu' AND source='goethe-chapters-b1' AND ordinal=12),
    v.id,
    96 + ROW_NUMBER() OVER (ORDER BY v.id)
  FROM vocab_items v
  WHERE v.lemma IN ('jahrzehnt','jahrhundert','jahrtausend') AND v.cefr_level = 'B1';