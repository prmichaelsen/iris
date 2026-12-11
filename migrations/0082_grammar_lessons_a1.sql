-- Migration 0082: A1 German grammar lessons
--
-- Creates:
--   grammar_topics     — one row per A1 topic (10 total)
--   grammar_lessons    — pre-authored lesson content per topic
--   grammar_progress   — per-user progress through grammar topics
--
-- All 10 topics are seeded with approved content (originator sign-off
-- 2026-12-11: "lessons draft looks good to me"). is_published = 1 for
-- all rows; they go live when the iris-grammar-lessons weblab is on.
--
-- Weblab gate added in this migration (iris-grammar-lessons).

-- ---- Tables ----

CREATE TABLE IF NOT EXISTS grammar_topics (
  id           TEXT PRIMARY KEY,
  slug         TEXT NOT NULL UNIQUE,
  title_en     TEXT NOT NULL,
  cefr_level   TEXT NOT NULL DEFAULT 'A1',
  sort_order   INTEGER NOT NULL,
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS grammar_lessons (
  id               TEXT PRIMARY KEY,
  topic_id         TEXT NOT NULL REFERENCES grammar_topics(id),
  explanation_en   TEXT NOT NULL,
  examples_json    TEXT NOT NULL,  -- JSON: [{de, en}, ...]
  voice_transition TEXT NOT NULL,
  drills_json      TEXT NOT NULL,  -- JSON: array of QuizItemSpec for pre-authored drill
  reviewed_at      INTEGER,
  reviewed_by      TEXT DEFAULT 'originator',
  updated_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS grammar_progress (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL,
  topic_id         TEXT NOT NULL REFERENCES grammar_topics(id),
  status           TEXT NOT NULL DEFAULT 'not_started',
  last_drill_score REAL,
  completed_at     INTEGER,
  UNIQUE(user_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_grammar_progress_user ON grammar_progress(user_id);

-- ---- Weblab gate ----

INSERT INTO weblab_features (feature_key, description, fail_mode, default_treatment, rollout_state)
VALUES (
  'iris-grammar-lessons',
  'A1 German grammar lessons: pre-authored explanations + drills for 10 A1 topics',
  'closed', 'control', 'off'
);

INSERT INTO weblab_treatments (feature_key, treatment_key, allocation_bp)
VALUES
  ('iris-grammar-lessons', 'control', 0),
  ('iris-grammar-lessons', 'T1', 10000);

-- ---- Seed: grammar_topics ----

INSERT INTO grammar_topics (id, slug, title_en, cefr_level, sort_order, is_published, created_at) VALUES
  ('gt_praesens_regular',    'praesens-regular',    'Präsens: Regular Verbs',           'A1', 1,  1, unixepoch()),
  ('gt_praesens_sein_haben', 'praesens-sein-haben', 'Präsens: sein and haben',           'A1', 2,  1, unixepoch()),
  ('gt_gender_articles_nom', 'gender-articles-nom', 'Gender and Articles (Nominative)',  'A1', 3,  1, unixepoch()),
  ('gt_v2_word_order',       'v2-word-order',       'V2 Word Order and Questions',       'A1', 4,  1, unixepoch()),
  ('gt_accusative',          'accusative',          'Accusative Case',                   'A1', 5,  1, unixepoch()),
  ('gt_negation',            'negation',            'Negation: nicht and kein',          'A1', 6,  1, unixepoch()),
  ('gt_modal_verbs',         'modal-verbs',         'Modal Verbs',                       'A1', 7,  1, unixepoch()),
  ('gt_separable_verbs',     'separable-verbs',     'Separable Verbs',                   'A1', 8,  1, unixepoch()),
  ('gt_dative_preps',        'dative-prepositions', 'Dative Prepositions',               'A1', 9,  1, unixepoch()),
  ('gt_perfekt',             'perfekt',             'Perfekt (Past Tense)',              'A1', 10, 1, unixepoch());

-- ---- Seed: grammar_lessons ----

INSERT INTO grammar_lessons (id, topic_id, explanation_en, examples_json, voice_transition, drills_json, reviewed_at, updated_at) VALUES
(
  'gl_praesens_regular',
  'gt_praesens_regular',
  'German verbs change their ending depending on who is doing the action. For regular verbs, remove the "-en" from the infinitive (the dictionary form) and add the right ending. The endings are: ich -e, du -st, er/sie/es -t, wir -en, ihr -t, sie/Sie -en.',
  '[{"de":"Ich gehe nach Hause.","en":"I go home."},{"de":"Er spielt Fußball.","en":"He plays soccer."},{"de":"Wir lernen Deutsch.","en":"We learn German."}]',
  'Jetzt üben wir. I will give you some verb conjugation practice.',
  '[{"item_id":"pr1","kind":"fill-blank","sentence":"Ich ___ (gehen) nach Hause.","expected":"gehe","translation":"I go home."},{"item_id":"pr2","kind":"fill-blank","sentence":"Du ___ (spielen) Fußball.","expected":"spielst","translation":"You play soccer."},{"item_id":"pr3","kind":"fill-blank","sentence":"Er ___ (lernen) Deutsch.","expected":"lernt","translation":"He learns German."},{"item_id":"pr4","kind":"fill-blank","sentence":"Wir ___ (wohnen) in Berlin.","expected":"wohnen","translation":"We live in Berlin."},{"item_id":"pr5","kind":"fill-blank","sentence":"Sie ___ (kommen) aus Deutschland.","expected":"kommen","translation":"They come from Germany."}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_praesens_sein_haben',
  'gt_praesens_sein_haben',
  '"Sein" (to be) and "haben" (to have) are the two most important irregular verbs in German — they appear in almost every sentence. Sein: ich bin, du bist, er/sie/es ist, wir sind, ihr seid, sie/Sie sind. Haben: ich habe, du hast, er/sie/es hat, wir haben, ihr habt, sie/Sie haben.',
  '[{"de":"Ich bin müde.","en":"I am tired."},{"de":"Sie hat eine Katze.","en":"She has a cat."},{"de":"Wir sind in Berlin.","en":"We are in Berlin."}]',
  'Jetzt üben wir. I will give you some fill-in-the-blank sentences.',
  '[{"item_id":"sh1","kind":"fill-blank","sentence":"Ich ___ (sein) müde.","expected":"bin","translation":"I am tired."},{"item_id":"sh2","kind":"fill-blank","sentence":"Du ___ (haben) eine Katze.","expected":"hast","translation":"You have a cat."},{"item_id":"sh3","kind":"fill-blank","sentence":"Er ___ (sein) in Berlin.","expected":"ist","translation":"He is in Berlin."},{"item_id":"sh4","kind":"fill-blank","sentence":"Wir ___ (haben) Zeit.","expected":"haben","translation":"We have time."},{"item_id":"sh5","kind":"fill-blank","sentence":"Sie ___ (sein) Lehrerin.","expected":"ist","translation":"She is a teacher."}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_gender_articles_nom',
  'gt_gender_articles_nom',
  'Every German noun has a grammatical gender: masculine (der), feminine (die), or neuter (das). The gender must be memorized with the noun — it is not always predictable from the meaning. The indefinite articles are ein (m), eine (f), ein (n). When a noun is the subject of the sentence, use the nominative article.',
  '[{"de":"Der Mann ist groß.","en":"The man is tall."},{"de":"Eine Frau kauft Brot.","en":"A woman buys bread."},{"de":"Das Kind spielt.","en":"The child plays."}]',
  'Jetzt üben wir. I will test you on articles.',
  '[{"item_id":"ga1","kind":"multiple-choice","prompt":"___ Mann ist groß. (The man is tall.)","options":["der","die","das","ein"],"correct_index":0},{"item_id":"ga2","kind":"multiple-choice","prompt":"___ Frau kauft Brot. (A woman buys bread.)","options":["ein","eine","der","das"],"correct_index":1},{"item_id":"ga3","kind":"multiple-choice","prompt":"___ Kind spielt. (The child plays.)","options":["die","der","das","ein"],"correct_index":2},{"item_id":"ga4","kind":"multiple-choice","prompt":"___ Hund schläft. (The dog is sleeping.)","options":["die","das","der","eine"],"correct_index":2},{"item_id":"ga5","kind":"multiple-choice","prompt":"___ Schule ist groß. (A school is big.)","options":["ein","der","das","eine"],"correct_index":3}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_v2_word_order',
  'gt_v2_word_order',
  'In German, the conjugated verb is always in the second position in a statement — no matter what comes first. This is called V2 word order. For yes/no questions, the verb comes first. For W-questions (wer, was, wo, wann, warum), the question word is first and the verb is second.',
  '[{"de":"Ich gehe heute ins Kino.","en":"I go to the cinema today."},{"de":"Heute gehe ich ins Kino.","en":"Today I go to the cinema."},{"de":"Gehst du mit?","en":"Are you coming along?"}]',
  'Jetzt üben wir. I will give you some word-order practice.',
  '[{"item_id":"v2_1","kind":"multiple-choice","prompt":"Which sentence has correct V2 word order?","options":["Heute ich gehe ins Kino.","Heute gehe ich ins Kino.","Ich heute gehe ins Kino.","Ins Kino ich heute gehe."],"correct_index":1},{"item_id":"v2_2","kind":"multiple-choice","prompt":"Which yes/no question is correct?","options":["Du kommst mit?","Kommst du mit?","Mit du kommst?","Du mit kommst?"],"correct_index":1},{"item_id":"v2_3","kind":"multiple-choice","prompt":"Wo ___ du? (Where do you live?)","options":["wohnst","du wohnst","wohne","wohnen"],"correct_index":0},{"item_id":"v2_4","kind":"multiple-choice","prompt":"Morgen ___ wir Deutsch. (Tomorrow we learn German.)","options":["wir lernen","lernen","lernst","lernt"],"correct_index":1},{"item_id":"v2_5","kind":"multiple-choice","prompt":"___ du Kaffee? (Do you drink coffee?)","options":["Du trinkst","Trinkst","Trinkt","Trinken"],"correct_index":1}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_accusative',
  'gt_accusative',
  'When a noun is the direct object of a verb — the thing being acted on — it is in the accusative case. For feminine and neuter nouns the article does not change. For masculine nouns only: "der" becomes "den" and "ein" becomes "einen". This is the most common case change you will encounter.',
  '[{"de":"Ich sehe **den** Mann.","en":"I see the man."},{"de":"Sie kauft **einen** Apfel.","en":"She buys an apple."},{"de":"Er hat die Katze.","en":"He has the cat."}]',
  'Jetzt üben wir. I will give you some article practice.',
  '[{"item_id":"acc1","kind":"multiple-choice","prompt":"Ich sehe ___ Mann. (I see the man.)","options":["der","den","dem","des"],"correct_index":1},{"item_id":"acc2","kind":"multiple-choice","prompt":"Sie kauft ___ Apfel. (She buys an apple.)","options":["ein","eine","einen","einem"],"correct_index":2},{"item_id":"acc3","kind":"multiple-choice","prompt":"Er hat ___ Hund. (He has a dog.)","options":["ein","eine","einen","einem"],"correct_index":2},{"item_id":"acc4","kind":"multiple-choice","prompt":"Ich trinke ___ Kaffee. (I drink the coffee.)","options":["der","die","das","den"],"correct_index":3},{"item_id":"acc5","kind":"multiple-choice","prompt":"Wir haben ___ Katze. (We have a cat.) — feminine","options":["ein","eine","einen","einem"],"correct_index":1}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_negation',
  'gt_negation',
  'German has two ways to say "no" or "not". Use "nicht" to negate a verb, an adjective, or a noun that already has a definite article. Use "kein" (masculine/neuter) or "keine" (feminine and plural) where you would have used "ein/eine" in the positive. Use "keinen" for masculine nouns in accusative. The rule of thumb: if you would say "ein/eine", replace it with kein/keine; otherwise use nicht.',
  '[{"de":"Ich schlafe nicht.","en":"I am not sleeping."},{"de":"Ich habe keinen Hund.","en":"I don''t have a dog."},{"de":"Das ist keine Schule.","en":"That is not a school."}]',
  'Jetzt üben wir. I will give you some negation practice.',
  '[{"item_id":"neg1","kind":"multiple-choice","prompt":"Ich schlafe ___. (I am not sleeping.)","options":["nicht","kein","keine","keinen"],"correct_index":0},{"item_id":"neg2","kind":"multiple-choice","prompt":"Ich habe ___ Hund. (I do not have a dog.) — masc. accusative","options":["nicht","kein","keine","keinen"],"correct_index":3},{"item_id":"neg3","kind":"multiple-choice","prompt":"Das ist ___ Schule. (That is not a school.) — feminine nominative","options":["nicht","kein","keine","keinen"],"correct_index":2},{"item_id":"neg4","kind":"multiple-choice","prompt":"Er kommt ___ heute. (He is not coming today.)","options":["nicht","kein","keine","keinen"],"correct_index":0},{"item_id":"neg5","kind":"multiple-choice","prompt":"Das ist ___ Auto. (That is not a car.) — neuter nominative","options":["nicht","kein","keine","keinen"],"correct_index":1}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_modal_verbs',
  'gt_modal_verbs',
  'Modal verbs express ability, necessity, or desire. The main A1 modals are können (can), müssen (must), and möchten (would like). With a modal verb, the conjugated modal goes in position 2 and the main verb in its infinitive form moves to the end of the sentence. This two-verb pattern is called the verb bracket.',
  '[{"de":"Ich kann gut schwimmen.","en":"I can swim well."},{"de":"Du musst jetzt schlafen.","en":"You must sleep now."},{"de":"Er möchte einen Kaffee trinken.","en":"He would like to drink a coffee."}]',
  'Jetzt üben wir. I will give you some modal verb practice.',
  '[{"item_id":"mv1","kind":"fill-blank","sentence":"Ich ___ (können) gut schwimmen.","expected":"kann","translation":"I can swim well."},{"item_id":"mv2","kind":"fill-blank","sentence":"Du ___ (müssen) jetzt schlafen.","expected":"musst","translation":"You must sleep now."},{"item_id":"mv3","kind":"fill-blank","sentence":"Er ___ (möchten) Kaffee trinken.","expected":"möchte","translation":"He would like to drink coffee."},{"item_id":"mv4","kind":"fill-blank","sentence":"Wir ___ (können) Deutsch sprechen.","expected":"können","translation":"We can speak German."},{"item_id":"mv5","kind":"fill-blank","sentence":"Sie ___ (müssen) arbeiten.","expected":"müssen","translation":"They must work."}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_separable_verbs',
  'gt_separable_verbs',
  'Some German verbs have a detachable prefix. In a present-tense sentence, the prefix breaks off and moves to the end of the sentence; the conjugated part stays in position 2. Common examples: anrufen (to call), aufstehen (to get up), einkaufen (to shop), mitkommen (to come along).',
  '[{"de":"Ich rufe dich an.","en":"I will call you."},{"de":"Er steht um sieben auf.","en":"He gets up at seven."},{"de":"Wir kaufen heute ein.","en":"We are shopping today."}]',
  'Jetzt üben wir. I will give you some word-order practice with separable verbs.',
  '[{"item_id":"sv1","kind":"multiple-choice","prompt":"Ich ___ dich ___. (I call you.) — anrufen","options":["anrufe ... an","rufe ... an","rufe an ...","an ... rufe"],"correct_index":1},{"item_id":"sv2","kind":"multiple-choice","prompt":"Er ___ um sieben ___. (He gets up at seven.) — aufstehen","options":["aufsteht ... auf","steht ... auf","steht auf ...","auf ... steht"],"correct_index":1},{"item_id":"sv3","kind":"multiple-choice","prompt":"Wir ___ heute ___. (We shop today.) — einkaufen","options":["einkaufen ... ein","kaufen ... ein","kaufen ein ...","ein ... kaufen"],"correct_index":1},{"item_id":"sv4","kind":"multiple-choice","prompt":"Kommst du ___? (Are you coming along?) — mitkommen","options":["mit","mitkommst","kommst mit","mitkommen"],"correct_index":0},{"item_id":"sv5","kind":"multiple-choice","prompt":"Sie ___ früh ___. (She gets up early.) — aufstehen","options":["aufsteht ... auf","steht ... auf","steht auf ...","auf ... steht"],"correct_index":1}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_dative_preps',
  'gt_dative_preps',
  'Six common prepositions always require the dative case: mit (with), bei (at/with), nach (after/to), aus (from/out of), von (from/of), zu (to). After these prepositions, the articles change: der → dem, die → der, das → dem, ein → einem, eine → einer. You do not need the full dative table yet — just the forms that follow these six fixed prepositions.',
  '[{"de":"Ich fahre mit dem Bus.","en":"I travel by bus."},{"de":"Sie kommt aus der Schule.","en":"She is coming from school."},{"de":"Wir gehen zu dem Supermarkt.","en":"We are going to the supermarket."}]',
  'Jetzt üben wir. I will give you some article practice after dative prepositions.',
  '[{"item_id":"dp1","kind":"multiple-choice","prompt":"Ich fahre mit ___ Bus. (I travel by bus.) — der Bus","options":["der","dem","die","das"],"correct_index":1},{"item_id":"dp2","kind":"multiple-choice","prompt":"Sie kommt aus ___ Schule. (She comes from school.) — die Schule","options":["der","dem","die","das"],"correct_index":0},{"item_id":"dp3","kind":"multiple-choice","prompt":"Er arbeitet bei ___ Firma. (He works at a company.) — eine Firma","options":["ein","eine","einem","einer"],"correct_index":3},{"item_id":"dp4","kind":"multiple-choice","prompt":"Wir gehen zu ___ Supermarkt. (We go to the supermarket.) — der Supermarkt","options":["der","dem","die","das"],"correct_index":1},{"item_id":"dp5","kind":"multiple-choice","prompt":"Das Buch ist von ___ Lehrer. (The book is from the teacher.) — der Lehrer","options":["der","dem","die","das"],"correct_index":1}]',
  unixepoch(),
  unixepoch()
),
(
  'gl_perfekt',
  'gt_perfekt',
  'German uses the Perfekt tense to talk about past events in conversation. It is built from two parts: a conjugated auxiliary verb in position 2, and a past participle at the end of the sentence. Most verbs use "haben" as the auxiliary; verbs of motion or change of state (gehen, fahren, kommen) use "sein". Regular past participles are formed as ge- + stem + -(e)t (e.g. gemacht, gelernt). Many common verbs are irregular (e.g. gegessen, getrunken, gesehen).',
  '[{"de":"Ich habe gegessen.","en":"I ate / I have eaten."},{"de":"Sie ist nach Hause gegangen.","en":"She went home."},{"de":"Wir haben Deutsch gelernt.","en":"We learned German."}]',
  'Jetzt üben wir. I will give you some Perfekt conjugation practice.',
  '[{"item_id":"pf1","kind":"fill-blank","sentence":"Ich ___ Deutsch ___ (lernen, Perfekt). Format: habe/bin + Partizip II","expected":"habe gelernt","translation":"I learned German."},{"item_id":"pf2","kind":"fill-blank","sentence":"Sie ___ nach Hause ___ (gehen, Perfekt). Format: habe/bin + Partizip II","expected":"ist gegangen","translation":"She went home."},{"item_id":"pf3","kind":"fill-blank","sentence":"Wir ___ Kaffee ___ (trinken, Perfekt). Format: habe/bin + Partizip II","expected":"haben getrunken","translation":"We drank coffee."},{"item_id":"pf4","kind":"fill-blank","sentence":"Er ___ das Buch ___ (lesen, Perfekt). Format: habe/bin + Partizip II","expected":"hat gelesen","translation":"He read the book."},{"item_id":"pf5","kind":"fill-blank","sentence":"Ich ___ nach Berlin ___ (fahren, Perfekt). Format: habe/bin + Partizip II","expected":"bin gefahren","translation":"I traveled to Berlin."}]',
  unixepoch(),
  unixepoch()
);
